import { getVersion } from "@tauri-apps/api/app";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type DownloadEvent, type Update } from "@tauri-apps/plugin-updater";
import { useEffect } from "react";
import { toast } from "sonner";
import { create } from "zustand";

import i18n from "@/i18n";
import { cancelAllRuns, inTauri } from "@/lib/agy";
import { anyRun, useApp } from "@/lib/store";
import { CHECK_APP_UPDATE_EVENT } from "@/lib/tray";

export const APP_RELEASES_URL = "https://github.com/MR-MOKHTAR/agy-shell/releases/latest";

const INITIAL_CHECK_DELAY_MS = 15_000;
const PERIODIC_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

/**
 * The automatic update notice (toast + header button) shows at most once a calendar day:
 * not on a day the app was already updated, and not for a second new version on the same day.
 * Settings and manual checks always show and can install the latest version.
 */
const NOTICE_STORAGE_KEY = "agyshell.appUpdate.notice";

interface NoticeRecord {
  /** App version seen at the last launch, to spot that an update was installed. */
  knownVersion?: string;
  /** Local day (YYYY-MM-DD) on which the app was last updated. */
  updatedDay?: string;
  /** Local day of the last automatic notice, and the version it was for. */
  notifiedDay?: string;
  notifiedVersion?: string;
}

function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function readNotice(): NoticeRecord {
  try {
    const raw = localStorage.getItem(NOTICE_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? (parsed as NoticeRecord) : {};
  } catch {
    return {};
  }
}

function writeNotice(patch: Partial<NoticeRecord>) {
  try {
    localStorage.setItem(NOTICE_STORAGE_KEY, JSON.stringify({ ...readNotice(), ...patch }));
  } catch {
    /* storage unavailable: the notice just isn't limited */
  }
}

/** Whether an automatic notice for `version` should wait until another day. */
function noticeMutedToday(version: string): boolean {
  const rec = readNotice();
  const day = today();
  if (rec.updatedDay === day) return true;
  return rec.notifiedDay === day && rec.notifiedVersion !== version;
}

interface AppUpdateState {
  currentVersion: string | null;
  checking: boolean;
  update: Update | null;
  availableVersion: string | null;
  dialogOpen: boolean;
  installing: boolean;
  installed: boolean;
  downloadTotal: number | null;
  downloaded: number;
  error: string | null;
  lastCheckedAt: number | null;
  /** An update exists but its automatic notice waits for tomorrow (see `noticeMutedToday`). */
  noticeMuted: boolean;

  loadCurrentVersion: () => Promise<void>;
  checkForUpdate: (opts?: { manual?: boolean }) => Promise<void>;
  openDialog: () => void;
  closeDialog: () => void;
  skipCurrentVersion: () => void;
  installUpdate: () => Promise<void>;
  restartApp: () => Promise<void>;
}

let inflightCheck: Promise<void> | null = null;
let notifiedVersion: string | null = null;

export const useAppUpdate = create<AppUpdateState>((set, get) => ({
  currentVersion: null,
  checking: false,
  update: null,
  availableVersion: null,
  dialogOpen: false,
  installing: false,
  installed: false,
  downloadTotal: null,
  downloaded: 0,
  error: null,
  lastCheckedAt: null,
  noticeMuted: false,

  loadCurrentVersion: async () => {
    if (!inTauri) return;
    try {
      const version = await getVersion();
      set({ currentVersion: version });
      const rec = readNotice();
      if (rec.knownVersion !== version) {
        // First launch on a new version: it was updated today (unless this is the first run).
        writeNotice(rec.knownVersion ? { knownVersion: version, updatedDay: today() } : { knownVersion: version });
      }
    } catch {
      /* ignore */
    }
  },

  checkForUpdate: (opts) => {
    if (!inTauri) return Promise.resolve();
    const manual = !!opts?.manual;

    if (!manual) {
      if (!useApp.getState().settings.appUpdateAutoCheck) return Promise.resolve();
      // Once an update has been announced, stop automatic re-checks for the rest of the session.
      // A muted one keeps being checked, so the notice can show on the next day.
      if (get().update && !get().noticeMuted) return Promise.resolve();
    }

    if (inflightCheck) return inflightCheck;

    const req = (async () => {
      set({ checking: true });
      if (manual) {
        set({ error: null });
      }
      try {
        const result = await check();
        const now = Date.now();
        if (result) {
          const prev = get().update;
          if (prev && prev !== result) {
            void prev.close().catch(() => {});
          }
          set({
            update: result,
            availableVersion: result.version,
            currentVersion: get().currentVersion ?? result.currentVersion,
            lastCheckedAt: now,
            error: null,
          });

          if (manual) {
            set({ dialogOpen: true, noticeMuted: false });
          } else if (noticeMutedToday(result.version) && !get().installing && !get().installed) {
            set({ noticeMuted: true });
          } else {
            set({ noticeMuted: false });
            const skipped = useApp.getState().settings.appUpdateSkippedVersion;
            const rec = readNotice();
            const shownToday = rec.notifiedDay === today() && rec.notifiedVersion === result.version;
            if (skipped !== result.version && notifiedVersion !== result.version && !shownToday) {
              notifiedVersion = result.version;
              writeNotice({ notifiedDay: today(), notifiedVersion: result.version });
              toast.info(i18n.t("appUpdate.toastAvailable", { version: result.version }), {
                id: `app-update-${result.version}`,
                duration: Infinity,
                action: {
                  label: i18n.t("appUpdate.toastAction"),
                  onClick: () => useAppUpdate.getState().openDialog(),
                },
                cancel: {
                  label: i18n.t("appUpdate.later"),
                  onClick: () => {},
                },
              });
            }
          }
        } else {
          const prev = get().update;
          if (prev) {
            void prev.close().catch(() => {});
          }
          set({
            update: null,
            availableVersion: null,
            lastCheckedAt: now,
            noticeMuted: false,
          });
          if (manual) {
            toast.success(i18n.t("appUpdate.upToDate"));
          }
        }
      } catch (err) {
        if (manual) {
          toast.error(i18n.t("appUpdate.checkFailed"), {
            description: String(err),
          });
        }
      } finally {
        inflightCheck = null;
        set({ checking: false });
      }
    })();

    inflightCheck = req;
    return req;
  },

  openDialog: () => {
    if (!get().update) return;
    // Keep a failure from a background download visible so it can be retried from here.
    set({ dialogOpen: true });
  },

  closeDialog: () => {
    // Closing never stops a running download: it keeps going in the background and the
    // header button turns into "view download" until it finishes.
    if (get().installing) {
      toast.info(i18n.t("appUpdate.continuesToast"), {
        id: "app-update-background",
        action: {
          label: i18n.t("appUpdate.viewAction"),
          onClick: () => useAppUpdate.getState().openDialog(),
        },
      });
    }
    set({ dialogOpen: false });
  },

  skipCurrentVersion: () => {
    const ver = get().update?.version ?? get().availableVersion;
    if (ver) {
      useApp.getState().updateSettings({ appUpdateSkippedVersion: ver });
    }
    set({ dialogOpen: false });
  },

  installUpdate: async () => {
    const update = get().update;
    if (!inTauri || !update || get().installing) return;

    if (anyRun(useApp.getState())) {
      await cancelAllRuns();
    }

    set({
      installing: true,
      installed: false,
      downloaded: 0,
      downloadTotal: null,
      error: null,
    });

    try {
      await update.downloadAndInstall((event: DownloadEvent) => {
        if (event.event === "Started") {
          set({
            downloadTotal: event.data.contentLength ?? null,
            downloaded: 0,
          });
        } else if (event.event === "Progress") {
          set((s) => ({
            downloaded: s.downloaded + event.data.chunkLength,
          }));
        } else if (event.event === "Finished") {
          set((s) => ({
            downloaded: s.downloadTotal ?? s.downloaded,
          }));
        }
      });

      // On Windows the passive installer exits the app on its own.
      // On Linux/macOS we stay running and prompt the user to restart.
      set({ installing: false, installed: true });
      if (!get().dialogOpen) {
        toast.success(i18n.t("appUpdate.installedToast"), {
          id: "app-update-installed",
          duration: Infinity,
          action: {
            label: i18n.t("appUpdate.dialog.restartNow"),
            onClick: () => void useAppUpdate.getState().restartApp(),
          },
          cancel: {
            label: i18n.t("appUpdate.later"),
            onClick: () => {},
          },
        });
      }
    } catch (err) {
      set({
        installing: false,
        installed: false,
        error: String(err),
      });
      if (!get().dialogOpen) {
        toast.error(i18n.t("appUpdate.dialog.failed"), {
          id: "app-update-failed",
          action: {
            label: i18n.t("appUpdate.viewAction"),
            onClick: () => useAppUpdate.getState().openDialog(),
          },
        });
      }
    }
  },

  restartApp: async () => {
    if (!inTauri) return;
    await relaunch();
  },
}));

/**
 * Schedules background Scribely Studio update checks (15 s after launch, then every 6 hours while no
 * update has been announced; see `noticeMutedToday` for the once-a-day rule) and wires up manual checks from the tray menu / settings button.
 * Does nothing in browser preview mode.
 */
export function useAppUpdateScheduler() {
  const autoCheck = useApp((s) => s.settings.appUpdateAutoCheck);
  // A muted update keeps the periodic checks running, so tomorrow's check can announce it.
  const hasUpdate = useAppUpdate((s) => !!s.update && !s.noticeMuted);

  useEffect(() => {
    if (!inTauri) return;
    void useAppUpdate.getState().loadCurrentVersion();
  }, []);

  useEffect(() => {
    if (!inTauri) return;
    const onManualCheck = () => {
      void useAppUpdate.getState().checkForUpdate({ manual: true });
    };
    window.addEventListener(CHECK_APP_UPDATE_EVENT, onManualCheck);
    return () => window.removeEventListener(CHECK_APP_UPDATE_EVENT, onManualCheck);
  }, []);

  useEffect(() => {
    if (!inTauri || !autoCheck || hasUpdate) return;
    const initialTimer = window.setTimeout(() => {
      void useAppUpdate.getState().checkForUpdate({ manual: false });
    }, INITIAL_CHECK_DELAY_MS);
    const interval = window.setInterval(() => {
      void useAppUpdate.getState().checkForUpdate({ manual: false });
    }, PERIODIC_CHECK_INTERVAL_MS);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, [autoCheck, hasUpdate]);
}
