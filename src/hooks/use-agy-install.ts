import { toast } from "sonner";
import { create } from "zustand";

import { useAgyStatus } from "@/hooks/use-agy-status";
import i18n from "@/i18n";
import {
  cancelInstallAgy,
  installAgy,
  toInstallFailure,
  updateAgy,
  type InstallEvent,
  type InstallFailure,
  type InstallResult,
  type InstallStage,
} from "@/lib/agy";

/**
 * The native `agy` installer / updater run (`install_agy` / `update_agy`).
 *
 * It lives in a store, not in the dialog, so closing the setup dialog does not stop the
 * download: the run keeps going in the background, the header shows a "view download" pill
 * and reopening the dialog shows the same progress. Only the explicit stop button cancels it.
 */

export type AgyInstallMode = "install" | "update";
export type AgyInstallStatus = "idle" | "running" | "verifying" | "success" | "failed";

export interface AgyInstallProgress {
  downloaded: number;
  total: number | null;
  speed: number;
  resumed: boolean;
}

interface AgyInstallState {
  mode: AgyInstallMode | null;
  status: AgyInstallStatus;
  stage: InstallStage | null;
  version: string | null;
  host: string | null;
  progress: AgyInstallProgress | null;
  retry: { attempt: number; max: number } | null;
  logs: string[];
  errorDetail: string | null;
  cancelling: boolean;

  /** Starts a run unless one is already active. */
  start: (mode: AgyInstallMode, bin: string) => void;
  /** Stops the active run (the only way to cancel it). */
  cancel: () => Promise<void>;
  /** Forgets a finished or failed run. Does nothing while a run is active. */
  reset: () => void;
}

const MAX_LOG_LINES = 200;

let currentRun = 0;

/** Localized one-line explanation of an install failure. */
export function installFailureText(f: InstallFailure): string {
  // Unicode isolates (FSI … PDI) keep the Latin host name intact inside right-to-left text.
  const host = `⁨${f.host || "?"}⁩`;
  return i18n.t(`setup.install.errors.${f.code}` as const, { host });
}

export function isAgyInstallActive(s: { status: AgyInstallStatus }): boolean {
  return s.status === "running" || s.status === "verifying";
}

/** Download percentage of the active run, or null when the size is unknown. */
export function agyInstallPercent(s: { progress: AgyInstallProgress | null }): number | null {
  const p = s.progress;
  if (!p?.total || p.total <= 0) return null;
  return Math.min(100, Math.floor((p.downloaded / p.total) * 100));
}

/** Whether the setup dialog is currently showing this run. */
function dialogShowing(mode: AgyInstallMode): boolean {
  return useAgyStatus.getState().setupDialogKind === mode;
}

const idleState = {
  mode: null,
  status: "idle" as AgyInstallStatus,
  stage: null,
  version: null,
  host: null,
  progress: null,
  retry: null,
  logs: [] as string[],
  errorDetail: null,
  cancelling: false,
};

export const useAgyInstall = create<AgyInstallState>((set, get) => {
  const notifyFailure = (mode: AgyInstallMode) => {
    if (dialogShowing(mode)) return;
    toast.error(i18n.t(mode === "update" ? "setup.background.updateFailedToast" : "setup.background.installFailedToast"), {
      id: `agy-${mode}-failed`,
      action: {
        label: i18n.t("setup.background.viewAction"),
        onClick: () => useAgyStatus.getState().openSetupDialog(mode),
      },
    });
  };

  const fail = (mode: AgyInstallMode, detail: string) => {
    set({ status: "failed", errorDetail: detail, cancelling: false });
    notifyFailure(mode);
  };

  const finishSuccess = async (run: number, mode: AgyInstallMode, bin: string, res: InstallResult) => {
    const alive = () => run === currentRun;
    set({ status: "verifying", cancelling: false });
    const agy = useAgyStatus.getState();
    await agy.check(bin);
    if (!alive()) return;
    const nextInfo = useAgyStatus.getState().info;

    if (mode === "update") {
      agy.clearUpdate();
      void agy.loadModels(bin);
      void agy.loadQuota(bin);
      set({ status: "success" });
      toast.success(i18n.t("setup.update.successToast", { version: nextInfo?.version || res.version }));
      if (!dialogShowing(mode)) get().reset();
      return;
    }

    if (nextInfo?.version && !nextInfo.error) {
      void agy.ensureSkills();
      void agy.loadModels(bin);
      void agy.checkUpdate(bin);
      await agy.loadQuota(bin);
      if (!alive()) return;
      set({ status: "success" });
      if (!dialogShowing(mode)) {
        toast.success(i18n.t("setup.background.installSuccessToast"));
        get().reset();
      }
    } else {
      fail(mode, nextInfo?.error || i18n.t("setup.install.notDetectedAfterInstall"));
    }
  };

  return {
    ...idleState,

    start: (mode, bin) => {
      if (isAgyInstallActive(get())) return;
      const run = ++currentRun;
      const alive = () => run === currentRun;
      set({ ...idleState, mode, status: "running" });

      const pushLog = (line: string) =>
        set((s) => {
          const next = [...s.logs, line];
          return { logs: next.length > MAX_LOG_LINES ? next.slice(-MAX_LOG_LINES) : next };
        });

      const handle = (ev: InstallEvent) => {
        if (!alive()) return;
        switch (ev.type) {
          case "stage":
            set(ev.stage !== "download" ? { stage: ev.stage, retry: null } : { stage: ev.stage });
            break;
          case "manifest":
            set({ version: ev.version, host: ev.host });
            break;
          case "progress":
            set({
              progress: { downloaded: ev.downloaded, total: ev.total, speed: ev.speed, resumed: ev.resumed },
              ...(ev.downloaded > 0 && ev.speed > 0 ? { retry: null } : {}),
            });
            break;
          case "retry":
            set({ retry: { attempt: ev.attempt, max: ev.max } });
            pushLog(`Retry ${ev.attempt}/${ev.max}: ${ev.reason}`);
            break;
          case "log":
            pushLog(ev.line);
            break;
        }
      };

      const job = mode === "update" ? updateAgy(bin, handle) : installAgy(handle);
      job
        .then((res) => {
          if (!alive()) return;
          return finishSuccess(run, mode, bin, res);
        })
        .catch((err) => {
          if (!alive()) return;
          const f = toInstallFailure(err);
          if (f.code === "cancelled") {
            // Stopped on purpose from the dialog: forget the run and close its progress.
            set({ ...idleState });
            if (dialogShowing(mode)) useAgyStatus.getState().closeSetupDialog();
            return;
          }
          pushLog(`Error (${f.code}): ${f.message}`);
          fail(mode, installFailureText(f));
        });
    },

    cancel: async () => {
      const s = get();
      if (s.status !== "running" || s.cancelling) return;
      set({ cancelling: true });
      try {
        await cancelInstallAgy();
      } catch {
        set({ cancelling: false });
      }
    },

    reset: () => {
      if (isAgyInstallActive(get())) return;
      currentRun++;
      set({ ...idleState });
    },
  };
});
