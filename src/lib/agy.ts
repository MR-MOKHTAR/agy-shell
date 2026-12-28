import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { toast } from "sonner";
import { useAgyStatus } from "@/hooks/use-agy-status";
import i18n from "@/i18n";
import { nameOf, type FileAttachment } from "./io";
import { resolveTaskModel } from "./models";
import { isQuotaErrorText, type QuotaBucket, type QuotaGroup, type QuotaInfo } from "./quota";
import {
  composerText,
  focusInput,
  useApp,
  type ChatMessage,
  type ChatSession,
  type MessageStatus,
  type QuickActionKind,
  type QuickActionMeta,
  type StepInfo,
  flushPersist,
  activeRun,
  runIn,
} from "./store";
import { buildChatContext, removesSeenTurns } from "./sessions";
import { buildPrompt, FOLLOW_UP_TASK, LANGUAGES, taskText, type TaskPreset, usesBookishSkill } from "./tasks";
import {
  geminiModel,
  COHERE_MODELS,
  GROQ_MODELS,
  LOCAL_MODEL_LABELS,
  SttError,
  transcribe,
  type SttProgress,
  type SttResult,
  type SttRunControl,
} from "./stt";
import { agyConnectionIssue } from "./agyReadiness";
import { useLocalStt } from "./stt/localStore";
import { keyIssue, localIssue, refreshKeys, setupAction, setupMessage, type SttMissing } from "./stt/setup";
import { liveRecordingReady, transcribeRecordingLive } from "./stt/gemini";
import {
  clock,
  discardRecording,
  cleanRecordings,
  keepRecording,
  recordingFileName,
  recorderErrorText,
  type RecordSummary,
  startRecording,
  stopRecording,
  useRecorder,
} from "./stt/recorder";

export type { QuotaBucket, QuotaGroup, QuotaInfo };

export const inTauri = isTauri();

export type RunEvent =
  | { kind: "started"; pid?: number; command: string }
  | { kind: "json"; data: Record<string, any> }
  | { kind: "stdout"; line: string }
  | { kind: "stderr"; line: string }
  | { kind: "exit"; code: number | null; canceled: boolean }
  | { kind: "error"; message: string };

export interface AgyInfo {
  path?: string | null;
  version?: string | null;
  error?: string | null;
}

export interface ModelInfo {
  slug: string;
  label: string;
}

export interface SkillsInfo {
  dir: string;
  installed: boolean;
  updated: boolean;
  managed: boolean;
}

export type PtyKind = "install" | "login" | "logout" | "update";

export type PtyEvent =
  | { type: "data"; data: string }
  | { type: "exit"; code: number | null };

export interface AgyUpdateInfo {
  current: string | null;
  latest: string | null;
  update_available: boolean;
  size?: number | null;
}

export interface AccountInfo {
  email: string;
  auth_method: string;
  seen_at?: string | null;
}

export interface AccountTuiProbe {
  email: string;
  plan: string | null;
}

export async function ensureSkills(): Promise<SkillsInfo> {
  if (!inTauri) {
    return {
      dir: "~/.agents/skills/bookish-correction",
      installed: false,
      updated: false,
      managed: true,
    };
  }
  return invoke<SkillsInfo>("ensure_skills");
}

/** Path the browser preview reports for `agy`. It is translated when shown (see agyPathLabel), not when stored. */
export const BROWSER_PREVIEW_AGY_PATH = "browser-preview:agy";

/** The `agy` path as shown to the user; the browser preview's placeholder follows the UI language. */
export function agyPathLabel(path: string): string {
  return path === BROWSER_PREVIEW_AGY_PATH ? i18n.t("agy.browserPreviewPath") : path;
}

export async function detectAgy(bin: string): Promise<AgyInfo> {
  if (!inTauri) return { path: BROWSER_PREVIEW_AGY_PATH, version: "agy 0.0.0-demo" };
  return invoke<AgyInfo>("detect_agy", { bin });
}

let cachedModels: ModelInfo[] = [];

/** Returns the most recently loaded list of `agy` models. */
export function getCachedModels(): ModelInfo[] {
  if (cachedModels.length > 0) return cachedModels;
  return useAgyStatus.getState().models;
}

export async function listModels(bin: string): Promise<ModelInfo[]> {
  if (!inTauri) {
    cachedModels = [
      { slug: "gemini-4-neon-xhigh", label: "Gemini 4 Neon (XHigh)" },
      { slug: "gemini-4-neon-high", label: "Gemini 4 Neon (High)" },
      { slug: "gemini-4-neon-medium", label: "Gemini 4 Neon (Medium)" },
      { slug: "gemini-4-neon-low", label: "Gemini 4 Neon (Low)" },
      { slug: "gemini-4-carbon-high", label: "Gemini 4 Carbon (High)" },
      { slug: "gemini-4-carbon-medium", label: "Gemini 4 Carbon (Medium)" },
      { slug: "gemini-4-carbon-low", label: "Gemini 4 Carbon (Low)" },
      { slug: "gemini-4-hydrogen-xhigh", label: "Gemini 4 Hydrogen (XHigh)" },
      { slug: "gemini-4-hydrogen-high", label: "Gemini 4 Hydrogen (High)" },
      { slug: "gemini-4-hydrogen-medium", label: "Gemini 4 Hydrogen (Medium)" },
      { slug: "gemini-4-hydrogen-low", label: "Gemini 4 Hydrogen (Low)" },
      { slug: "gemini-pro-orchestrator-neon", label: "Orchestrator (Gemini 4 Neon High)" },
      { slug: "gemini-pro-orchestrator", label: "Orchestrator (Gemini 4 Carbon)" },
      { slug: "claude-opus-5.5-high", label: "Claude Opus 5.5 (High)" },
      { slug: "claude-opus-5.5-medium", label: "Claude Opus 5.5 (Medium)" },
      { slug: "claude-opus-5.5-low", label: "Claude Opus 5.5 (Low)" },
      { slug: "claude-sonnet-5.5-high", label: "Claude Sonnet 5.5 (High)" },
      { slug: "claude-sonnet-5.5-medium", label: "Claude Sonnet 5.5 (Medium)" },
      { slug: "claude-sonnet-5.5-low", label: "Claude Sonnet 5.5 (Low)" },
    ];
    return cachedModels;
  }
  const list = await invoke<ModelInfo[]>("list_models", { bin });
  cachedModels = list;
  return list;
}

export async function getQuota(bin: string): Promise<QuotaInfo> {
  if (!inTauri) {
    if (mockLoggedOut) {
      throw new Error("Not authenticated — please sign in (preview)");
    }
    const now = Date.now();
    const hour = 3_600_000;
    const min = 60_000;
    return {
      description: "Within each group, models share a weekly limit and a 5-hour limit.",
      groups: [
        {
          name: "Gemini Models",
          description:
            "Models within this group: Gemini 4 Neon, Gemini 4 Carbon, Gemini 4 Hydrogen, Orchestrator (Neon), Orchestrator (Carbon), Orchestrator (Argon)",
          buckets: [
            {
              id: "gemini-5h",
              name: "Five Hour Limit Remaining",
              description: "You have used some of your 5-hour limit.",
              window: "5h",
              remaining_fraction: 0.6119,
              reset_time: new Date(now + 3 * hour + 42 * min).toISOString(),
            },
            {
              id: "gemini-weekly",
              name: "Weekly Limit Remaining",
              description: "You have used some of your weekly limit.",
              window: "weekly",
              remaining_fraction: 0.8953,
              reset_time: new Date(now + (6 * 24 + 14) * hour).toISOString(),
            },
          ],
        },
        {
          name: "Claude and GPT models",
          description: "Models within this group: Claude Opus 5.5, Claude Sonnet 5.5",
          buckets: [
            {
              id: "3p-5h",
              name: "Five Hour Limit Remaining",
              description: "You have hit your 5-hour limit.",
              window: "5h",
              remaining_fraction: 0,
              reset_time: new Date(now + 27 * min).toISOString(),
            },
            {
              id: "3p-weekly",
              name: "Weekly Limit Remaining",
              description: "Weekly limit remaining.",
              window: "weekly",
              remaining_fraction: 0.184,
              reset_time: new Date(now + (3 * 24 + 5) * hour).toISOString(),
            },
          ],
        },
      ],
    };
  }
  return invoke<QuotaInfo>("get_quota", { bin });
}

export async function getAccountInfo(): Promise<AccountInfo | null> {
  if (!inTauri) {
    return mockLoggedOut
      ? null
      : { email: "user@example.com", auth_method: "consumer", seen_at: null };
  }
  return invoke<AccountInfo | null>("get_account_info");
}

export async function probeAccountTui(bin: string): Promise<AccountTuiProbe | null> {
  if (!inTauri) {
    return mockLoggedOut ? null : { email: "user@example.com", plan: "Google AI Pro" };
  }
  return invoke<AccountTuiProbe | null>("probe_account_tui", { bin });
}

export async function checkAgyUpdate(bin: string): Promise<AgyUpdateInfo> {
  if (!inTauri) {
    return { current: "0.0.0-demo", latest: "0.0.0-demo", update_available: false };
  }
  return invoke<AgyUpdateInfo>("check_agy_update", { bin });
}

// ---------------------------------------------------------------------------
// Native installer (`install_agy`): manifest → download (resumable) → SHA-512 → place → setup
// ---------------------------------------------------------------------------

export type InstallStage = "manifest" | "download" | "verify" | "extract" | "configure";

export type InstallEvent =
  | { type: "stage"; stage: InstallStage }
  | { type: "manifest"; version: string; url: string; host: string | null }
  | { type: "progress"; downloaded: number; total: number | null; speed: number; resumed: boolean }
  | { type: "retry"; attempt: number; max: number; reason: string }
  | { type: "log"; line: string };

export type InstallFailCode =
  | "network"
  | "stalled"
  | "http"
  | "manifest"
  | "checksum"
  | "extract"
  | "write"
  | "verify"
  | "unsupported"
  | "cancelled"
  | "other";

export interface InstallFailure {
  code: InstallFailCode;
  message: string;
  host: string | null;
}

export interface InstallResult {
  path: string;
  version: string;
}

export function toInstallFailure(err: unknown): InstallFailure {
  if (err && typeof err === "object" && "code" in err) {
    const e = err as Partial<InstallFailure>;
    return { code: (e.code as InstallFailCode) ?? "other", message: String(e.message ?? ""), host: e.host ?? null };
  }
  return { code: "other", message: String(err), host: null };
}

export async function installAgy(onEvent: (ev: InstallEvent) => void): Promise<InstallResult> {
  if (!inTauri) {
    return mockInstallAgy(onEvent);
  }
  const channel = new Channel<InstallEvent>();
  channel.onmessage = onEvent;
  return invoke<InstallResult>("install_agy", { onEvent: channel });
}

export async function updateAgy(bin: string, onEvent: (ev: InstallEvent) => void): Promise<InstallResult> {
  if (!inTauri) {
    return mockInstallAgy(onEvent);
  }
  const channel = new Channel<InstallEvent>();
  channel.onmessage = onEvent;
  return invoke<InstallResult>("update_agy", { bin, onEvent: channel });
}

export async function cancelInstallAgy(): Promise<void> {
  if (!inTauri) {
    mockInstallCancel?.();
    return;
  }
  await invoke("install_agy_cancel");
}

let mockInstallCancel: (() => void) | null = null;

function mockInstallAgy(onEvent: (ev: InstallEvent) => void): Promise<InstallResult> {
  return new Promise((resolve, reject) => {
    const total = 104_935_968;
    let downloaded = 0;
    let timer: number | undefined;
    const fail = (f: InstallFailure) => {
      window.clearInterval(timer);
      mockInstallCancel = null;
      reject(f);
    };
    mockInstallCancel = () => fail({ code: "cancelled", message: "cancelled", host: null });
    onEvent({ type: "stage", stage: "manifest" });
    window.setTimeout(() => {
      onEvent({
        type: "manifest",
        version: "1.5.22",
        url: "https://storage.googleapis.com/antigravity-public/cli_linux_x64.tar.gz",
        host: "storage.googleapis.com",
      });
      onEvent({ type: "stage", stage: "download" });
      timer = window.setInterval(() => {
        downloaded = Math.min(total, downloaded + 2_600_000);
        onEvent({ type: "progress", downloaded, total, speed: 330_000, resumed: false });
        if (downloaded >= total) {
          window.clearInterval(timer);
          onEvent({ type: "stage", stage: "verify" });
          window.setTimeout(() => onEvent({ type: "stage", stage: "extract" }), 500);
          window.setTimeout(() => onEvent({ type: "stage", stage: "configure" }), 900);
          window.setTimeout(() => {
            mockInstallCancel = null;
            resolve({ path: "~/.local/bin/agy", version: "1.5.22" });
          }, 1400);
        }
      }, 250);
    }, 600);
  });
}

export async function ptyStart(
  kind: PtyKind,
  cols: number,
  rows: number,
  bin: string,
  onEvent: (ev: PtyEvent) => void,
): Promise<string> {
  if (!inTauri) {
    return mockPtyStart(kind, onEvent);
  }
  const channel = new Channel<PtyEvent>();
  channel.onmessage = onEvent;
  return invoke<string>("pty_start", { kind, cols, rows, bin, onEvent: channel });
}

export async function ptyWrite(id: string, data: string): Promise<void> {
  if (!inTauri) {
    mockPtyWrite(id, data);
    return;
  }
  await invoke("pty_write", { id, data });
}

export async function ptyResize(id: string, cols: number, rows: number): Promise<void> {
  if (!inTauri) return;
  await invoke("pty_resize", { id, cols, rows });
}

export async function ptyKill(id: string): Promise<void> {
  if (!inTauri) {
    mockPtyKill(id);
    return;
  }
  await invoke("pty_kill", { id });
}

/**
 * Chats in which a turn is being started (`NEW_CHAT` for one with no chat yet), so a second send
 * there can't start alongside it. Other chats are not held up.
 */
const startLocks = new Set<string>();
const NEW_CHAT = "\u0000new";

/** How long streamed words wait before they are written into the answer, in ms. */
const TEXT_DELTA_FLUSH_MS = 80;

/** Transcriptions running on Gemini, Groq or the local engine, by run id. */
const sttRuns = new Map<string, SttRunControl>();

/** Stops a speech-to-text run: its work is told to stop, and its turn ends at once. */
function stopSttRun(control: SttRunControl) {
  control.cancelled = true;
  control.onCancel?.();
  control.onAbort?.();
}

/** Stops the answer being written in the open chat, if there is one. */
export function cancelActiveRun(): Promise<void> {
  return cancelRun(useApp.getState().activeSessionId);
}

/** Stops every answer being written, in every chat. */
export async function cancelAllRuns(): Promise<void> {
  await Promise.all(Object.keys(useApp.getState().runs).map((id) => cancelRun(id)));
}

/** Stops the answer being written in chat `sessionId`, if there is one. */
export async function cancelRun(sessionId: string | null | undefined) {
  const running = runIn(useApp.getState(), sessionId);
  if (!running) return;
  // Stop on a turn that is written while recording ends the recording; its last words follow.
  const rec = useRecorder.getState().status;
  if (liveRecording?.turn?.runId === running.runId && (rec === "recording" || rec === "paused")) {
    await stopRecordingFromComposer();
    return;
  }
  const stt = sttRuns.get(running.runId);
  if (stt) {
    stopSttRun(stt);
    return;
  }
  if (!inTauri) {
    mockCancels.get(running.runId)?.();
    return;
  }
  try {
    await invoke("cancel_agy", { runId: running.runId });
  } catch (e) {
    toast.error(i18n.t("agy.toasts.cancelFailed"), { description: String(e) });
  }
}

function dirname(p: string) {
  const i = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
  if (i > 0) return p.slice(0, i);
  if (i === 0) return p[0];
  return ".";
}

function summarizeTool(info: any): string | undefined {
  const params = info?.parameters;
  if (!params || typeof params !== "object") return undefined;
  const first =
    params.CommandLine ?? params.AbsolutePath ?? params.Path ?? params.TargetFile ?? params.Query ?? params.Url;
  if (typeof first === "string") return first.length > 160 ? first.slice(0, 160) + "…" : first;
  try {
    const s = JSON.stringify(params);
    return s.length > 160 ? s.slice(0, 160) + "…" : s;
  } catch {
    return undefined;
  }
}

function makeTitle(task: TaskPreset, text: string, file?: FileAttachment | null): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean) return clean.length > 52 ? clean.slice(0, 52) + "…" : clean;
  const label = taskText(task, "name");
  if (file) return `${label}: ${file.name}`;
  return label;
}

function sttModelLabel(engine: "gemini" | "groq" | "cohere" | "local", stt: ReturnType<typeof useApp.getState>["settings"]["stt"]) {
  if (engine === "gemini") return geminiModel(stt.geminiModel)?.label ?? "Gemini";
  if (engine === "groq") return GROQ_MODELS.find((m) => m.id === stt.groqModel)?.label ?? "Groq";
  if (engine === "cohere") return COHERE_MODELS.find((m) => m.id === stt.cohereModel)?.label ?? "Cohere";
  return LOCAL_MODEL_LABELS[stt.localModel] ?? stt.localModel;
}

function sttErrorText(e: unknown): string {
  if (e instanceof SttError) {
    const key = `stt.errors.${e.code}`;
    const base = i18n.exists(key) ? i18n.t(key as never) : i18n.t("stt.errors.unknown");
    return e.detail ? `${base}\n${e.detail}` : base;
  }
  return String(e);
}

interface ExecuteOptions {
  task: TaskPreset;
  text: string;
  file?: FileAttachment | null;
  language?: string;
  sessionId?: string | null;
  reuseUserMsgId?: string;
  fresh?: boolean;
  quickAction?: QuickActionMeta;
  /**
   * Earlier messages that agy never saw, sent ahead of the user's text. When left out, a turn
   * that goes into a chat with earlier messages but no agy conversation gets a short transcript
   * of the latest ones (see buildChatContext).
   */
  context?: string;
  /** Called once the turn has started; a turn that is refused never calls it. */
  onStart?: () => void;
  /** The turn is a recording that Gemini Transcribe Live writes while it runs; `file` is its WAV. */
  live?: LiveRecording;
}

async function executeTurn({
  task,
  text,
  file,
  language,
  sessionId,
  reuseUserMsgId,
  fresh,
  quickAction,
  context,
  onStart,
  live,
}: ExecuteOptions): Promise<boolean> {
  // Only this chat has to be free: other chats run their own answers alongside.
  const lockKey = sessionId ?? NEW_CHAT;
  if (runIn(useApp.getState(), sessionId) || startLocks.has(lockKey)) {
    toast.info(i18n.t("agy.toasts.alreadyRunning"));
    return false;
  }

  // The bookish-correction task needs the bundled skill: make sure it is installed and
  // tell agy exactly where it lives (and allow reading that folder below).
  // (A live recording's turn must start at once; its words never go to agy.)
  // The lock is taken before the first await, so a second send can't start alongside this one.
  // Everything from the end of this block to the run being recorded is synchronous.
  const before = useApp.getState();
  const stt = before.settings.stt;
  const sttEngine = task.input === "audio" && file && !quickAction && stt.engine !== "agy" ? stt.engine : null;
  const needsSkill = !live && usesBookishSkill(task);
  let skillDir: string | null = null;
  startLocks.add(lockKey);
  try {
    if (!sttEngine) {
      const status = useAgyStatus.getState();
      const issue = agyConnectionIssue(status);
      if (issue) {
        toast.warning(i18n.t(`readiness.${issue}`), {
          action: issue === "broken"
            ? { label: i18n.t("settings.panels.agy"), onClick: () => before.openSettings("agy") }
            : { label: i18n.t(issue === "install" ? "readiness.installAction" : "setup.actions.connectAccount"),
                onClick: () => status.openSetupDialog(issue) },
        });
        return false;
      }
    } else if (!live) {
      // Check before creating a chat, trimming a retry, clearing the draft or preparing audio.
      let issue: SttMissing | null;
      if (sttEngine === "local") {
        await useLocalStt.getState().refresh();
        const { catalog, error } = useLocalStt.getState();
        issue = catalog && !error ? localIssue(catalog, stt) : "unavailable";
      } else {
        const keys = await refreshKeys();
        issue = keys ? keyIssue(sttEngine, keys, stt) : "unavailable";
      }
      const current = useApp.getState();
      if (current.settings.stt !== stt || current.activeSessionId !== before.activeSessionId ||
          current.taskId !== before.taskId || current.file !== before.file || current.text !== before.text ||
          current.pastes !== before.pastes || runIn(current, sessionId)) return false;
      // Gemini deliberately retries previously rejected keys. Daily counts are advisory.
      if (issue && issue !== "quota" && !(issue === "rejected" && sttEngine === "gemini")) {
        toast.warning(setupMessage(sttEngine, issue, stt), {
          action: issue === "unavailable" ? undefined : setupAction(sttEngine, issue),
        });
        return false;
      }
    }
    if (needsSkill) {
      skillDir = useAgyStatus.getState().skillsDir;
      if (!skillDir) {
        await useAgyStatus.getState().ensureSkills();
        skillDir = useAgyStatus.getState().skillsDir;
      }
      if (runIn(useApp.getState(), sessionId)) {
        toast.info(i18n.t("agy.toasts.alreadyRunning"));
        return false;
      }
    }
  } finally {
    startLocks.delete(lockKey);
  }

  const st = useApp.getState();
  const now = Date.now();
  const runId = crypto.randomUUID();
  const existingSession = sessionId ? st.sessions.find((x) => x.id === sessionId) : undefined;
  const targetSessionId = existingSession ? existingSession.id : crypto.randomUUID();
  const existingConvId = fresh ? undefined : existingSession?.conversationId;
  const messages = existingSession?.messages ?? [];
  const retryIndex = reuseUserMsgId ? messages.findIndex((m) => m.id === reuseUserMsgId) : -1;
  if (reuseUserMsgId && retryIndex < 0) return false;
  const earlier = retryIndex >= 0 ? messages.slice(0, retryIndex) : messages;
  const turnContext =
    context ?? (!fresh && !existingConvId && earlier.length > 0 ? buildChatContext(earlier) : undefined);

  // For follow-up turns in an existing agy conversation under the free task, skip repeating the preamble.
  const preamble = existingConvId && task.id === FOLLOW_UP_TASK ? "" : st.settings.preamble;
  const prompt = buildPrompt(preamble, task.prompt, {
    text: turnContext
      ? `Earlier messages in this chat, for reference (this conversation has not seen them):\n"""\n${turnContext}\n"""\n\n${text}`
      : text,
    file: file?.path,
    language,
    transcribeStyle: task.transcribeStyle,
    skillDir: skillDir ?? undefined,
  });

  const resolved = resolveTaskModel(task, st.settings, cachedModels);
  const model = sttEngine ? sttModelLabel(sttEngine, st.settings.stt) : resolved.cliModel;
  const effort = sttEngine ? undefined : resolved.cliEffort;

  const userMsg: ChatMessage = {
    id: reuseUserMsgId ?? crypto.randomUUID(),
    role: "user",
    text,
    file: file ?? undefined,
    taskId: task.id,
    taskTitle: task.name,
    language,
    timestamp: now,
    ...(quickAction ? { quickAction } : {}),
  };

  const assistantMsgId = crypto.randomUUID();
  const assistantMsg: ChatMessage = {
    id: assistantMsgId,
    role: "assistant",
    text: "",
    taskId: task.id,
    taskTitle: task.name,
    timestamp: now + 1,
    status: "running",
    stderr: [],
    steps: [],
    prompt: sttEngine ? undefined : prompt,
    model,
    effort,
    ...(sttEngine ? { sttEngine } : {}),
    showDiff: !!task.showDiff && !!text.trim(),
    // The diff compares against the user message right before this answer (see diffSourceText).
    ...(quickAction ? { quickAction } : {}),
  };

  if (existingSession) {
    st.patchSession(targetSessionId, () => ({
      updatedAt: now,
      messages: [...earlier, userMsg, assistantMsg],
    }));
  } else {
    const newSession: ChatSession = {
      id: targetSessionId,
      title: makeTitle(task, text, file),
      taskId: task.id,
      createdAt: now,
      updatedAt: now,
      messages: [userMsg, assistantMsg],
    };
    st.upsertSession(newSession);
  }

  st.set(
    quickAction
      ? { activeSessionId: st.activeSessionId ?? targetSessionId }
      : { activeSessionId: targetSessionId },
  );
  st.startRun({ runId, sessionId: targetSessionId, messageId: assistantMsgId, startedAt: now });
  onStart?.();
  if (live) live.turn = { runId, sessionId: targetSessionId, userMsgId: userMsg.id, assistantMsgId };

  const patchMsg = (fn: (m: ChatMessage) => Partial<ChatMessage>) =>
    useApp.getState().patchMessage(targetSessionId, assistantMsgId, fn);

  // Streamed words are gathered for a moment and written together, so a fast answer
  // updates the store a dozen times a second instead of once per word.
  let pendingDelta = "";
  let deltaTimer: ReturnType<typeof setTimeout> | null = null;
  const flushDelta = () => {
    if (deltaTimer !== null) {
      clearTimeout(deltaTimer);
      deltaTimer = null;
    }
    if (!pendingDelta) return;
    const chunk = pendingDelta;
    pendingDelta = "";
    patchMsg((m) => (m.status === "running" ? { text: m.text + chunk } : {}));
  };
  const queueDelta = (delta: string) => {
    pendingDelta += delta;
    if (deltaTimer === null) deltaTimer = setTimeout(flushDelta, TEXT_DELTA_FLUSH_MS);
  };

  let quotaRefreshed = false;
  let autoCorrectTriggered = false;

  const finish = (status: MessageStatus, extra: Partial<ChatMessage> = {}) => {
    flushDelta();
    patchMsg((m) => (m.status === "running" ? { status, finishedAt: Date.now(), ...extra } : {}));
    useApp.getState().endRun(runId);
    flushPersist();
    if (!quotaRefreshed && !sttEngine) {
      quotaRefreshed = true;
      const appState = useApp.getState();
      const sess = appState.sessions.find((x) => x.id === targetSessionId);
      const msg = sess?.messages.find((m) => m.id === assistantMsgId);
      const errText = [extra.error, msg?.error, ...(msg?.stderr ?? []).slice(-6)].filter(Boolean).join("\n");
      const agyStatus = useAgyStatus.getState();
      if (status === "error" && isQuotaErrorText(errText)) {
        const modelHint = msg?.model || model || resolved.displayFamily || "";
        if (modelHint) agyStatus.markQuotaExhausted(modelHint);
      }
      if (agyStatus.info?.version) {
        void agyStatus.loadQuota(appState.settings.bin);
      }
    }
    if (
      !autoCorrectTriggered &&
      status === "done" &&
      !quickAction &&
      task.input === "audio" &&
      task.autoCorrect
    ) {
      const appState = useApp.getState();
      const sess = appState.sessions.find((x) => x.id === targetSessionId);
      const msg = sess?.messages.find((m) => m.id === assistantMsgId);
      const hasCorrectTask = appState.tasks.some((t) => t.id === "correct");
      if (msg && msg.text.trim().length > 0 && hasCorrectTask && !runIn(appState, targetSessionId)) {
        autoCorrectTriggered = true;
        queueMicrotask(() => {
          void runQuickAction(targetSessionId, assistantMsgId, "correct");
        });
      }
    }
  };

  // A recording in which nobody spoke ends calmly, with a quiet note in
  // place of the red error card.
  const noSpeech = () => ({
    sttProgress: undefined,
    duration: (Date.now() - now) / 1000,
    notice: i18n.t("stt.noSpeech"),
    noticeTone: "info" as const,
  });

  if (sttEngine && file) {
    const control: SttRunControl = { cancelled: false };
    // Stop ends the turn at once: the work below is told to stop too, but an upload or a
    // request already on its way must not keep the chat waiting.
    const aborted = new Promise<never>((_, reject) => {
      control.onAbort = () => reject(new SttError("cancelled"));
    });
    aborted.catch(() => {});
    sttRuns.set(runId, control);
    try {
      const sttArgs = {
        settings: stt,
        runId,
        control,
        onProgress: (p: SttProgress) => {
          if (!control.cancelled) patchMsg(() => ({ sttProgress: p }));
        },
        onText: (partial: string) => {
          if (!control.cancelled) patchMsg(() => ({ text: partial }));
        },
      };
      const work =
        live && sttEngine === "gemini"
          ? transcribeLiveTurn(live, sttArgs, text)
          : transcribe({ engine: sttEngine, path: file.path, note: text, ...sttArgs });
      work.catch(() => {});
      const res = await Promise.race([work, aborted]);
      if (control.cancelled) {
        finish("canceled", { sttProgress: undefined });
      } else if (!res.text.trim()) {
        finish(
          "done",
          live?.micError
            ? { sttProgress: undefined, duration: (Date.now() - now) / 1000, notice: live.micError, noticeRetry: true }
            : noSpeech(),
        );
      } else {
        patchMsg(() => ({ text: res.text.trim(), model: res.modelLabel, sttProgress: undefined }));
        // A live turn that lost words, or whose microphone failed, offers to transcribe the
        // whole recording again from its file.
        const notice = live?.micError ?? (res.incomplete ? i18n.t("stt.incomplete", { reason: res.incomplete }) : undefined);
        finish("done", {
          duration: (Date.now() - now) / 1000,
          ...(notice ? { notice, ...(live ? { noticeRetry: true } : {}) } : {}),
        });
      }
    } catch (e) {
      if (control.cancelled || (e instanceof SttError && e.code === "cancelled")) {
        finish("canceled", { sttProgress: undefined });
      } else if (e instanceof SttError && e.code === "no_speech") {
        finish(
          "done",
          live?.micError
            ? { sttProgress: undefined, duration: (Date.now() - now) / 1000, notice: live.micError, noticeRetry: true }
            : noSpeech(),
        );
      } else {
        finish("error", {
          sttProgress: undefined, error: sttErrorText(e),
          sttErrorCode: e instanceof SttError ? e.code : undefined,
        });
      }
    } finally {
      sttRuns.delete(runId);
    }
    return true;
  }

  let seenJson = false;

  const handleJson = (data: Record<string, any>) => {
    const type = data.event;
    if (type === "init") {
      const convId = data.conversation_id as string | undefined;
      if (convId && !fresh) {
        useApp.getState().patchSession(targetSessionId, () => ({ conversationId: convId }));
      }
      patchMsg((m) => ({ conversationId: convId ?? m.conversationId, model: data.init?.model ?? m.model }));
    } else if (type === "step_update") {
      const s = data.step_update ?? {};
      if (s.step_type === "agent_response" && typeof s.text_delta === "string") {
        queueDelta(s.text_delta);
      }
      if (s.step_type && s.step_type !== "agent_response" && s.step_type !== "user_input") {
        const step: StepInfo = {
          index: s.step_index ?? -1,
          type: s.step_type,
          state: s.state ?? "",
          tool: s.tool_name ?? s.tool_info?.name,
          detail: s.tool_info?.error?.message ?? summarizeTool(s.tool_info),
          duration: s.duration_seconds,
        };
        patchMsg((m) => {
          const prevSteps = m.steps ?? [];
          const entry = step.index < 0 ? { ...step, index: prevSteps.length } : step;
          const i = prevSteps.findIndex((x) => x.index === entry.index);
          return {
            steps:
              i >= 0
                ? prevSteps.map((x, k) =>
                    k === i
                      ? {
                          ...x,
                          ...entry,
                          tool: entry.tool ?? x.tool,
                          detail: entry.detail ?? x.detail,
                          duration: entry.duration ?? x.duration,
                        }
                      : x,
                  )
                : [...prevSteps, entry],
          };
        });
      }
    } else if (type === "result") {
      flushDelta();
      const res = data.result ?? {};
      const ok = res.status === "SUCCESS";
      const status: MessageStatus = ok
        ? "done"
        : res.status === "CANCELED" || res.status === "INTERRUPTED"
          ? "canceled"
          : "error";
      const convId = (res.conversation_id as string | undefined) || undefined;
      if (convId && !fresh) {
        useApp.getState().patchSession(targetSessionId, () => ({ conversationId: convId }));
      }
      patchMsg((m) => ({
        text: typeof res.response === "string" && res.response.trim() ? res.response : m.text,
        usage: res.usage,
        duration: res.duration_seconds,
        conversationId: convId || m.conversationId,
        error: ok
          ? undefined
          : status === "canceled"
            ? res.error || undefined
            : res.error || i18n.t("agy.errors.status", { status: res.status }),
      }));
      finish(status);
    }
  };

  const handle = (ev: RunEvent) => {
    switch (ev.kind) {
      case "started":
        patchMsg(() => ({ command: ev.command }));
        break;
      case "json":
        seenJson = true;
        handleJson(ev.data);
        break;
      case "stdout":
        if (seenJson) {
          patchMsg((m) => ({ stderr: [...(m.stderr ?? []), `[stdout] ${ev.line}`].slice(-400) }));
        } else {
          flushDelta();
          patchMsg((m) => ({ text: m.text + ev.line + "\n" }));
        }
        break;
      case "stderr":
        patchMsg((m) => ({ stderr: [...(m.stderr ?? []), ev.line].slice(-400) }));
        break;
      case "error":
        patchMsg((m) => ({ stderr: [...(m.stderr ?? []), ev.message].slice(-400) }));
        break;
      case "exit":
        flushDelta();
        if (ev.canceled) {
          finish("canceled");
        } else {
          const sess = useApp.getState().sessions.find((x) => x.id === targetSessionId);
          const msg = sess?.messages.find((m) => m.id === assistantMsgId);
          if (msg?.status === "running") {
            if (ev.code === 0 && msg.text.trim()) {
              finish("done");
            } else {
              const tail = (msg.stderr ?? []).slice(-6).join("\n").trim();
              finish("error", {
                error:
                  tail ||
                  i18n.t("agy.errors.exitedNoResponse", {
                    code: ev.code ?? i18n.t("agy.errors.unknownCode"),
                  }),
              });
            }
          } else {
            useApp.getState().endRun(runId);
          }
        }
        break;
    }
  };

  if (!inTauri) {
    mockRun(runId, task, text, language, model, effort, handle);
    return true;
  }

  const channel = new Channel<RunEvent>();
  channel.onmessage = handle;

  const settings = useApp.getState().settings;
  const extraArgs = settings.extraArgs
    .split("\n")
    .map((a) => a.trim())
    .filter(Boolean);
  const addDirs: string[] = [];
  if (file?.path) addDirs.push(dirname(file.path));
  if (needsSkill && skillDir && !addDirs.includes(skillDir)) {
    addDirs.push(skillDir);
  }

  try {
    await invoke("run_agy", {
      req: {
        runId,
        bin: settings.bin,
        prompt,
        model,
        effort,
        mode: settings.mode || undefined,
        cwd: settings.cwd || (file?.path ? dirname(file.path) : undefined),
        addDirs,
        timeout: settings.timeout || undefined,
        conversationId: existingConvId,
        skipPermissions: settings.skipPermissions,
        extraArgs,
      },
      onEvent: channel,
    });
  } catch (e) {
    finish("error", { error: String(e) });
  }
  return true;
}

export async function runFromComposer() {
  const st = useApp.getState();
  const task = st.tasks.find((t) => t.id === st.taskId) ?? st.tasks[0];
  if (!task) return;
  const isAudio = task.input === "audio";
  // Cards of long text above the box go with the message, before the typed text.
  const text = composerText(st);
  if (isAudio ? !st.file : !text.trim()) {
    toast.error(isAudio ? i18n.t("agy.toasts.selectAudioFirst") : i18n.t("agy.toasts.emptyInput"));
    return;
  }
  const file = isAudio ? st.file : null;
  const language = task.useLanguage ? st.languages[task.id] || task.defaultLanguage || LANGUAGES[0] : undefined;
  const sessionId = st.activeSessionId;

  // The composer is cleared only once the turn has started, so a refused send keeps the text.
  await executeTurn({ task, text, file, language, sessionId, onStart: () => useApp.getState().clearInput() });
}

function recordErrorText(e: unknown): string {
  const code = String(e);
  const key = `stt.record.errors.${code}`;
  return i18n.exists(key) ? i18n.t(key as never) : i18n.t("stt.record.errors.unknown", { detail: code });
}

/**
 * A recording that Gemini Transcribe Live writes while it runs. Its turn (the user message with
 * the WAV, and the assistant message the words go into) starts with the recording; Stop ends
 * the recording and the turn ends once the last words are written.
 */
interface LiveRecording {
  path: string;
  /** Resolves when the recording has stopped: the finished file, or null when it was thrown away. */
  stopped: Promise<RecordSummary | null>;
  settle: (summary: RecordSummary | null) => void;
  /** Set when the microphone failed: why, in the user's language. The turn keeps what it wrote. */
  micError?: string;
  /** Set once the turn has started. */
  turn?: { runId: string; sessionId: string; userMsgId: string; assistantMsgId: string };
}

let liveRecording: LiveRecording | null = null;

/** The toast that warns of a silence stop, so speech or a stop can take it away. */
const SILENCE_TOAST = "recording-silence";

/**
 * The live run of a recording. If the recording stopped before the run could join it, the
 * whole file is transcribed with the same model instead.
 */
async function transcribeLiveTurn(
  live: LiveRecording,
  args: Parameters<typeof transcribeRecordingLive>[0],
  note: string,
): Promise<SttResult> {
  try {
    return await transcribeRecordingLive(args);
  } catch (e) {
    if (!(e instanceof SttError && e.code === "not_recording")) throw e;
  }
  const summary = await live.stopped;
  if (!summary || args.control.cancelled) throw new SttError("cancelled");
  return transcribe({ engine: "gemini", path: summary.path, note, ...args });
}

/**
 * The record button of an audio task. Recording is a way to get an audio file, accepted like an
 * uploaded one: when it stops, the file is attached to the message, and Send transcribes it with
 * whichever engine and model are picked. With Gemini Transcribe Live picked, the turn starts
 * with the recording instead: the words are written into the chat as they are spoken, and the
 * WAV is kept as the turn's file.
 */
export async function startRecordingFromComposer() {
  const st = useApp.getState();
  const task = st.tasks.find((t) => t.id === st.taskId) ?? st.tasks[0];
  if (!task || task.input !== "audio" || useRecorder.getState().status !== "idle") return;
  const stt = st.settings.stt;
  const liveModel = stt.engine === "gemini" && geminiModel(stt.geminiModel)?.api === "live";
  const busyHere = !!activeRun(st);
  const wantsLive = !busyHere && liveModel;
  const live = wantsLive && (await liveRecordingReady(stt).catch(() => false));
  // Say why the recording will not be written live: an answer is running in this chat, or no key is ready.
  if (liveModel && busyHere) toast.info(i18n.t("stt.record.liveUnavailableBusy"));
  else if (wantsLive && !live) toast.info(i18n.t("stt.record.liveUnavailable"));
  try {
    const { path } = await startRecording(
      {
        device: stt.recordDevice || undefined,
        folder: stt.recordFolder || undefined,
        name: recordingFileName(),
        denoise: stt.recordDenoise,
        autoGain: stt.recordAutoGain,
        live,
      },
      () => void stopRecordingFromComposer(),
      {
        silenceMin: stt.autoStopSilenceMin,
        maxMin: stt.autoStopMaxMin,
        onAutoStop: (why) => {
          toast.dismiss(SILENCE_TOAST);
          toast.info(i18n.t(why === "silence" ? "stt.record.autoStoppedSilence" : "stt.record.autoStoppedMax"));
          void stopRecordingFromComposer();
        },
        // Half a minute before a silence stop, a chance to keep going.
        onSilenceSoon: () =>
          toast.warning(i18n.t("stt.record.silenceSoon"), {
            id: SILENCE_TOAST,
            duration: 35_000,
            action: { label: i18n.t("stt.record.keepRecording"), onClick: keepRecording },
          }),
        onSilenceCleared: () => toast.dismiss(SILENCE_TOAST),
        // A microphone that fails mid-recording stops it the normal way, so the file is kept.
        onError: (err) => {
          const text = recorderErrorText(err);
          toast.error(text);
          if (liveRecording) liveRecording.micError = text;
          void stopRecordingFromComposer();
        },
      },
    );
    if (!live) return;
    let settle: (s: RecordSummary | null) => void = () => {};
    const stopped = new Promise<RecordSummary | null>((resolve) => (settle = resolve));
    const rec: LiveRecording = { path, stopped, settle };
    liveRecording = rec;
    // The note typed so far goes with the turn, as Send would take it.
    const text = composerText(useApp.getState());
    useApp.setState({ text: "", pastes: [] });
    const language = task.useLanguage ? st.languages[task.id] || task.defaultLanguage || LANGUAGES[0] : undefined;
    const file: FileAttachment = { path, name: nameOf(path), ext: "wav", size: 0 };
    void executeTurn({ task, text, file, language, sessionId: st.activeSessionId, live: rec }).then((started) => {
      // Another run began first: the note goes back to the composer, and the file joins it when
      // the recording stops, as without live writing.
      if (started) return;
      const cur = useApp.getState();
      if (text && !cur.text.trim() && cur.pastes.length === 0) cur.loadComposerText(text);
    });
  } catch (e) {
    toast.error(recordErrorText(e));
  }
}

function markersNote(markers: number[]): string {
  const list = markers.map((m) => clock(m)).join(i18n.t("stt.record.listSeparator"));
  return i18n.t("stt.record.markersNote", { list });
}

/** Lets go of recordings older than the kept period (Settings › Speech to text › Recording). */
export function cleanOldRecordings() {
  if (!inTauri) return;
  const { recordFolder, recordKeepDays } = useApp.getState().settings.stt;
  if (recordKeepDays > 0) void cleanRecordings(recordFolder, recordKeepDays).catch(() => {});
}

/**
 * Stop on the record bar (or an automatic stop): finishes the file and attaches it to the
 * message. A recording written live keeps its file in its own turn instead, which ends once the
 * last words are written.
 */
export async function stopRecordingFromComposer() {
  const status = useRecorder.getState().status;
  if (status !== "recording" && status !== "paused") return;
  toast.dismiss(SILENCE_TOAST);
  const live = liveRecording;
  liveRecording = null;
  let result: Awaited<ReturnType<typeof stopRecording>>;
  try {
    result = await stopRecording();
  } catch (e) {
    live?.settle(null);
    toast.error(recordErrorText(e));
    return;
  }
  const { summary, markers } = result;
  cleanOldRecordings();
  const st = useApp.getState();
  if (live?.turn) {
    const { sessionId, userMsgId } = live.turn;
    st.patchMessage(sessionId, userMsgId, (m) => ({
      file: { path: summary.path, name: nameOf(summary.path), ext: "wav", size: summary.size },
      ...(markers.length ? { text: m.text.trim() ? `${m.text.trim()}\n${markersNote(markers)}` : markersNote(markers) } : {}),
    }));
    live.settle(summary);
    return;
  }
  live?.settle(summary);
  if (markers.length) {
    const note = markersNote(markers);
    st.setText(st.text.trim() ? `${st.text.trim()}\n${note}` : note);
  }
  st.setFile({ path: summary.path, name: nameOf(summary.path), ext: "wav", size: summary.size });
  focusInput();
}

/**
 * Discard on the record bar: deletes the recording. A recording written live takes its turn
 * with it.
 */
export async function discardRecordingFromComposer() {
  const live = liveRecording;
  liveRecording = null;
  const control = live?.turn ? sttRuns.get(live.turn.runId) : undefined;
  if (control) stopSttRun(control);
  try {
    await discardRecording();
  } finally {
    live?.settle(null);
    if (live?.turn) useApp.getState().deleteExchange(live.turn.sessionId, live.turn.assistantMsgId);
  }
}

export async function sendFollowUp(promptText: string) {
  const st = useApp.getState();
  const freeTask = st.tasks.find((t) => t.id === FOLLOW_UP_TASK) ?? st.tasks[0];
  if (!freeTask || !st.activeSessionId) return;
  // Until agy has a conversation for this chat (for example after a transcript written by
  // Gemini, Groq or the local engine), executeTurn sends the latest messages along.
  await executeTurn({ task: freeTask, text: promptText, sessionId: st.activeSessionId });
}

export async function runQuickAction(
  sessionId: string,
  assistantMessageId: string,
  targetTaskId: QuickActionKind,
  language?: string,
) {
  const st = useApp.getState();
  if (runIn(st, sessionId)) {
    toast.info(i18n.t("agy.toasts.alreadyRunning"));
    return;
  }
  const sess = st.sessions.find((x) => x.id === sessionId);
  if (!sess) return;
  const sourceMsg = sess.messages.find((m) => m.id === assistantMessageId && m.role === "assistant");
  if (!sourceMsg) return;
  const sourceText = sourceMsg.text.trim();
  if (!sourceText) return;
  const targetTask = st.tasks.find((t) => t.id === targetTaskId);
  if (!targetTask) return;

  const resolvedLanguage = targetTask.useLanguage
    ? language || st.settings.quickTranslateLanguage || targetTask.defaultLanguage || LANGUAGES[0]
    : undefined;

  await executeTurn({
    task: targetTask,
    text: sourceText,
    language: resolvedLanguage,
    sessionId,
    fresh: true,
    quickAction: { fromMessageId: assistantMessageId, kind: targetTaskId },
  });
}

export async function retryMessage(sessionId: string, assistantMessageId: string) {
  const st = useApp.getState();
  if (runIn(st, sessionId)) return;
  const sess = st.sessions.find((x) => x.id === sessionId);
  if (!sess) return;
  const idx = sess.messages.findIndex((m) => m.id === assistantMessageId);
  if (idx < 0) return;
  const prevUser = idx > 0 && sess.messages[idx - 1].role === "user" ? sess.messages[idx - 1] : undefined;
  if (!prevUser) return;
  const task = st.tasks.find((t) => t.id === (prevUser.taskId || sess.taskId)) ?? st.tasks[0];
  if (!task) return;
  if (prevUser.file && liveRecording?.path === prevUser.file.path) {
    toast.info(i18n.t("stt.record.stillRecording"));
    return;
  }

  await executeTurn({
    task,
    text: prevUser.text,
    file: prevUser.file,
    language: prevUser.language,
    sessionId,
    reuseUserMsgId: prevUser.id,
    fresh: !!prevUser.quickAction,
    quickAction: prevUser.quickAction,
  });
}

/** How many messages "Edit and resend" on `userMessageId` removes besides that request's own answer. */
export function laterMessageCount(sessionId: string, userMessageId: string): number {
  const sess = useApp.getState().sessions.find((x) => x.id === sessionId);
  if (!sess) return 0;
  const idx = sess.messages.findIndex((m) => m.id === userMessageId);
  if (idx < 0) return 0;
  const ownAnswer = sess.messages[idx + 1]?.role === "assistant" ? 1 : 0;
  return Math.max(0, sess.messages.length - idx - 1 - ownAnswer);
}

/**
 * Puts a request back in the composer and removes it and everything after it. When agy's
 * conversation already holds removed turns, the chat leaves that conversation, and the next
 * turn sends the remaining messages along instead.
 */
export function editAndResend(sessionId: string, userMessageId: string) {
  const st = useApp.getState();
  if (runIn(st, sessionId)) return;
  const sess = st.sessions.find((x) => x.id === sessionId);
  if (!sess) return;
  const idx = sess.messages.findIndex((m) => m.id === userMessageId);
  if (idx < 0) return;
  const msg = sess.messages[idx];
  const kept = sess.messages.slice(0, idx);
  const removed = sess.messages.slice(idx);
  const leaveConversation = removesSeenTurns(removed, sess.conversationId);

  if (kept.length === 0) {
    st.deleteSession(sessionId);
  } else {
    st.patchSession(sessionId, () => ({
      messages: kept,
      updatedAt: Date.now(),
      ...(leaveConversation ? { conversationId: undefined } : {}),
    }));
  }
  const nextTaskId = msg.taskId && st.tasks.some((t) => t.id === msg.taskId) ? msg.taskId : st.taskId;
  st.set({
    text: msg.text,
    file: msg.file ?? null,
    taskId: nextTaskId,
    ...(msg.language ? { languages: { ...st.languages, [nextTaskId]: msg.language } } : {}),
  });
  focusInput();
}

// ---------------------------------------------------------------------------
// Browser preview mock (used only when running `pnpm dev` outside Tauri)
// ---------------------------------------------------------------------------

const mockCancels = new Map<string, () => void>();

function mockRun(
  id: string,
  task: TaskPreset,
  text: string,
  language: string | undefined,
  model: string | undefined,
  effort: string | undefined,
  emit: (e: RunEvent) => void,
) {
  let sample: string;
  if (task.id === "translate") {
    sample = i18n.t("agy.mock.translate", { language: language || "English" });
  } else if (task.id === "transcribe") {
    sample = i18n.t("agy.mock.transcribe");
  } else if (task.id === "correct" && text.trim()) {
    sample = i18n.t("agy.mock.correct");
  } else {
    sample = i18n.t("agy.mock.default");
  }

  const chunks = sample.match(/.{1,5}/gsu) ?? [sample];
  let i = 0;
  let stopped = false;
  const cmdParts = [`agy -p "<prompt>" --output-format stream-json`];
  if (model) cmdParts.push(`--model ${model}`);
  if (effort) cmdParts.push(`--effort ${effort}`);
  emit({ kind: "started", command: cmdParts.join(" ") });
  emit({ kind: "json", data: { event: "init", conversation_id: id, init: { model: model || "gemini-4-hydrogen-low" } } });
  emit({ kind: "stderr", line: "[demo] running in browser preview mode" });

  if (task.input === "audio") {
    emit({
      kind: "json",
      data: {
        event: "step_update",
        step_update: {
          step_index: 1,
          step_type: "tool_call",
          state: "DONE",
          tool_name: "read_file",
          tool_info: { name: "read_file", parameters: { Path: "/home/user/Music/sample-voice.m4a" } },
          duration_seconds: 0.4,
        },
      },
    });
  }

  const timer = setInterval(() => {
    if (stopped) return;
    if (i < chunks.length) {
      emit({
        kind: "json",
        data: {
          event: "step_update",
          step_update: { step_type: "agent_response", state: "ACTIVE", text_delta: chunks[i++] },
        },
      });
    } else {
      clearInterval(timer);
      mockCancels.delete(id);
      emit({
        kind: "json",
        data: {
          event: "result",
          result: {
            status: "SUCCESS",
            response: sample,
            duration_seconds: 1.8,
            usage: { input_tokens: 940, output_tokens: 165, total_tokens: 1105 },
          },
        },
      });
      emit({ kind: "exit", code: 0, canceled: false });
    }
  }, 30);

  mockCancels.set(id, () => {
    stopped = true;
    clearInterval(timer);
    mockCancels.delete(id);
    emit({ kind: "exit", code: null, canceled: true });
  });
}

interface MockPtyHandle {
  write: (data: string) => void;
  kill: () => void;
}

const mockPtys = new Map<string, MockPtyHandle>();
let mockPtySeq = 1;
let mockLoggedOut = false;

function mockPtyStart(kind: PtyKind, onEvent: (ev: PtyEvent) => void): string {
  const id = `mock-pty-${mockPtySeq++}`;

  if (kind === "logout") {
    const bootLines = [
      "Welcome to the Antigravity CLI. You are currently not signed in.\r\nSigning in...\r\n",
      "Antigravity CLI 1.5.22\r\nuser@example.com (Google AI Pro)\r\n\r\n> \r\n? for shortcuts\r\n",
    ];
    let idx = 0;
    let stopped = false;
    let finishing = false;
    let menuShown = false;
    let inputBuf = "";
    let finishTimer: number | undefined;

    const bootTimer = window.setInterval(() => {
      if (stopped) return;
      if (idx < bootLines.length) {
        onEvent({ type: "data", data: bootLines[idx++] });
      } else {
        window.clearInterval(bootTimer);
      }
    }, 500);

    mockPtys.set(id, {
      write: (data) => {
        if (stopped || finishing) return;
        if (data === "\x03") return;
        onEvent({ type: "data", data });
        inputBuf += data;
        if (!menuShown && inputBuf.includes("/logout")) {
          menuShown = true;
          onEvent({
            type: "data",
            data: "\r\n/logout   Log out\r\n↑/↓ Navigate · enter Select · tab Complete\r\n",
          });
        }
        if (inputBuf.includes("/logout") && (inputBuf.includes("\r") || inputBuf.includes("\n"))) {
          finishing = true;
          finishTimer = window.setTimeout(() => {
            if (stopped) return;
            mockLoggedOut = true;
            onEvent({ type: "data", data: "\r\n\x1b[32mSigned out.\x1b[0m\r\n" });
          }, 400);
        }
      },
      kill: () => {
        if (stopped) return;
        stopped = true;
        window.clearInterval(bootTimer);
        if (finishTimer !== undefined) window.clearTimeout(finishTimer);
        mockPtys.delete(id);
        onEvent({ type: "exit", code: null });
      },
    });
    return id;
  }

  if (kind === "login") {
    const bootLines = [
      "Open this link in a browser to log in with Google:\r\n\r\n",
      "  https://accounts.google.com/o/oauth2/auth?access_type=offline&client_id=demo\r\n",
      "&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback&response_type=code\r\n\r\n",
      "Then paste the authorization code, or the full URL of the page you land on, and press Enter:\r\n",
    ];
    let idx = 0;
    let stopped = false;
    let finishing = false;
    let inputBuf = "";
    let finishTimer: number | undefined;

    const bootTimer = window.setInterval(() => {
      if (stopped) return;
      if (idx < bootLines.length) {
        onEvent({ type: "data", data: bootLines[idx++] });
      } else {
        window.clearInterval(bootTimer);
      }
    }, 220);

    mockPtys.set(id, {
      write: (data) => {
        if (stopped || finishing) return;
        onEvent({ type: "data", data });
        inputBuf += data;
        if (inputBuf.includes("\r") || inputBuf.includes("\n")) {
          finishing = true;
          const submitted = inputBuf.trim();
          finishTimer = window.setTimeout(() => {
            if (stopped) return;
            if (submitted.toLowerCase() === "invalid") {
              onEvent({ type: "data", data: "\r\n\x1b[31mError: invalid authorization code\x1b[0m\r\n" });
              mockPtys.delete(id);
              onEvent({ type: "exit", code: 1 });
            } else {
              mockLoggedOut = false;
              onEvent({ type: "data", data: "\r\n\x1b[32m✓ Signed in (preview mode).\x1b[0m\r\n" });
              mockPtys.delete(id);
              onEvent({ type: "exit", code: 0 });
            }
          }, 550);
        }
      },
      kill: () => {
        if (stopped) return;
        stopped = true;
        window.clearInterval(bootTimer);
        if (finishTimer !== undefined) window.clearTimeout(finishTimer);
        mockPtys.delete(id);
        onEvent({ type: "exit", code: null });
      },
    });
    return id;
  }

  const lines =
    kind === "install"
      ? [
          "\x1b[36m[preview]\x1b[0m curl -fsSL https://antigravity.google/cli/install.sh | bash\r\n",
          "Downloading Antigravity CLI (demo)…\r\n",
          "Installing to ~/.local/bin/agy…\r\n",
          "\x1b[32m✓ agy installed successfully (preview mode).\x1b[0m\r\n",
        ]
      : [
          "\x1b[36m[preview]\x1b[0m agy update\r\n",
          "Checking latest release…\r\n",
          "\x1b[32m✓ agy is up to date (preview mode).\x1b[0m\r\n",
        ];

  let idx = 0;
  let stopped = false;
  const timer = window.setInterval(() => {
    if (stopped) return;
    if (idx < lines.length) {
      onEvent({ type: "data", data: lines[idx++] });
    } else {
      window.clearInterval(timer);
      mockPtys.delete(id);
      onEvent({ type: "exit", code: 0 });
    }
  }, 450);

  mockPtys.set(id, {
    write: (data) => {
      if (!stopped) onEvent({ type: "data", data });
    },
    kill: () => {
      if (stopped) return;
      stopped = true;
      window.clearInterval(timer);
      mockPtys.delete(id);
      onEvent({ type: "exit", code: null });
    },
  });

  return id;
}

function mockPtyWrite(id: string, data: string) {
  mockPtys.get(id)?.write(data);
}

function mockPtyKill(id: string) {
  mockPtys.get(id)?.kill();
}
