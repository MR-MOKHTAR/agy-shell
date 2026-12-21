import { lazy, Suspense, useEffect, useRef, type ReactNode } from "react";
import { toast } from "sonner";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";

import { AgyUpdateConfirmDialog } from "@/components/AgyUpdateConfirmDialog";
import { AppHeader } from "@/components/AppHeader";
import { AppShell } from "@/components/app/AppShell";
import { DialogErrorFallback, ErrorBoundary, SectionErrorFallback } from "@/components/app/ErrorBoundary";
import { LoadingState } from "@/components/app/states";
import { ChatView } from "@/components/ChatView";
import { LanguageOnboarding } from "@/components/LanguageOnboarding";
import { LogoutConfirmDialog } from "@/components/LogoutConfirmDialog";
import { SplashScreen } from "@/components/SplashScreen";
import { AppSidebar } from "@/components/sidebar/AppSidebar";
import { DirectionProvider } from "@/components/ui/direction";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { useAppUpdate, useAppUpdateScheduler } from "@/hooks/use-app-update";
import i18n from "@/i18n";
import { useUiLanguage } from "@/i18n/useUiLanguage";
import { cancelActiveRun, cleanOldRecordings, inTauri, runFromComposer } from "@/lib/agy";
import { findLatestFinishedAnswer, saveLatestAnswer } from "@/lib/export/exporting";
import { AUDIO_EXTENSIONS, copyText, extOf, getFileAttachment, nameOf, readTextFile } from "@/lib/io";
import { activeRun, focusInput, settingsRailQuery, useApp } from "@/lib/store";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useApplyTheme } from "@/lib/theme";
import { useTray } from "@/lib/tray";

const SettingsPage = lazy(() =>
  import("@/components/settings/SettingsPage").then((m) => ({ default: m.SettingsPage })),
);

const AgySetupDialog = lazy(() =>
  import("@/components/AgySetupDialog").then((m) => ({ default: m.AgySetupDialog })),
);

const AppUpdateDialog = lazy(() =>
  import("@/components/AppUpdateDialog").then((m) => ({ default: m.AppUpdateDialog })),
);

const AGY_UPDATE_POLL_MS = 6 * 60 * 60 * 1000;

async function isDirectoryPath(path: string): Promise<boolean> {
  try {
    const info = await invoke<{ isFile?: boolean }>("file_info", { path });
    return info.isFile === false;
  } catch {
    return false;
  }
}

function useBoot() {
  useTray();
  useAppUpdateScheduler();
  const bin = useApp((s) => s.settings.bin);
  const hasAgyUpdate = useAgyStatus((s) => !!s.update?.available);
  const { check, checkUpdate, ensureSkills, loadModels, loadQuota } = useAgyStatus();
  const skillsBootedRef = useRef(false);
  const updateCheckedRef = useRef(false);

  useEffect(() => {
    check(bin).then(() => {
      if (useAgyStatus.getState().info?.version) {
        // One agy at a time: an expired sign-in is renewed by the first run, and two runs that
        // start together can both wait on it until agy gives up and reports "signed out".
        void loadQuota(bin).finally(() => void loadModels(bin));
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

  // Old recordings are let go a little after startup, once the settings are loaded.
  useEffect(() => {
    const timer = window.setTimeout(cleanOldRecordings, 5_000);
    return () => window.clearTimeout(timer);
  }, []);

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
          const paths = p.paths.filter(Boolean);
          if (paths.length === 0) return;
          const st = useApp.getState();

          // Only one file at a time: multiple files and folders are not supported.
          if (paths.length > 1 || (await isDirectoryPath(paths[0]))) {
            toast.error(i18n.t("common.toasts.dropSingleFile"));
            return;
          }

          const path = paths[0];
          const active = st.tasks.find((t) => t.id === st.taskId);
          const ext = extOf(path);
          if (AUDIO_EXTENSIONS.includes(ext)) {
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
              st.loadComposerText(text);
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
      // In Settings only Ctrl+, (close), Ctrl+B and Esc do anything; the rest act on the hidden chat.
      if (s.settingsOpen) {
        if (e.code === "KeyB" && !e.shiftKey) {
          e.preventDefault();
          s.toggleSidebar();
        } else if (e.key === "," || (e.code === "Comma" && !e.shiftKey)) {
          e.preventDefault();
          s.closeSettings();
        }
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        if (activeRun(s)) {
          void cancelActiveRun();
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
        s.openSettings();
      } else if (e.code === "KeyS" && !e.shiftKey) {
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
      } else if (e.code === "KeyC" && e.shiftKey) {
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
      } else if (/^Digit[1-9]$/.test(e.code) && !e.shiftKey) {
        const task = s.tasks[Number(e.code.slice(5)) - 1];
        if (!task || activeRun(s)) return;
        e.preventDefault();
        s.selectTask(task.id);
        focusInput();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/** A dialog that fails to render shows a small error dialog; "Back to chat" closes it. */
function DialogBoundary({ onBack, children }: { onBack: () => void; children: ReactNode }) {
  return (
    <ErrorBoundary
      fallback={(caught) => (
        <DialogErrorFallback
          {...caught}
          onBack={() => {
            onBack();
            caught.reset();
          }}
        />
      )}
    >
      {children}
    </ErrorBoundary>
  );
}

export default function App() {
  useBoot();
  useShortcuts();
  useApplyTheme();
  const { dir, isRtl, needsLanguagePicker } = useUiLanguage();
  const settingsOpen = useApp((s) => s.settingsOpen);
  const savedSidebarOpen = useApp((s) => s.sidebarOpen);
  const settingsRailOpen = useApp((s) => s.settingsRailOpen);
  const setSidebarOpen = useApp((s) => s.setSidebarOpen);
  // Settings in a narrow window: the sidebar shows as its icon rail, so the page keeps its room.
  const railQuery = useApp((s) => settingsRailQuery(s.settings.uiScale));
  const narrow = useMediaQuery(railQuery);
  const sidebarOpen = settingsOpen && narrow ? settingsRailOpen : savedSidebarOpen;
  const setupDialogKind = useAgyStatus((s) => s.setupDialogKind);
  const appUpdateDialogOpen = useAppUpdate((s) => s.dialogOpen);

  return (
    <DirectionProvider dir={dir}>
      <TooltipProvider delayDuration={400}>
        <AppShell
          titleBar={<AppHeader />}
          sidebar={<AppSidebar />}
          sidebarOpen={sidebarOpen}
          onSidebarOpenChange={setSidebarOpen}
        >
          {settingsOpen ? (
            <ErrorBoundary
              fallback={(caught) => (
                <SectionErrorFallback
                  {...caught}
                  onBack={() => {
                    caught.reset();
                    useApp.getState().closeSettings();
                  }}
                />
              )}
            >
              <Suspense fallback={<LoadingState variant="cards" className="mx-auto max-w-3xl p-page" />}>
                <SettingsPage />
              </Suspense>
            </ErrorBoundary>
          ) : (
            <ChatView />
          )}
        </AppShell>
        <SplashScreen ready />
        {needsLanguagePicker && <LanguageOnboarding />}
        <DialogBoundary onBack={() => useAgyStatus.getState().cancelLogoutRequest()}>
          <LogoutConfirmDialog />
        </DialogBoundary>
        <DialogBoundary onBack={() => useAgyStatus.getState().cancelUpdateRequest()}>
          <AgyUpdateConfirmDialog />
        </DialogBoundary>
        <DialogBoundary onBack={() => useAgyStatus.getState().closeSetupDialog()}>
          <Suspense fallback={null}>{setupDialogKind && <AgySetupDialog />}</Suspense>
        </DialogBoundary>
        <DialogBoundary onBack={() => useAppUpdate.getState().closeDialog()}>
          <Suspense fallback={null}>{appUpdateDialogOpen && <AppUpdateDialog />}</Suspense>
        </DialogBoundary>
        <Toaster
          position={isRtl ? "bottom-left" : "bottom-right"}
          offset={isRtl ? { bottom: 24, left: 24 } : { bottom: 24, right: 24 }}
          dir={dir}
          closeButton
        />
      </TooltipProvider>
    </DirectionProvider>
  );
}
