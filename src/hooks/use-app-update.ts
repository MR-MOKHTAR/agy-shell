import { getVersion } from "@tauri-apps/api/app";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type DownloadEvent, type Update } from "@tauri-apps/plugin-updater";
import { useEffect } from "react";
import { toast } from "sonner";
import { create } from "zustand";

import i18n from "@/i18n";
import { cancelActiveRun, inTauri } from "@/lib/agy";
import { useApp } from "@/lib/store";
import { CHECK_APP_UPDATE_EVENT } from "@/lib/tray";

export const APP_RELEASES_URL = "https://github.com/MR-MOKHTAR/agy-shell/releases/latest";

const INITIAL_CHECK_DELAY_MS = 15_000;
const PERIODIC_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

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

  loadCurrentVersion: async () => {
    if (!inTauri) return;
    try {
      const version = await getVersion();
      set({ currentVersion: version });
    } catch {
      /* ignore */
    }
  },

  checkForUpdate: (opts) => {
    if (!inTauri) return Promise.resolve();
    const manual = !!opts?.manual;

    if (!manual) {
      if (!useApp.getState().settings.appUpdateAutoCheck) return Promise.resolve();
      // Once an update is found, stop automatic re-checks for the rest of the session.
      if (get().update) return Promise.resolve();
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
            set({ dialogOpen: true });
          } else {
            const skipped = useApp.getState().settings.appUpdateSkippedVersion;
            if (skipped !== result.version && notifiedVersion !== result.version) {
              notifiedVersion = result.version;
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

    if (useApp.getState().running) {
      await cancelActiveRun();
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
 * Schedules background AgyShell update checks (15 s after launch, then every 6 hours while no
 * update is cached) and wires up manual checks from the tray menu / settings button.
 * Does nothing in browser preview mode.
 */
export function useAppUpdateScheduler() {
  const autoCheck = useApp((s) => s.settings.appUpdateAutoCheck);
  const hasUpdate = useAppUpdate((s) => !!s.update);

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
