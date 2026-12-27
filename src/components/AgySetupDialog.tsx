import {
  ArrowUpCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  LogIn,
  LogOut,
  RotateCw,
  Terminal,
  X,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { toast } from "sonner";

import {
  AgyTerminal,
  openExternalUrl,
  stripAnsi,
  type AgyTerminalHandle,
} from "@/components/AgyTerminal";
import { AgyInstallPanel } from "@/components/AgyInstallPanel";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { UpdateIconTile, VersionChange } from "@/components/update/UpdateParts";
import { isAgyInstallActive, useAgyInstall } from "@/hooks/use-agy-install";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { getQuota, inTauri, type PtyKind } from "@/lib/agy";
import { copyText, readClipboardText } from "@/lib/io";
import { isApiKeyModeError, isNotSignedInError } from "@/lib/quota";
import { fa } from "@/lib/rtl";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";
import { agyErrorMessage } from "@/lib/agyErrors";
import { classifyLoginFailure, LOGIN_ERROR_HINT_RE, type LoginFailure } from "@/lib/agyLogin";

type FlowPhase = "running" | "verifying" | "success" | "failed";
type LogoutStage =
  | "waiting_ready"
  | "dismissing_panels"
  | "typing_logout"
  | "awaiting_confirm_or_done"
  | "done";

const LOGOUT_READY_MAX_MS = 25_000;
const LOGOUT_ALREADY_OUT_MS = 8_000;
const LOGOUT_POLL_INTERVAL_MS = 2_000;
const LOGOUT_TIMEOUT_MS = 60_000;

const HEADER_EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
const LOGOUT_CONFIRM_RE = /(?:are\s+you\s+sure|\bsure\b|\bconfirm\b|\(y\/n\)|\[y\/n\]|\byes\b)/i;
const LOGOUT_SELECT_YES_RE = /(?:[>❯●]\s*yes\b|\byes\b[\s\S]{0,40}\bno\b)/i;
const LOGOUT_DONE_RE =
  /(?:logged\s*out|signed\s*out|not\s+signed\s+in|open\s+this\s+link\s+in\s+a\s+browser|log\s+in\s+with\s+google|sign\s+in\s+to\s+continue|choose\s+a\s+login)/i;
const LOGIN_CODE_PROMPT_RE = /paste\s+the\s+authorization\s+code/i;
/** How long to let the rest of an error message arrive before reading it. */
const LOGIN_ERROR_SETTLE_MS = 600;

interface LogoutMachine {
  stage: LogoutStage;
  strippedAll: string;
  menuOutput: string;
  afterCmdOutput: string;
  seenHeaderEmail: boolean;
  seenNotSignedIn: boolean;
  confirmSent: boolean;
  commandSentAt: number;
}

function createLogoutMachine(): LogoutMachine {
  return {
    stage: "waiting_ready",
    strippedAll: "",
    menuOutput: "",
    afterCmdOutput: "",
    seenHeaderEmail: false,
    seenNotSignedIn: false,
    confirmSent: false,
    commandSentAt: 0,
  };
}

export function AgySetupDialog() {
  const { t } = useTranslation();
  const bin = useApp((s) => s.settings.bin);

  const kind = useAgyStatus((s) => s.setupDialogKind);
  const info = useAgyStatus((s) => s.info);
  const signedIn = useAgyStatus((s) => s.signedIn);
  const update = useAgyStatus((s) => s.update);
  const closeSetupDialog = useAgyStatus((s) => s.closeSetupDialog);
  const openSetupDialog = useAgyStatus((s) => s.openSetupDialog);
  const check = useAgyStatus((s) => s.check);
  const loadModels = useAgyStatus((s) => s.loadModels);
  const loadQuota = useAgyStatus((s) => s.loadQuota);
  const probeAccountPlan = useAgyStatus((s) => s.probeAccountPlan);
  const clearUpdate = useAgyStatus((s) => s.clearUpdate);
  const applyQuotaSuccess = useAgyStatus((s) => s.applyQuotaSuccess);
  const applyQuotaError = useAgyStatus((s) => s.applyQuotaError);
  const markSignedOut = useAgyStatus((s) => s.markSignedOut);

  const nativeMode = useAgyInstall((s) => s.mode);
  const nativeStatus = useAgyInstall((s) => s.status);
  const nativeErrorDetail = useAgyInstall((s) => s.errorDetail);
  const nativeCancelling = useAgyInstall((s) => s.cancelling);
  const cancelNative = useAgyInstall((s) => s.cancel);

  const [flowPhase, setPhase] = useState<FlowPhase>("running");
  const [attempt, setAttempt] = useState(0);
  const [authUrl, setAuthUrl] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const [codeSubmitted, setCodeSubmitted] = useState(false);
  const [codePromptReady, setCodePromptReady] = useState(false);
  const [logoutStep, setLogoutStep] = useState<1 | 2 | 3>(1);
  const [logoutPollingActive, setLogoutPollingActive] = useState(false);
  const [terminalExpanded, setTerminalExpanded] = useState(false);
  const [usePtyFallbackForUpdate, setUsePtyFallbackForUpdate] = useState(false);
  const [flowErrorDetail, setFlowErrorDetail] = useState<string | null>(null);

  const terminalRef = useRef<AgyTerminalHandle>(null);
  const codeInputRef = useRef<HTMLInputElement>(null);
  const loginSucceededRef = useRef(false);
  const loginFailedRef = useRef(false);
  const loginErrorTimerRef = useRef<number | undefined>(undefined);
  const logoutSucceededRef = useRef(false);
  const codeSubmittedRef = useRef(false);
  const loginOutputRef = useRef("");
  const afterCodeOutputRef = useRef("");
  const logoutMachineRef = useRef<LogoutMachine>(createLogoutMachine());
  const timersRef = useRef<Set<number>>(new Set());
  const alreadyOutTimerRef = useRef<number | undefined>(undefined);
  const readyMaxTimerRef = useRef<number | undefined>(undefined);
  const menuEnterTimerRef = useRef<number | undefined>(undefined);
  const mountedRef = useRef(true);

  const addTimer = useCallback((fn: () => void, ms: number): number => {
    const id = window.setTimeout(() => {
      timersRef.current.delete(id);
      fn();
    }, ms);
    timersRef.current.add(id);
    return id;
  }, []);

  const clearTimer = useCallback((id: number | undefined) => {
    if (id !== undefined) {
      window.clearTimeout(id);
      timersRef.current.delete(id);
    }
  }, []);

  const clearAllTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current.clear();
    alreadyOutTimerRef.current = undefined;
    readyMaxTimerRef.current = undefined;
    menuEnterTimerRef.current = undefined;
    loginErrorTimerRef.current = undefined;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearAllTimers();
    };
  }, [clearAllTimers]);

  // Reset flow state whenever the dialog opens for a new flow or retry.
  useEffect(() => {
    if (!kind) return;
    clearAllTimers();
    loginSucceededRef.current = false;
    loginFailedRef.current = false;
    loginErrorTimerRef.current = undefined;
    logoutSucceededRef.current = false;
    codeSubmittedRef.current = false;
    loginOutputRef.current = "";
    afterCodeOutputRef.current = "";
    logoutMachineRef.current = createLogoutMachine();
    setPhase("running");
    setAuthUrl(null);
    setLinkCopied(false);
    setCodeInput("");
    setCodeSubmitted(false);
    setCodePromptReady(false);
    setLogoutStep(1);
    setLogoutPollingActive(false);
    setUsePtyFallbackForUpdate(false);
    setTerminalExpanded(false);
    setFlowErrorDetail(null);
  }, [kind, attempt, clearAllTimers]);

  // Autofocus the code paste input once the CLI prints "paste the authorization code".
  useEffect(() => {
    if (kind === "login" && codePromptReady && !codeSubmitted && flowPhase === "running") {
      codeInputRef.current?.focus();
    }
  }, [kind, codePromptReady, codeSubmitted, flowPhase]);

  const stopTuiGracefullyThenKill = useCallback(async () => {
    await terminalRef.current?.write("\x03");
    await new Promise((r) => window.setTimeout(r, 150));
    await terminalRef.current?.write("\x03");
    await new Promise((r) => window.setTimeout(r, 150));
    await terminalRef.current?.kill();
  }, []);

  const completeLoginSuccess = useCallback(
    async (quotaResult?: Awaited<ReturnType<typeof getQuota>>, apiKeyError?: string) => {
      if (loginSucceededRef.current) return;
      loginSucceededRef.current = true;
      clearAllTimers();
      if (quotaResult) {
        applyQuotaSuccess(quotaResult);
      } else if (apiKeyError) {
        applyQuotaError(apiKeyError);
      }
      await terminalRef.current?.kill();
      if (!mountedRef.current) return;
      setPhase("success");
      void loadModels(bin);
      if (!quotaResult && !apiKeyError) {
        void loadQuota(bin);
      }
      // Refresh TUI plan header after a successful login.
      void probeAccountPlan(bin, { force: true });
      addTimer(() => {
        if (mountedRef.current && useAgyStatus.getState().setupDialogKind === "login") {
          closeSetupDialog();
        }
      }, 1500);
    },
    [
      addTimer,
      applyQuotaError,
      applyQuotaSuccess,
      bin,
      clearAllTimers,
      closeSetupDialog,
      loadModels,
      loadQuota,
      probeAccountPlan,
    ],
  );

  /**
   * Ends a sign-in that went wrong with a message that fits the cause. A network that cannot
   * reach Google is not a bad code, so it gets its own advice.
   */
  const failLogin = useCallback(
    (failure: LoginFailure | null, fallback: string) => {
      if (loginSucceededRef.current || loginFailedRef.current) return;
      loginFailedRef.current = true;
      clearAllTimers();
      if (failure?.kind === "network") {
        // Isolate the host name so it reads left to right inside Persian and Arabic text.
        setFlowErrorDetail(t("setup.login.networkFailed", { host: `\u2066${failure.host}\u2069` }));
      } else if (failure?.kind === "rejected") {
        setFlowErrorDetail(t("setup.login.codeRejected"));
      } else if (failure?.kind === "error") {
        setFlowErrorDetail(t("setup.login.failed"));
        setTerminalExpanded(true);
      } else {
        setFlowErrorDetail(fallback);
      }
      setPhase("failed");
      void terminalRef.current?.kill();
    },
    [clearAllTimers, t],
  );

  const completeLogoutSuccess = useCallback(async () => {
    if (logoutSucceededRef.current) return;
    logoutSucceededRef.current = true;
    logoutMachineRef.current.stage = "done";
    clearAllTimers();
    setLogoutPollingActive(false);
    setLogoutStep(3);
    await stopTuiGracefullyThenKill();
    if (!mountedRef.current) return;
    markSignedOut();
    setPhase("success");
  }, [clearAllTimers, markSignedOut, stopTuiGracefullyThenKill]);

  const sendLogoutEnter = useCallback(() => {
    const m = logoutMachineRef.current;
    if (!mountedRef.current || logoutSucceededRef.current || m.stage !== "typing_logout") return;
    clearTimer(menuEnterTimerRef.current);
    menuEnterTimerRef.current = undefined;
    m.stage = "awaiting_confirm_or_done";
    m.afterCmdOutput = "";
    m.commandSentAt = Date.now();
    setLogoutStep(3);
    setLogoutPollingActive(true);
    void terminalRef.current?.write("\r");
  }, [clearTimer]);

  const startDismissAndTypeLogout = useCallback(() => {
    const m = logoutMachineRef.current;
    if (!mountedRef.current || logoutSucceededRef.current || m.stage !== "waiting_ready") return;
    m.stage = "dismissing_panels";
    clearTimer(alreadyOutTimerRef.current);
    alreadyOutTimerRef.current = undefined;
    clearTimer(readyMaxTimerRef.current);
    readyMaxTimerRef.current = undefined;
    setLogoutStep(2);

    // Send ESC twice 300 ms apart to dismiss any announcement/warning panels.
    void terminalRef.current?.write("\x1b");
    addTimer(() => {
      if (!mountedRef.current || logoutSucceededRef.current || m.stage !== "dismissing_panels") return;
      void terminalRef.current?.write("\x1b");
      addTimer(() => {
        if (!mountedRef.current || logoutSucceededRef.current || m.stage !== "dismissing_panels") return;
        m.stage = "typing_logout";
        m.menuOutput = "";
        // Type `/logout` as one write, wait ~700 ms (or until `/logout` + `Log out` appears), then send `\r`.
        void terminalRef.current?.write("/logout");
        menuEnterTimerRef.current = addTimer(() => {
          sendLogoutEnter();
        }, 700);
      }, 500);
    }, 300);
  }, [addTimer, clearTimer, sendLogoutEnter]);

  // Max 25 s wait for the interactive TUI to reach ready state during logout.
  useEffect(() => {
    if (kind !== "logout" || flowPhase !== "running") return;
    readyMaxTimerRef.current = addTimer(() => {
      readyMaxTimerRef.current = undefined;
      if (!mountedRef.current || logoutSucceededRef.current) return;
      if (logoutMachineRef.current.stage === "waiting_ready") {
        startDismissAndTypeLogout();
      }
    }, LOGOUT_READY_MAX_MS);
    return () => {
      clearTimer(readyMaxTimerRef.current);
      readyMaxTimerRef.current = undefined;
    };
  }, [kind, flowPhase, attempt, addTimer, clearTimer, startDismissAndTypeLogout]);

  // 60 s overall timeout for the logout flow -> fail + auto-expand terminal.
  useEffect(() => {
    if (kind !== "logout" || flowPhase !== "running") return;
    const id = addTimer(() => {
      if (!mountedRef.current || logoutSucceededRef.current) return;
      logoutMachineRef.current.stage = "done";
      clearAllTimers();
      setLogoutPollingActive(false);
      void stopTuiGracefullyThenKill();
      setFlowErrorDetail(t("setup.logout.timeout"));
      setTerminalExpanded(true);
      setPhase("failed");
    }, LOGOUT_TIMEOUT_MS);
    return () => clearTimer(id);
  }, [kind, flowPhase, attempt, addTimer, clearTimer, clearAllTimers, stopTuiGracefullyThenKill, t]);

  // Poll `get_quota` every 2 s ONLY after `/logout` has been sent.
  useEffect(() => {
    if (kind !== "logout" || flowPhase !== "running" || !logoutPollingActive) return;
    let alive = true;
    let timer: number | undefined;

    const poll = async () => {
      if (!alive || logoutSucceededRef.current) return;
      try {
        await getQuota(bin);
      } catch (e) {
        if (!alive || logoutSucceededRef.current) return;
        if (isNotSignedInError(String(e))) {
          await completeLogoutSuccess();
          return;
        }
      }
      if (alive && !logoutSucceededRef.current) {
        timer = window.setTimeout(() => {
          void poll();
        }, LOGOUT_POLL_INTERVAL_MS);
      }
    };

    timer = window.setTimeout(() => {
      void poll();
    }, LOGOUT_POLL_INTERVAL_MS);

    return () => {
      alive = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [kind, flowPhase, logoutPollingActive, bin, completeLogoutSuccess]);

  // Poll `get_quota` every 3 s ONLY while the login dialog is open and running (in Tauri).
  useEffect(() => {
    if (kind !== "login" || flowPhase !== "running" || !inTauri) return;
    let alive = true;
    let timer: number | undefined;

    const poll = async () => {
      if (!alive || loginSucceededRef.current) return;
      try {
        const q = await getQuota(bin);
        if (!alive || loginSucceededRef.current) return;
        await completeLoginSuccess(q);
        return;
      } catch (e) {
        if (!alive || loginSucceededRef.current) return;
        const msg = String(e);
        if (isApiKeyModeError(msg)) {
          await completeLoginSuccess(undefined, msg);
          return;
        }
      }
      if (alive && !loginSucceededRef.current) {
        timer = window.setTimeout(() => {
          void poll();
        }, 3000);
      }
    };

    timer = window.setTimeout(() => {
      void poll();
    }, 3000);

    return () => {
      alive = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [kind, flowPhase, bin, completeLoginSuccess]);

  // Process live ANSI-stripped PTY output for logout state machine & login prompt/error detection.
  const handleTerminalData = useCallback(
    (chunk: string) => {
      if (flowPhase !== "running" || !chunk) return;
      const clean = stripAnsi(chunk);
      if (!clean) return;

      if (kind === "login") {
        if (loginSucceededRef.current) return;
        loginOutputRef.current = (loginOutputRef.current + clean).slice(-12_288);
        if (!codePromptReady && LOGIN_CODE_PROMPT_RE.test(loginOutputRef.current)) {
          setCodePromptReady(true);
        }
        if (codeSubmittedRef.current && !loginFailedRef.current) {
          afterCodeOutputRef.current = (afterCodeOutputRef.current + clean).slice(-4096);
          // The error line can arrive in pieces; read it once the rest has had time to come in.
          if (loginErrorTimerRef.current === undefined && LOGIN_ERROR_HINT_RE.test(afterCodeOutputRef.current)) {
            loginErrorTimerRef.current = addTimer(() => {
              loginErrorTimerRef.current = undefined;
              if (!mountedRef.current) return;
              failLogin(classifyLoginFailure(afterCodeOutputRef.current), t("setup.login.codeRejected"));
            }, LOGIN_ERROR_SETTLE_MS);
          }
        }
        return;
      }

      if (kind !== "logout" || logoutSucceededRef.current) return;

      const m = logoutMachineRef.current;
      m.strippedAll = (m.strippedAll + clean).slice(-24_576);

      if (m.stage === "waiting_ready") {
        if (!m.seenHeaderEmail && HEADER_EMAIL_RE.test(m.strippedAll)) {
          m.seenHeaderEmail = true;
          clearTimer(alreadyOutTimerRef.current);
          alreadyOutTimerRef.current = undefined;
        }
        if (
          !m.seenNotSignedIn &&
          !m.seenHeaderEmail &&
          /you are currently not signed in/i.test(m.strippedAll)
        ) {
          m.seenNotSignedIn = true;
          alreadyOutTimerRef.current = addTimer(() => {
            alreadyOutTimerRef.current = undefined;
            if (!mountedRef.current || logoutSucceededRef.current) return;
            if (logoutMachineRef.current.stage === "waiting_ready" && !logoutMachineRef.current.seenHeaderEmail) {
              void completeLogoutSuccess();
            }
          }, LOGOUT_ALREADY_OUT_MS);
        }

        const lower = m.strippedAll.toLowerCase();
        const lastSigningIdx = lower.lastIndexOf("signing in");
        const tailAfterSigning = lastSigningIdx >= 0 ? m.strippedAll.slice(lastSigningIdx + 10) : m.strippedAll;
        const hasShortcuts = /\?\s*for\s+shortcuts/i.test(tailAfterSigning);
        const hasPromptLine = /(?:^|[\r\n])\s*[>❯]\s*(?:$|[\r\n])/.test(tailAfterSigning);
        // Wait for `? for shortcuts` after the "Signing in..." phase (or a `>` prompt once the signed-in header appeared).
        if (hasShortcuts || (m.seenHeaderEmail && hasPromptLine)) {
          startDismissAndTypeLogout();
        }
        return;
      }

      if (m.stage === "typing_logout") {
        m.menuOutput = (m.menuOutput + clean).slice(-4096);
        if (/\/logout/i.test(m.menuOutput) && /log\s*out/i.test(m.menuOutput)) {
          // Command menu item `/logout   Log out` is visible; give it a short settle then send Enter.
          clearTimer(menuEnterTimerRef.current);
          menuEnterTimerRef.current = addTimer(() => {
            sendLogoutEnter();
          }, 250);
        }
        return;
      }

      if (m.stage === "awaiting_confirm_or_done") {
        m.afterCmdOutput = (m.afterCmdOutput + clean).slice(-6144);

        if (LOGOUT_DONE_RE.test(m.afterCmdOutput)) {
          void completeLogoutSuccess();
          return;
        }

        if (
          !m.confirmSent &&
          Date.now() - m.commandSentAt <= 3500 &&
          LOGOUT_CONFIRM_RE.test(m.afterCmdOutput)
        ) {
          m.confirmSent = true;
          const isSelectList =
            LOGOUT_SELECT_YES_RE.test(m.afterCmdOutput) && !/\(y\/n\)|\[y\/n\]/i.test(m.afterCmdOutput);
          addTimer(() => {
            if (!mountedRef.current || logoutSucceededRef.current) return;
            void terminalRef.current?.write(isSelectList ? "\r" : "y\r");
          }, 150);
        }
      }
    },
    [
      flowPhase,
      kind,
      codePromptReady,
      t,
      clearTimer,
      addTimer,
      failLogin,
      completeLogoutSuccess,
      startDismissAndTypeLogout,
      sendLogoutEnter,
    ],
  );

  const handleAuthUrl = useCallback(
    (url: string) => {
      setAuthUrl(url);
      // agy itself opens this URL in the default browser (verified: it calls xdg-open on
      // Linux), so opening it here too gave a second tab. Only offer to open it again.
      toast.info(t("setup.login.browserOpened"), {
        action: {
          label: t("setup.login.openAgain"),
          onClick: () => void openExternalUrl(url),
        },
        duration: 8000,
      });
    },
    [t],
  );

  const handleCopyAuthUrl = useCallback(async () => {
    if (!authUrl) return;
    try {
      await copyText(authUrl);
      setLinkCopied(true);
      toast.success(t("setup.login.linkCopied"));
      addTimer(() => {
        if (mountedRef.current) setLinkCopied(false);
      }, 2000);
    } catch {
      toast.error(t("common.toasts.copyFailed"));
    }
  }, [authUrl, addTimer, t]);

  const handlePasteCode = useCallback(async () => {
    try {
      const text = (await readClipboardText()).trim();
      if (!text) {
        toast.info(t("composer.toasts.clipboardEmpty"));
        return;
      }
      setCodeInput(text);
      codeInputRef.current?.focus();
    } catch {
      toast.error(t("composer.toasts.clipboardReadFailed"));
    }
  }, [t]);

  const handleSubmitCode = useCallback(() => {
    const trimmed = codeInput.trim();
    if (!trimmed || codeSubmittedRef.current || flowPhase !== "running") return;
    codeSubmittedRef.current = true;
    afterCodeOutputRef.current = "";
    setCodeSubmitted(true);
    void terminalRef.current?.write(`${trimmed}\r`);
  }, [codeInput, flowPhase]);

  const handleStartError = useCallback((err: string) => {
    console.error("[Scribely Studio] setup step failed to start", err);
    setFlowErrorDetail(agyErrorMessage(err));
    setTerminalExpanded(true);
    setPhase("failed");
  }, []);

  const handleExit = useCallback(
    async (code: number | null) => {
      if (!mountedRef.current || !kind) return;

      if (kind === "login") {
        if (loginSucceededRef.current || loginFailedRef.current) return;
        const printed = codeSubmittedRef.current ? afterCodeOutputRef.current : loginOutputRef.current;
        const failure = classifyLoginFailure(printed);
        // agy said why it stopped: no need to ask the account first.
        if (failure && code !== 0) {
          failLogin(failure, t("setup.login.failed"));
          return;
        }
        setPhase("verifying");
        try {
          const q = await getQuota(bin);
          if (!mountedRef.current || loginFailedRef.current) return;
          await completeLoginSuccess(q);
        } catch (e) {
          if (!mountedRef.current || loginFailedRef.current) return;
          const msg = String(e);
          if (isApiKeyModeError(msg)) {
            await completeLoginSuccess(undefined, msg);
          } else {
            applyQuotaError(msg);
            failLogin(
              failure,
              codeSubmittedRef.current || (code !== null && code !== 0)
                ? t("setup.login.codeRejected")
                : t("setup.login.notVerifiedAfterExit"),
            );
          }
        }
        return;
      }

      if (kind === "logout") {
        if (logoutSucceededRef.current) return;
        clearAllTimers();
        setLogoutPollingActive(false);
        setPhase("verifying");
        try {
          await getQuota(bin);
          if (!mountedRef.current) return;
          setFlowErrorDetail(t("setup.logout.notVerifiedAfterExit"));
          setTerminalExpanded(true);
          setPhase("failed");
        } catch (e) {
          if (!mountedRef.current) return;
          if (isNotSignedInError(String(e))) {
            await completeLogoutSuccess();
          } else {
            setFlowErrorDetail(t("setup.logout.notVerifiedAfterExit"));
            setTerminalExpanded(true);
            setPhase("failed");
          }
        }
        return;
      }

      if (kind === "update") {
        if (code !== 0) {
          setPhase("failed");
          return;
        }
        setPhase("verifying");
        await check(bin);
        if (!mountedRef.current) return;
        const nextVersion = useAgyStatus.getState().info?.version || update?.latest || "";
        clearUpdate();
        void loadModels(bin);
        void loadQuota(bin);
        setPhase("success");
        toast.success(t("setup.update.successToast", { version: nextVersion }));
      }
    },
    [
      kind,
      bin,
      update?.latest,
      completeLoginSuccess,
      failLogin,
      completeLogoutSuccess,
      clearAllTimers,
      applyQuotaError,
      t,
      check,
      loadModels,
      loadQuota,
      clearUpdate,
    ],
  );

  // Install / update use the native run in `useAgyInstall`, which outlives this dialog:
  // opening the dialog joins a run that is already going (or shows its failure) instead of
  // starting a new one.
  useEffect(() => {
    if (kind !== "install" && kind !== "update") return;
    const run = useAgyInstall.getState();
    if (run.mode === kind && (isAgyInstallActive(run) || run.status === "failed")) return;
    run.start(kind, bin);
    // `bin` is read once when the flow starts.
  }, [kind]);

  const handleClose = useCallback(() => {
    clearAllTimers();
    setLogoutPollingActive(false);
    void terminalRef.current?.kill();
    if (kind === "install" || kind === "update") {
      const run = useAgyInstall.getState();
      if (run.mode === kind && isAgyInstallActive(run)) {
        // Closing only hides the progress; the download keeps going in the background.
        const mode = kind;
        toast.info(t("setup.background.continuesToast"), {
          id: "agy-install-background",
          action: {
            label: t("setup.background.viewAction"),
            onClick: () => useAgyStatus.getState().openSetupDialog(mode),
          },
        });
      } else if (run.mode === kind) {
        run.reset();
      }
    }
    closeSetupDialog();
  }, [clearAllTimers, closeSetupDialog, kind, t]);

  const handleRetry = useCallback(() => {
    const native = kind === "install" || (kind === "update" && !usePtyFallbackForUpdate);
    if (native && !isAgyInstallActive(useAgyInstall.getState())) {
      useAgyInstall.getState().start(kind, bin);
      return;
    }
    setAttempt((n) => n + 1);
  }, [kind, usePtyFallbackForUpdate, bin]);

  const handleSwitchToLogin = useCallback(() => {
    setAttempt(0);
    openSetupDialog("login");
  }, [openSetupDialog]);

  if (!kind) return null;

  const isNativePanel = kind === "install" || (kind === "update" && !usePtyFallbackForUpdate);
  // Native install/update: the phase comes from the background run; other flows keep their own.
  const nativeOwnsRun = isNativePanel && nativeMode === kind;
  const phase: FlowPhase = isNativePanel
    ? nativeOwnsRun && nativeStatus !== "idle"
      ? nativeStatus
      : "running"
    : flowPhase;
  const errorDetail = isNativePanel ? (nativeOwnsRun ? nativeErrorDetail : null) : flowErrorDetail;
  const isRunning = phase === "running" || phase === "verifying";
  const nativeActive = nativeOwnsRun && isRunning;
  const collapsibleTerminal = kind === "login" || kind === "logout";

  const flowIcon = (k: PtyKind) => {
    if (k === "install") return <Download className="size-5 text-primary" />;
    if (k === "login") return <LogIn className="size-5 text-primary" />;
    if (k === "logout") return <LogOut className="size-5 text-primary" />;
    return <ArrowUpCircle className="size-5 text-primary" />;
  };

  const logoutSteps: { num: 1 | 2 | 3; label: React.ReactNode }[] = [
    {
      num: 1,
      label: <Trans i18nKey="setup.logout.steps.openAgy" components={{ agy: <bdi dir="ltr" /> }} />,
    },
    { num: 2, label: t("setup.logout.steps.sendCommand") },
    { num: 3, label: t("setup.logout.steps.confirmLogout") },
  ];

  return (
    <Dialog open={!!kind} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent
        size="xl"
        className="flex flex-col"
        showCloseButton={false}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          if (kind === "login") {
            codeInputRef.current?.focus();
          } else if (terminalExpanded) {
            terminalRef.current?.focus();
          }
        }}
      >
        <DialogHeader className="flex-row items-start justify-between gap-3 space-y-0">
          <div className="flex min-w-0 items-start gap-4">
            <UpdateIconTile>{flowIcon(kind)}</UpdateIconTile>
            <div className="min-w-0 space-y-2">
              <DialogTitle className="text-base leading-6 font-semibold">
                {kind === "install" ? (
                  <Trans i18nKey="setup.install.title" components={{ agy: <bdi dir="ltr" /> }} />
                ) : kind === "login" ? (
                  <Trans i18nKey="setup.login.title" components={{ google: <bdi dir="ltr" /> }} />
                ) : kind === "logout" ? (
                  <Trans i18nKey="setup.logout.title" components={{ google: <bdi dir="ltr" /> }} />
                ) : (
                  <Trans i18nKey="setup.update.title" components={{ agy: <bdi dir="ltr" /> }} />
                )}
              </DialogTitle>
              <DialogDescription>
                {kind === "install" ? (
                  <Trans i18nKey="setup.install.description" components={{ agy: <bdi dir="ltr" /> }} />
                ) : kind === "login" ? (
                  <Trans
                    i18nKey="setup.login.description"
                    components={{ agy: <bdi dir="ltr" />, google: <bdi dir="ltr" /> }}
                  />
                ) : kind === "logout" ? (
                  <Trans
                    i18nKey="setup.logout.description"
                    components={{ agy: <bdi dir="ltr" />, google: <bdi dir="ltr" /> }}
                  />
                ) : update?.current && update?.latest ? (
                  <span className="flex flex-col items-start gap-2">
                    <VersionChange from={update.current} to={update.latest} />
                    <Trans i18nKey="setup.update.description" components={{ agy: <bdi dir="ltr" /> }} />
                  </span>
                ) : (
                  <Trans i18nKey="setup.update.description" components={{ agy: <bdi dir="ltr" /> }} />
                )}
              </DialogDescription>
            </div>
          </div>

          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            className="shrink-0 rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
            aria-label={t("settings.close")}
            onClick={handleClose}
          >
            <X className="size-4" />
          </Button>
        </DialogHeader>

        {/* Status banner */}
        <div
          className={cn(
            "flex flex-wrap items-center gap-2 rounded-lg border px-4 py-2 text-xs transition-colors",
            isRunning && "border-border bg-muted/50 text-foreground",
            phase === "success" && "border-success/30 bg-success/10 text-success",
            phase === "failed" && "border-destructive/30 bg-destructive/10 text-destructive",
          )}
        >
          {isRunning ? (
            <Spinner className="size-4 shrink-0 text-primary" />
          ) : phase === "success" ? (
            <CheckCircle2 className="size-4 shrink-0" />
          ) : (
            <XCircle className="size-4 shrink-0" />
          )}

          <div className="min-w-0 flex-1 leading-5">
            {phase === "verifying" || (kind === "login" && codeSubmitted && phase === "running") ? (
              <span>{t("setup.status.verifying")}</span>
            ) : phase === "running" ? (
              <span>
                {kind === "install" ? (
                  <Trans i18nKey="setup.install.running" components={{ agy: <bdi dir="ltr" /> }} />
                ) : kind === "login" ? (
                  t(authUrl ? "setup.login.waitingCode" : "setup.login.running")
                ) : kind === "logout" ? (
                  t("setup.logout.running")
                ) : (
                  <Trans i18nKey="setup.update.running" components={{ agy: <bdi dir="ltr" /> }} />
                )}
              </span>
            ) : phase === "success" ? (
              <span className="font-medium">
                {kind === "install" ? (
                  <Trans i18nKey="setup.install.success" components={{ agy: <bdi dir="ltr" /> }} />
                ) : kind === "login" ? (
                  t("setup.login.success")
                ) : kind === "logout" ? (
                  t("setup.logout.success")
                ) : (
                  <Trans
                    i18nKey="setup.update.success"
                    values={{ version: info?.version || update?.latest || "" }}
                    components={{
                      agy: <bdi dir="ltr" />,
                      ver: <bdi dir="ltr" className="font-mono" />,
                    }}
                  />
                )}
              </span>
            ) : (
              <span>
                {errorDetail ||
                  (kind === "install" ? (
                    <Trans i18nKey="setup.install.failed" components={{ agy: <bdi dir="ltr" /> }} />
                  ) : kind === "login" ? (
                    t("setup.login.failed")
                  ) : kind === "logout" ? (
                    t("setup.logout.failed")
                  ) : (
                    <Trans i18nKey="setup.update.failed" components={{ agy: <bdi dir="ltr" /> }} />
                  ))}
              </span>
            )}
          </div>
        </div>

        {/* Guided 3-step sign-in with code paste */}
        {kind === "login" && phase !== "success" && (
          <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/25 p-4">
            <ol className="flex flex-col gap-2 text-xs leading-5 text-foreground">
              <li className="flex items-start gap-2">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary tabular-nums">
                  {fa(1)}
                </span>
                <span>
                  <Trans i18nKey="setup.login.steps.openBrowser" components={{ google: <bdi dir="ltr" /> }} />
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary tabular-nums">
                  {fa(2)}
                </span>
                <span>{t("setup.login.steps.copyCode")}</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary tabular-nums">
                  {fa(3)}
                </span>
                <span>{t("setup.login.steps.pasteCode")}</span>
              </li>
            </ol>

            {authUrl && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void openExternalUrl(authUrl)}
                >
                  <ExternalLink data-icon="inline-start" />
                  {t("setup.login.openLoginPage")}
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => void handleCopyAuthUrl()}>
                  {linkCopied ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
                  {linkCopied ? t("common.copied") : t("setup.login.copyLink")}
                </Button>
              </div>
            )}

            <form
              className="flex flex-wrap items-center gap-2 pt-1"
              onSubmit={(e) => {
                e.preventDefault();
                handleSubmitCode();
              }}
            >
              <Input
                ref={codeInputRef}
                dir="ltr"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                disabled={codeSubmitted || phase !== "running"}
                placeholder={t("setup.login.codePlaceholder")}
                aria-label={t("setup.login.codePlaceholder")}
                className="min-w-48 flex-1 font-mono text-xs placeholder:font-sans"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={codeSubmitted || phase !== "running"}
                onClick={() => void handlePasteCode()}
              >
                <ClipboardPaste data-icon="inline-start" />
                {t("setup.login.paste")}
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={!codeInput.trim() || codeSubmitted || phase !== "running"}
              >
                {t("setup.login.confirm")}
              </Button>
            </form>
          </div>
        )}

        {/* Visible 3-step progress list for logout */}
        {kind === "logout" && (
          <ol className="flex flex-col gap-2 rounded-lg border border-border bg-muted/25 p-4 text-xs">
            {logoutSteps.map((step) => {
              const completed = phase === "success" || logoutStep > step.num;
              const active = phase === "running" && logoutStep === step.num;
              const failedHere = phase === "failed" && logoutStep === step.num;
              return (
                <li
                  key={step.num}
                  className={cn(
                    "flex items-center gap-2 leading-5 transition-colors",
                    completed && "text-success",
                    active && "font-medium text-foreground",
                    failedHere && "font-medium text-destructive",
                    !completed && !active && !failedHere && "text-muted-foreground",
                  )}
                >
                  <span className="grid size-5 shrink-0 place-items-center">
                    {completed ? (
                      <CheckCircle2 className="size-4 text-success" />
                    ) : active ? (
                      <Spinner className="size-4 text-primary" />
                    ) : failedHere ? (
                      <XCircle className="size-4 text-destructive" />
                    ) : (
                      <span className="grid size-5 place-items-center rounded-full border border-border text-xs tabular-nums">
                        {fa(step.num)}
                      </span>
                    )}
                  </span>
                  <span>
                    <span className="me-1 tabular-nums">{fa(step.num)}.</span>
                    {step.label}
                  </span>
                </li>
              );
            })}
          </ol>
        )}

        {/* Collapsible toggle for login & logout */}
        {collapsibleTerminal && (
          <div className="flex items-center">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setTerminalExpanded((v) => !v)}
              className="gap-2 text-muted-foreground hover:text-foreground"
            >
              <Terminal className="size-4" />
              {terminalExpanded ? t("setup.details.hide") : t("setup.details.show")}
              {terminalExpanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
            </Button>
          </div>
        )}

        {/* Native installer / updater: steps, live download progress and readable errors */}
        {isNativePanel && (
          <AgyInstallPanel
            mode={kind === "update" ? "update" : "install"}
            onFallbackPty={
              kind === "update"
                ? () => {
                    setFlowErrorDetail(null);
                    setPhase("running");
                    setUsePtyFallbackForUpdate(true);
                    setTerminalExpanded(true);
                  }
                : undefined
            }
          />
        )}

        {/* Embedded interactive terminal (always mounted for PTY flows so PTY stays alive when collapsed) */}
        {!isNativePanel && (
        <div
          className={cn(
            collapsibleTerminal && !terminalExpanded
              ? "pointer-events-none h-0 overflow-hidden opacity-0"
              : "block",
          )}
          aria-hidden={collapsibleTerminal && !terminalExpanded}
        >
          <AgyTerminal
            key={`${kind}-${attempt}-${usePtyFallbackForUpdate ? "pty" : "std"}`}
            ref={terminalRef}
            kind={kind}
            bin={bin}
            autoFocus={!collapsibleTerminal}
            onData={collapsibleTerminal ? handleTerminalData : undefined}
            onExit={(code) => void handleExit(code)}
            onStartError={handleStartError}
            onAuthUrl={kind === "login" ? handleAuthUrl : undefined}
            className={collapsibleTerminal ? "h-56 sm:h-64" : undefined}
          />
        </div>
        )}

        <DialogFooter className="-mx-5 -mb-5 px-4 py-4">
          {nativeActive && phase === "running" && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={nativeCancelling}
              onClick={() => void cancelNative()}
              className="text-muted-foreground hover:text-destructive"
            >
              {nativeCancelling ? <Spinner className="size-4" /> : <XCircle data-icon="inline-start" />}
              {t("setup.background.stop")}
            </Button>
          )}

          {phase === "failed" && (
            <Button type="button" variant="default" size="sm" onClick={handleRetry}>
              <RotateCw data-icon="inline-start" />
              {kind === "login" ? t("setup.login.startOver") : t("setup.actions.retry")}
            </Button>
          )}

          {kind === "install" && phase === "success" && signedIn === false && (
            <Button type="button" variant="default" size="sm" onClick={handleSwitchToLogin}>
              <LogIn data-icon="inline-start" />
              {t("setup.actions.connectAccount")}
            </Button>
          )}

          {kind === "logout" && phase === "success" && (
            <Button type="button" variant="default" size="sm" onClick={handleSwitchToLogin}>
              <LogIn data-icon="inline-start" />
              {t("setup.logout.signInAnother")}
            </Button>
          )}

          <Button
            type="button"
            variant={
              phase === "success" &&
              !(kind === "install" && signedIn === false) &&
              kind !== "logout"
                ? "default"
                : "outline"
            }
            size="sm"
            onClick={handleClose}
          >
            {nativeActive ? t("setup.background.continueInBackground") : t("settings.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
