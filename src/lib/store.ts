import { create } from "zustand";
import { persist } from "zustand/middleware";
import { toast } from "sonner";
import i18n from "@/i18n";
import type { FileAttachment } from "./io";
import { runGuarded } from "./leaveGuard";
import { createDebouncedStorage } from "./persistStorage";
import { isLongText, joinComposerText, type TextPaste } from "./pastes";
import { evictSessions, slimSessionsForStorage } from "./sessions";
import { DEFAULT_STT_SETTINGS, normalizeSttSettings, type SttSettings } from "./stt/catalog";
import type { SetupTarget } from "./stt/setup";
import type { SttProgress } from "./stt/types";
import {
  DEFAULT_PREAMBLE,
  DEFAULT_TASKS,
  isBuiltinTaskId,
  isLegacyPreamble,
  LEGACY_DEFAULT_PROMPTS,
  type TaskPreset,
  withBuiltinTasks,
} from "./tasks";

export type ThemeMode = "light" | "dark" | "system";
export type GroupColor = "indigo" | "emerald" | "amber" | "rose" | "sky" | "violet";
export type SettingsTab =
  | "model"
  | "stt"
  | "record"
  | "export"
  | "agy"
  | "appearance"
  | "prompts"
  | "backup"
  | "updates"
  | "advanced";
export type ExportFormat = "docx" | "pdf" | "txt" | "md";
export interface ChatGroup {
  id: string;
  name: string;
  color: GroupColor;
}

export interface Settings {
  bin: string;
  model: string;
  effort: string;
  mode: string;
  timeout: string;
  cwd: string;
  skipPermissions: boolean;
  extraArgs: string;
  preamble: string;
  theme: ThemeMode;
  uiScale: number;
  uiLanguage: "fa" | "ar" | "en" | "";
  quickTranslateLanguage: string;
  exportFont: string;
  exportFontSize: number;
  exportJustify: boolean;
  lastExportDir: string;
  lastExportFormat: ExportFormat;
  closeToTray: boolean;
  trayHintShown: boolean;
  appUpdateAutoCheck: boolean;
  appUpdateSkippedVersion: string;
  groups: ChatGroup[];
  /** Speech-to-text engines other than agy (Gemini, Groq, local). */
  stt: SttSettings;
}

export const DEFAULT_SETTINGS: Settings = {
  bin: "agy",
  model: "",
  effort: "",
  mode: "",
  timeout: "",
  cwd: "",
  skipPermissions: false,
  extraArgs: "",
  preamble: DEFAULT_PREAMBLE,
  theme: "system",
  uiScale: 100,
  uiLanguage: "",
  quickTranslateLanguage: "",
  exportFont: "B Nazanin",
  exportFontSize: 14,
  exportJustify: true,
  lastExportDir: "",
  lastExportFormat: "docx",
  closeToTray: true,
  trayHintShown: false,
  appUpdateAutoCheck: true,
  appUpdateSkippedVersion: "",
  groups: [],
  stt: DEFAULT_STT_SETTINGS,
};

export type MessageStatus = "running" | "done" | "error" | "canceled";

export interface StepInfo {
  index: number;
  type: string;
  state: string;
  tool?: string;
  detail?: string;
  duration?: number;
}

export interface Usage {
  input_tokens?: number;
  output_tokens?: number;
  thinking_tokens?: number;
  cache_read_tokens?: number;
  total_tokens?: number;
}

export type QuickActionKind = "correct" | "translate" | "summarize";

export interface QuickActionMeta {
  fromMessageId: string;
  kind: QuickActionKind;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  file?: FileAttachment;
  taskId?: string;
  taskTitle?: string;
  language?: string;
  timestamp: number;
  status?: MessageStatus;
  error?: string;
  stderr?: string[];
  steps?: StepInfo[];
  usage?: Usage;
  duration?: number;
  finishedAt?: number;
  command?: string;
  prompt?: string;
  conversationId?: string;
  model?: string;
  effort?: string;
  showDiff?: boolean;
  sourceText?: string;
  quickAction?: QuickActionMeta;
  /** Set when a speech engine other than agy wrote this answer. */
  sttEngine?: "gemini" | "groq" | "cohere" | "local";
  /** What that engine is doing now, while the answer runs. */
  sttProgress?: SttProgress;
  sttErrorCode?: string;
  /** A caution shown under a finished answer (e.g. a transcript that may be incomplete). */
  notice?: string;
  /** "info" draws the notice as a quiet note instead of a warning. */
  noticeTone?: "info";
  /** The warning offers to transcribe the whole recording again (a live turn that stopped early). */
  noticeRetry?: boolean;
}

export interface ChatSession {
  id: string;
  title: string;
  taskId: string;
  createdAt: number;
  updatedAt: number;
  pinned?: boolean;
  groupId?: string;
  conversationId?: string;
  messages: ChatMessage[];
}

export interface RunningInfo {
  runId: string;
  sessionId: string;
  messageId: string;
  startedAt: number;
}

/** Answers being written, by chat: each chat runs on its own, so one never waits for another. */
export type RunMap = Readonly<Record<string, RunningInfo>>;

/** The answer being written in `sessionId`, if any. */
export function runIn(s: { runs: RunMap }, sessionId: string | null | undefined): RunningInfo | undefined {
  return sessionId ? s.runs[sessionId] : undefined;
}

/** The answer being written in the open chat, if any. */
export function activeRun(s: { runs: RunMap; activeSessionId: string | null }): RunningInfo | undefined {
  return runIn(s, s.activeSessionId);
}

/** Whether an answer is being written in any chat. */
export function anyRun(s: { runs: RunMap }): boolean {
  for (const _ in s.runs) return true;
  return false;
}

/** The run writing message `messageId`, if any. */
export function runOfMessage(s: { runs: RunMap }, messageId: string): RunningInfo | undefined {
  return Object.values(s.runs).find((r) => r.messageId === messageId);
}

export const INPUT_ID = "agyshell-input";

/** The text a message from the composer sends: its cards of long text, then the typed text. */
export function composerText(s: Pick<AppState, "pastes" | "text">): string {
  return joinComposerText(s.pastes, s.text);
}

export function focusInput() {
  const tryFocus = (retries: number) => {
    const el = document.getElementById(INPUT_ID) as HTMLTextAreaElement | null;
    if (!el) return;
    if (el.closest("[inert]") && retries > 0) {
      requestAnimationFrame(() => tryFocus(retries - 1));
      return;
    }
    el.focus();
    const len = el.value.length;
    el.setSelectionRange(len, len);
  };
  requestAnimationFrame(() => tryFocus(1));
}

/**
 * True while Settings is open: the chat sidebar then shows as its icon rail, so the
 * settings page has the whole width. The saved `sidebarOpen` is left as it is, so the
 * sidebar comes back as it was when Settings closes.
 */
export function isSettingsRail(s: Pick<AppState, "settingsOpen">): boolean {
  return s.settingsOpen;
}

interface AppState {
  settings: Settings;
  tasks: TaskPreset[];
  taskId: string;
  sessions: ChatSession[];
  activeSessionId: string | null;

  text: string;
  file: FileAttachment | null;
  /** Long text held as cards above the message box; sent before the box's text (see {@link composerText}). */
  pastes: TextPaste[];
  languages: Record<string, string>;

  sidebarOpen: boolean;
  /**
   * While Settings is open the sidebar shows as its icon rail; this is whether the user
   * opened it anyway (Ctrl+B or the rail's toggle). Not saved, and the saved `sidebarOpen` stays as it is.
   */
  settingsRailOpen: boolean;
  settingsOpen: boolean;
  settingsTab: SettingsTab;
  setupTarget: SetupTarget | null;
  editingTaskId: string | null;
  dragging: boolean;
  /** Answers being written, by chat id (see {@link runIn}, {@link activeRun}, {@link anyRun}). */
  runs: RunMap;

  set: (patch: Partial<AppState>) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  resetSettings: () => void;

  selectTask: (id: string) => void;
  upsertTask: (task: TaskPreset) => void;
  deleteTask: (id: string) => void;
  resetTask: (id: string) => void;
  resetAllTasks: () => void;
  replaceTasks: (tasks: TaskPreset[]) => void;

  setText: (text: string) => void;
  setFile: (file: FileAttachment | null) => void;
  /** Adds `text` as a card above the message box when it is long, and returns whether it did. */
  attachLongText: (text: string) => boolean;
  updatePaste: (id: string, text: string) => void;
  removePaste: (id: string) => void;
  /** Replaces the message box's text and cards with `text`: a card when it is long. */
  loadComposerText: (text: string) => void;
  setLanguage: (taskId: string, lang: string) => void;
  clearInput: () => void;
  sendToComposer: (text: string, taskId?: string) => void;

  setSidebarOpen: (open: boolean) => void;
  toggleSidebar: () => void;
  /** Opens Settings on `tab`, or on the section used last when no tab is given. */
  openSettings: (tab?: SettingsTab, taskId?: string | null, target?: SetupTarget) => void;
  /** Closes Settings, after asking about unsaved changes. */
  closeSettings: () => void;
  /** Switches the Settings section, after asking about unsaved changes. */
  setSettingsTab: (tab: SettingsTab) => void;

  newChat: () => void;
  selectSession: (id: string) => void;
  renameSession: (id: string, title: string) => void;
  togglePin: (id: string) => void;
  setSessionGroup: (id: string, groupId: string | undefined) => void;
  deleteSession: (id: string) => void;
  clearAllSessions: () => void;

  createGroup: (name: string, color: GroupColor) => ChatGroup;
  renameGroup: (id: string, name: string, color: GroupColor) => void;
  deleteGroup: (id: string) => void;

  upsertSession: (session: ChatSession) => void;
  patchSession: (id: string, fn: (s: ChatSession) => Partial<ChatSession>) => void;
  patchMessage: (sessionId: string, messageId: string, fn: (m: ChatMessage) => Partial<ChatMessage>) => void;
  deleteExchange: (sessionId: string, assistantMsgId: string) => void;
  /** Puts back a deleted chat at the place it had in the list. */
  restoreSession: (session: ChatSession, index: number, makeActive: boolean) => void;
  /** Puts back deleted messages at the place they had in their chat. */
  restoreMessages: (sessionId: string, messages: ChatMessage[], index: number) => void;
  /** Records a run that started in its chat. */
  startRun: (run: RunningInfo) => void;
  /** Forgets run `runId` once it has ended; a newer run in the same chat is kept. */
  endRun: (runId: string) => void;
}

export const MAX_SESSIONS = 150;

type PersistedState = Pick<AppState, "settings" | "tasks" | "taskId" | "sessions" | "languages" | "sidebarOpen">;

/**
 * Saved state is written at most every 750 ms, and once more when the window hides or a run
 * ends, so a streaming answer doesn't turn every word into a full write of every chat.
 */
const persistStorage = createDebouncedStorage<PersistedState>({
  delay: 750,
  prepare: (state) => ({ ...state, sessions: slimSessionsForStorage(state.sessions) }),
  onQuotaExceeded: () => {
    toast.error(i18n.t("common.toasts.storageFull"), {
      description: i18n.t("common.toasts.storageFullHint"),
    });
  },
  onError: (error, op) => console.error(`Saved state ${op} failed`, error),
});

/** Writes any pending change to saved state now. */
export function flushPersist() {
  persistStorage.flush();
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flushPersist);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushPersist();
  });
}

function cancelRunningMessages(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((m) =>
    m.status === "running" ? { ...m, status: "canceled" as const, error: i18n.t("chat.closedBeforeFinish") } : m,
  );
}

/**
 * Settings keys of removed features, dropped from older saved settings: the batch/library
 * features and the old palette themes (`background`, `backgroundMotion`).
 */
const REMOVED_SETTINGS_KEYS = [
  "background",
  "backgroundMotion",
  "batchConcurrency",
  "batchDelaySec",
  "batchJitter",
  "batchRetries",
  "translateChunkWords",
  "batchSkipDone",
] as const;

function stripRemovedSettings<T extends object>(settings: T): T {
  const next = { ...settings } as Record<string, unknown>;
  for (const key of REMOVED_SETTINGS_KEYS) delete next[key];
  return next as T;
}

export const useApp = create<AppState>()(
  persist(
    (set, get) => ({
      settings: DEFAULT_SETTINGS,
      tasks: DEFAULT_TASKS,
      taskId: DEFAULT_TASKS[0].id,
      sessions: [],
      activeSessionId: null,

      text: "",
      file: null,
      pastes: [],
      languages: {},

      sidebarOpen: true,
      settingsRailOpen: false,
      settingsOpen: false,
      settingsTab: "model",
      setupTarget: null,
      editingTaskId: null,
      dragging: false,
      runs: {},

      set: (patch) => set(patch),
      updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
      resetSettings: () =>
        set((s) => ({
          settings: {
            ...DEFAULT_SETTINGS,
            groups: s.settings.groups,
            uiLanguage: s.settings.uiLanguage,
            trayHintShown: s.settings.trayHintShown,
          },
        })),

      selectTask: (id) =>
        set((s) => {
          const t = s.tasks.find((x) => x.id === id);
          if (!t) return {};
          return {
            taskId: id,
            file: t.input === "audio" ? s.file : null,
          };
        }),

      upsertTask: (task) =>
        set((s) => {
          const exists = s.tasks.some((t) => t.id === task.id);
          return {
            tasks: exists ? s.tasks.map((t) => (t.id === task.id ? task : t)) : [...s.tasks, task],
          };
        }),

      deleteTask: (id) =>
        set((s) => {
          // Built-in tasks can only be reset, never deleted.
          if (isBuiltinTaskId(id)) return {};
          const tasks = s.tasks.filter((t) => t.id !== id);
          return {
            tasks,
            taskId: s.taskId === id ? (tasks[0]?.id ?? "") : s.taskId,
          };
        }),

      resetTask: (id) =>
        set((s) => {
          const def = DEFAULT_TASKS.find((t) => t.id === id);
          if (!def) return {};
          return { tasks: s.tasks.map((t) => (t.id === id ? def : t)) };
        }),

      resetAllTasks: () =>
        set((s) => {
          const custom = s.tasks.filter((t) => !DEFAULT_TASKS.some((d) => d.id === t.id));
          return { tasks: [...DEFAULT_TASKS, ...custom] };
        }),

      replaceTasks: (incoming) =>
        set((s) => {
          const tasks = withBuiltinTasks(incoming);
          return {
            tasks,
            taskId: tasks.some((t) => t.id === s.taskId) ? s.taskId : (tasks[0]?.id ?? ""),
          };
        }),

      setText: (text) => set({ text }),
      setFile: (file) => set({ file }),
      setLanguage: (taskId, lang) => set((s) => ({ languages: { ...s.languages, [taskId]: lang } })),
      attachLongText: (text) => {
        if (!isLongText(text)) return false;
        set((s) => ({ pastes: [...s.pastes, { id: crypto.randomUUID(), text: text.trim() }] }));
        return true;
      },
      updatePaste: (id, text) => set((s) => ({ pastes: s.pastes.map((p) => (p.id === id ? { ...p, text } : p)) })),
      removePaste: (id) => set((s) => ({ pastes: s.pastes.filter((p) => p.id !== id) })),
      loadComposerText: (text) =>
        set(isLongText(text) ? { text: "", pastes: [{ id: crypto.randomUUID(), text: text.trim() }] } : { text, pastes: [] }),
      clearInput: () => set({ text: "", file: null, pastes: [] }),
      sendToComposer: (text, taskId) => {
        get().loadComposerText(text);
        set((s) => (taskId && s.tasks.some((t) => t.id === taskId) ? { taskId } : {}));
        focusInput();
      },

      setSidebarOpen: (open) => set(isSettingsRail(get()) ? { settingsRailOpen: open } : { sidebarOpen: open }),
      toggleSidebar: () =>
        set((s) => (isSettingsRail(s) ? { settingsRailOpen: !s.settingsRailOpen } : { sidebarOpen: !s.sidebarOpen })),
      openSettings: (tab, taskId = null, target) => {
        const s = get();
        const next = tab ?? s.settingsTab;
        const apply = () =>
          set({
            settingsOpen: true,
            settingsTab: next,
            setupTarget: target ?? null,
            editingTaskId: taskId,
            ...(s.settingsOpen ? {} : { settingsRailOpen: false }),
          });
        if (s.settingsOpen && (next !== s.settingsTab || taskId)) runGuarded(apply);
        else apply();
      },

      closeSettings: () => {
        if (!get().settingsOpen) return;
        runGuarded(() => set({ settingsOpen: false }));
      },

      setSettingsTab: (tab) => {
        if (get().settingsTab === tab) return;
        runGuarded(() => set({ settingsTab: tab, setupTarget: null }));
      },

      newChat: () =>
        runGuarded(() => {
          set({ activeSessionId: null, settingsOpen: false });
          focusInput();
        }),

      selectSession: (id) =>
        runGuarded(() =>
          set((s) => {
            const sess = s.sessions.find((x) => x.id === id);
            if (!sess) return {};
            const taskExists = s.tasks.some((t) => t.id === sess.taskId);
            return {
              activeSessionId: id,
              taskId: taskExists ? sess.taskId : s.taskId,
              settingsOpen: false,
            };
          }),
        ),

      renameSession: (id, title) => {
        const clean = title.trim();
        if (!clean) return;
        set((s) => ({
          sessions: s.sessions.map((x) => (x.id === id ? { ...x, title: clean } : x)),
        }));
      },

      togglePin: (id) =>
        set((s) => ({
          sessions: s.sessions.map((x) => (x.id === id ? { ...x, pinned: !x.pinned } : x)),
        })),

      setSessionGroup: (id, groupId) =>
        set((s) => ({
          sessions: s.sessions.map((x) => (x.id === id ? { ...x, groupId } : x)),
        })),

      deleteSession: (id) =>
        set((s) => {
          const sessions = s.sessions.filter((x) => x.id !== id);
          return {
            sessions,
            activeSessionId: s.activeSessionId === id ? null : s.activeSessionId,
          };
        }),

      clearAllSessions: () =>
        set((s) => {
          const kept = s.sessions.filter((x) => !!s.runs[x.id]);
          return {
            sessions: kept,
            activeSessionId: s.activeSessionId && s.runs[s.activeSessionId] ? s.activeSessionId : null,
          };
        }),

      createGroup: (name, color) => {
        const group: ChatGroup = { id: `grp-${Date.now().toString(36)}`, name: name.trim(), color };
        set((s) => ({
          settings: { ...s.settings, groups: [...s.settings.groups, group] },
        }));
        return group;
      },

      renameGroup: (id, name, color) =>
        set((s) => ({
          settings: {
            ...s.settings,
            groups: s.settings.groups.map((g) => (g.id === id ? { ...g, name: name.trim(), color } : g)),
          },
        })),

      deleteGroup: (id) =>
        set((s) => ({
          settings: {
            ...s.settings,
            groups: s.settings.groups.filter((g) => g.id !== id),
          },
          sessions: s.sessions.map((x) => (x.groupId === id ? { ...x, groupId: undefined } : x)),
        })),

      upsertSession: (session) =>
        set((s) => {
          const exists = s.sessions.some((x) => x.id === session.id);
          const next = exists
            ? s.sessions.map((x) => (x.id === session.id ? session : x))
            : evictSessions([session, ...s.sessions], MAX_SESSIONS, [
                session.id,
                ...Object.keys(s.runs),
                s.activeSessionId,
              ]);
          return { sessions: next };
        }),

      patchSession: (id, fn) =>
        set((s) => ({
          sessions: s.sessions.map((x) => (x.id === id ? { ...x, ...fn(x) } : x)),
        })),

      patchMessage: (sessionId, messageId, fn) =>
        set((s) => ({
          sessions: s.sessions.map((x) =>
            x.id === sessionId
              ? {
                  ...x,
                  messages: x.messages.map((m) => (m.id === messageId ? { ...m, ...fn(m) } : m)),
                }
              : x,
          ),
        })),

      deleteExchange: (sessionId, assistantMsgId) => {
        const sess = get().sessions.find((x) => x.id === sessionId);
        if (!sess) return;
        const idx = sess.messages.findIndex((m) => m.id === assistantMsgId);
        if (idx < 0) return;
        const dropIds = new Set<string>([assistantMsgId]);
        if (idx > 0 && sess.messages[idx - 1].role === "user") {
          dropIds.add(sess.messages[idx - 1].id);
        }
        const remaining = sess.messages.filter((m) => !dropIds.has(m.id));
        if (remaining.length === 0) {
          get().deleteSession(sessionId);
        } else {
          get().patchSession(sessionId, () => ({ messages: remaining, updatedAt: Date.now() }));
        }
      },

      restoreSession: (session, index, makeActive) =>
        set((s) => {
          if (s.sessions.some((x) => x.id === session.id)) return {};
          const restored = { ...session, messages: cancelRunningMessages(session.messages) };
          const at = Math.max(0, Math.min(index, s.sessions.length));
          const sessions = [...s.sessions.slice(0, at), restored, ...s.sessions.slice(at)];
          return {
            sessions,
            ...(makeActive ? { activeSessionId: session.id, settingsOpen: false } : {}),
          };
        }),

      restoreMessages: (sessionId, messages, index) =>
        set((s) => ({
          sessions: s.sessions.map((x) => {
            if (x.id !== sessionId) return x;
            const ids = new Set(x.messages.map((m) => m.id));
            const missing = cancelRunningMessages(messages.filter((m) => !ids.has(m.id)));
            if (missing.length === 0) return x;
            const at = Math.max(0, Math.min(index, x.messages.length));
            return { ...x, messages: [...x.messages.slice(0, at), ...missing, ...x.messages.slice(at)] };
          }),
        })),

      startRun: (run) => set((s) => ({ runs: { ...s.runs, [run.sessionId]: run } })),
      endRun: (runId) =>
        set((s) => {
          const entry = Object.entries(s.runs).find(([, r]) => r.runId === runId);
          if (!entry) return {};
          const { [entry[0]]: _, ...rest } = s.runs;
          return { runs: rest };
        }),
    }),
    {
      name: "agyshell-v2",
      version: 8,
      storage: persistStorage,
      migrate: (persisted, version) => {
        if (!persisted || typeof persisted !== "object") return persisted as AppState;
        let next: Partial<AppState> = { ...(persisted as Partial<AppState>) };
        if (next.settings) {
          next = { ...next, settings: stripRemovedSettings(next.settings) };
        }
        if (version < 5 && Array.isArray(next.tasks)) {
          next = {
            ...next,
            tasks: next.tasks.map((task) => {
              if (!isBuiltinTaskId(task.id)) return task;
              const legacyPrompts = LEGACY_DEFAULT_PROMPTS[task.id];
              const def = DEFAULT_TASKS.find((d) => d.id === task.id);
              if (!legacyPrompts || !def || !legacyPrompts.includes(task.prompt)) return task;
              return {
                ...task,
                prompt: def.prompt,
                description: def.description,
                placeholder: def.placeholder,
                icon: def.icon,
                defaultLanguage: def.defaultLanguage,
                ...(def.transcribeStyle ? { transcribeStyle: task.transcribeStyle ?? def.transcribeStyle } : {}),
              };
            }),
          };
        }
        return next as AppState;
      },
      partialize: (s): PersistedState => ({
        settings: s.settings,
        tasks: s.tasks,
        taskId: s.taskId,
        sessions: s.sessions,
        languages: s.languages,
        sidebarOpen: s.sidebarOpen,
      }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<AppState>;
        // Every built-in task is always present, carries the current default prompt unless the
        // user edited it, and custom tasks are kept as they are.
        const mergedTasks = p.tasks && p.tasks.length > 0 ? withBuiltinTasks(p.tasks) : DEFAULT_TASKS;
        const storedPreamble = p.settings?.preamble;
        return {
          ...current,
          ...p,
          settings: {
            ...DEFAULT_SETTINGS,
            ...stripRemovedSettings(p.settings ?? {}),
            ...(isLegacyPreamble(storedPreamble) ? { preamble: DEFAULT_PREAMBLE } : {}),
            stt: normalizeSttSettings(p.settings?.stt),
          },
          tasks: mergedTasks,
          taskId: p.taskId && mergedTasks.some((t) => t.id === p.taskId) ? p.taskId : current.taskId,
          sessions: (p.sessions ?? []).map((sess) => ({
            ...sess,
            messages: cancelRunningMessages(sess.messages),
          })),
        };
      },
    },
  ),
);

export function useActiveSession(): ChatSession | undefined {
  return useApp((s) => (s.activeSessionId ? s.sessions.find((x) => x.id === s.activeSessionId) : undefined));
}

export function useActiveTask(): TaskPreset | undefined {
  return useApp((s) => s.tasks.find((t) => t.id === s.taskId) ?? s.tasks[0]);
}

export function updateSttSettings(patch: Partial<SttSettings>) {
  const st = useApp.getState();
  st.updateSettings({ stt: { ...st.settings.stt, ...patch } });
}
