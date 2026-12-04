import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { lazy, Suspense, useEffect, useRef } from "react";
import { toast } from "sonner";
import { getCurrentWebview } from "@tauri-apps/api/webview";

import { AgyUpdateConfirmDialog } from "@/components/AgyUpdateConfirmDialog";
import { AppHeader } from "@/components/AppHeader";
import { Backdrop } from "@/components/Backdrop";
import { ChatView } from "@/components/ChatView";
import { LanguageOnboarding } from "@/components/LanguageOnboarding";
import { LogoutConfirmDialog } from "@/components/LogoutConfirmDialog";
import { Sidebar } from "@/components/Sidebar";
import { SplashScreen } from "@/components/SplashScreen";
import { DirectionProvider } from "@/components/ui/direction";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { useAppUpdate, useAppUpdateScheduler } from "@/hooks/use-app-update";
import i18n from "@/i18n";
import { useUiLanguage } from "@/i18n/useUiLanguage";
import { cancelActiveRun, inTauri, runFromComposer } from "@/lib/agy";
import { findLatestFinishedAnswer, saveLatestAnswer } from "@/lib/export/exporting";
import { AUDIO_EXTENSIONS, copyText, extOf, getFileAttachment, nameOf, readTextFile } from "@/lib/io";
import { useJobs } from "@/lib/jobs/store";
import { useLibrary } from "@/lib/library/store";
import { focusInput, useApp } from "@/lib/store";
import { useApplyTheme } from "@/lib/theme";
import { useTray } from "@/lib/tray";

const SettingsDialog = lazy(() =>
  import("@/components/SettingsDialog").then((m) => ({ default: m.SettingsDialog })),
);

const AgySetupDialog = lazy(() =>
  import("@/components/AgySetupDialog").then((m) => ({ default: m.AgySetupDialog })),
);

const AppUpdateDialog = lazy(() =>
  import("@/components/AppUpdateDialog").then((m) => ({ default: m.AppUpdateDialog })),
);

const BatchWizard = lazy(() =>
  import("@/components/batch/BatchWizard").then((m) => ({ default: m.BatchWizard })),
);

const JobView = lazy(() =>
  import("@/components/batch/JobView").then((m) => ({ default: m.JobView })),
);

const LibraryView = lazy(() =>
  import("@/components/batch/LibraryView").then((m) => ({ default: m.LibraryView })),
);

const AGY_UPDATE_POLL_MS = 6 * 60 * 60 * 1000;

function useBoot() {
  useTray();
  useAppUpdateScheduler();
  const bin = useApp((s) => s.settings.bin);
  const hasAgyUpdate = useAgyStatus((s) => !!s.update?.available);
  const { check, checkUpdate, ensureSkills, loadModels, loadQuota } = useAgyStatus();
  const skillsBootedRef = useRef(false);
  const updateCheckedRef = useRef(false);
  const batchStoresBootedRef = useRef(false);

  useEffect(() => {
    if (batchStoresBootedRef.current) return;
    batchStoresBootedRef.current = true;
    void useLibrary.getState().load();
    void useJobs.getState().load();
  }, []);

  useEffect(() => {
    check(bin).then(() => {
      if (useAgyStatus.getState().info?.version) {
        void loadModels(bin);
        void loadQuota(bin);
        if (!updateCheckedRef.current) {
          updateCheckedRef.current = true;
          void checkUpdate(bin);
        }
      }
      if (!skillsBootedRef.current) {
        skillsBootedRef.current = true;
        void ensureSkills();
      }
    });
  }, [bin, check, checkUpdate, ensureSkills, loadModels, loadQuota]);

  // Periodically check for agy CLI updates every 6 hours, stopping once an update is found.
  useEffect(() => {
    if (!inTauri || hasAgyUpdate) return;
    const timer = window.setInterval(() => {
      const st = useAgyStatus.getState();
      if (st.info?.version && !st.update?.available) {
        void checkUpdate(bin);
      }
    }, AGY_UPDATE_POLL_MS);
    return () => window.clearInterval(timer);
  }, [bin, hasAgyUpdate, checkUpdate]);

  // Native Tauri drag & drop: audio -> audio task attachment, text -> composer text.
  useEffect(() => {
    if (!inTauri) return;
    let alive = true;
    let unlisten: (() => void) | undefined;
    void getCurrentWebview()
      .onDragDropEvent(async (e) => {
        const p = e.payload;
        if (p.type === "enter" || p.type === "over") {
          useApp.setState({ dragging: true });
        } else if (p.type === "leave") {
          useApp.setState({ dragging: false });
        } else if (p.type === "drop") {
          useApp.setState({ dragging: false });
          const path = p.paths[0];
          if (!path) return;
          const st = useApp.getState();
          const active = st.tasks.find((t) => t.id === st.taskId);
          if (AUDIO_EXTENSIONS.includes(extOf(path))) {
            const target = active?.input === "audio" ? active : st.tasks.find((t) => t.input === "audio");
            if (!target) {
              toast.error(i18n.t("common.toasts.noAudioTask"));
              return;
            }
            const att = await getFileAttachment(path);
            st.selectTask(target.id);
            st.set({ file: att });
            toast.success(i18n.t("common.toasts.fileSelected", { name: att.name }));
          } else {
            try {
              const text = await readTextFile(path);
              const target = active?.input === "text" ? active : st.tasks.find((t) => t.input === "text");
              if (target) st.selectTask(target.id);
              st.set({ text });
              toast.success(i18n.t("common.toasts.fileLoaded", { name: nameOf(path) }));
              focusInput();
            } catch (err) {
              toast.error(i18n.t("common.toasts.fileReadFailed"), { description: String(err) });
            }
          }
        }
      })
      .then((fn) => {
        if (alive) unlisten = fn;
        else fn();
      });
    return () => {
      alive = false;
      unlisten?.();
    };
  }, []);
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;
      if (!ctrl || e.altKey) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;

      const s = useApp.getState();
      if (e.code === "KeyB" && e.shiftKey) {
        e.preventDefault();
        s.openBatchWizard();
      } else if (e.code === "KeyL" && e.shiftKey) {
        e.preventDefault();
        s.openLibrary();
      } else if (e.key === "Enter" && s.mainView === "chat") {
        e.preventDefault();
        if (s.running) {
          if (s.running.sessionId === s.activeSessionId) void cancelActiveRun();
        } else {
          void runFromComposer();
        }
      } else if (e.code === "KeyN" && !e.shiftKey) {
        e.preventDefault();
        s.newChat();
      } else if (e.code === "KeyB" && !e.shiftKey) {
        e.preventDefault();
        s.toggleSidebar();
      } else if (e.key === "," || (e.code === "Comma" && !e.shiftKey)) {
        e.preventDefault();
        s.openSettings("agy");
      } else if (e.code === "KeyS" && !e.shiftKey && s.mainView === "chat") {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.tagName === "SELECT" ||
            target.isContentEditable ||
            !!target.closest('[contenteditable="true"]'))
        ) {
          return;
        }
        if (findLatestFinishedAnswer()) {
          e.preventDefault();
          void saveLatestAnswer();
        }
      } else if (e.code === "KeyC" && e.shiftKey && s.mainView === "chat") {
        const sess = s.activeSessionId ? s.sessions.find((x) => x.id === s.activeSessionId) : undefined;
        const lastAssistant = sess?.messages
          .slice()
          .reverse()
          .find((m) => m.role === "assistant" && m.text.trim());
        if (lastAssistant) {
          e.preventDefault();
          void copyText(lastAssistant.text.trim())
            .then(() => toast.success(i18n.t("common.toasts.copiedResponse")))
            .catch((err) => toast.error(i18n.t("common.toasts.copyFailed"), { description: String(err) }));
        }
      } else if (/^Digit[1-9]$/.test(e.code) && !e.shiftKey && s.mainView === "chat") {
        const task = s.tasks[Number(e.code.slice(5)) - 1];
        if (!task || s.running) return;
        e.preventDefault();
        s.selectTask(task.id);
        focusInput();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

export default function App() {
  useBoot();
  useShortcuts();
  useApplyTheme();
  const { dir, isRtl, needsLanguagePicker } = useUiLanguage();
  const reducedMotion = useReducedMotion();
  const mainView = useApp((s) => s.mainView);
  const settingsOpen = useApp((s) => s.settingsOpen);
  const setupDialogKind = useAgyStatus((s) => s.setupDialogKind);
  const appUpdateDialogOpen = useAppUpdate((s) => s.dialogOpen);

  return (
    <DirectionProvider dir={dir}>
      <TooltipProvider delayDuration={400}>
        <Backdrop />
        <div className="relative z-10 flex h-full flex-col">
          <AppHeader />
          <div className="relative flex min-h-0 flex-1 overflow-hidden">
            <Sidebar />
            <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={mainView}
                  initial={reducedMotion ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={reducedMotion ? undefined : { opacity: 0 }}
                  transition={{ duration: reducedMotion ? 0 : 0.16, ease: "easeOut" }}
                  className="flex min-h-0 flex-1 flex-col overflow-hidden"
                >
                  {mainView === "chat" && <ChatView />}
                  {mainView === "batch-new" && (
                    <Suspense fallback={null}>
                      <BatchWizard />
                    </Suspense>
                  )}
                  {mainView === "job" && (
                    <Suspense fallback={null}>
                      <JobView />
                    </Suspense>
                  )}
                  {mainView === "library" && (
                    <Suspense fallback={null}>
                      <LibraryView />
                    </Suspense>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
        <SplashScreen ready />
        {needsLanguagePicker && <LanguageOnboarding />}
        <Suspense fallback={null}>{settingsOpen && <SettingsDialog />}</Suspense>
        <LogoutConfirmDialog />
        <AgyUpdateConfirmDialog />
        <Suspense fallback={null}>{setupDialogKind && <AgySetupDialog />}</Suspense>
        <Suspense fallback={null}>{appUpdateDialogOpen && <AppUpdateDialog />}</Suspense>
        <Toaster
          position={isRtl ? "bottom-left" : "bottom-right"}
          offset={isRtl ? { bottom: 24, left: 24 } : { bottom: 24, right: 24 }}
          dir={dir}
          richColors
          closeButton
        />
      </TooltipProvider>
    </DirectionProvider>
  );
}
