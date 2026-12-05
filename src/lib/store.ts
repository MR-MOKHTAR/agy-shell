import { create } from "zustand";
import { persist } from "zustand/middleware";
import i18n from "@/i18n";
import type { ScanResult } from "./batch-api";
import type { FileAttachment } from "./io";
import { BATCH_DEFAULTS, clampSetting } from "./jobs/limits";
import { useJobs } from "./jobs/store";
import type { JobKind, JobSource } from "./jobs/types";
import {
  DEFAULT_PREAMBLE,
  DEFAULT_TASKS,
  isBuiltinTaskId,
  isLegacyPreamble,
  LEGACY_DEFAULT_PROMPTS,
  type TaskPreset,
  withBuiltinTasks,
} from "./tasks";

export type BackgroundId = "github" | "dracula" | "catppuccin" | "nord" | "one" | "neutral";

const VALID_BACKGROUNDS: ReadonlySet<string> = new Set<BackgroundId>([
  "github",
  "dracula",
  "catppuccin",
  "nord",
  "one",
  "neutral",
]);

function coerceBackgroundId(id?: string): BackgroundId {
  return id && VALID_BACKGROUNDS.has(id) ? (id as BackgroundId) : "github";
}
export type ThemeMode = "light" | "dark" | "system";
export type GroupColor = "indigo" | "emerald" | "amber" | "rose" | "sky" | "violet";
export type SettingsTab = "model" | "agy" | "appearance" | "prompts" | "batch" | "backup" | "advanced";
export type ExportFormat = "docx" | "pdf" | "txt" | "md";
export type MainView = "chat" | "batch-home" | "batch-new" | "job" | "library";

/** Optional preset applied when the batch wizard opens from a quick-start card. */
export interface BatchWizardPreset {
  autoCorrect?: boolean;
}

export interface BatchWizardPrefill {
  kind: JobKind;
  source: JobSource;
  scan: ScanResult;
  title?: string;
}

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
  background: BackgroundId;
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
  batchConcurrency: number;
  batchDelaySec: number;
  batchJitter: boolean;
  batchRetries: number;
  translateChunkWords: number;
  batchSkipDone: boolean;
  groups: ChatGroup[];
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
  background: "github",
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
  batchConcurrency: BATCH_DEFAULTS.concurrency,
  batchDelaySec: BATCH_DEFAULTS.delaySec,
  batchJitter: BATCH_DEFAULTS.jitter,
  batchRetries: BATCH_DEFAULTS.retries,
  translateChunkWords: BATCH_DEFAULTS.chunkWords,
  batchSkipDone: BATCH_DEFAULTS.skipDone,
  groups: [],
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

export const INPUT_ID = "agyshell-input";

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

interface AppState {
  settings: Settings;
  tasks: TaskPreset[];
  taskId: string;
  sessions: ChatSession[];
  activeSessionId: string | null;

  text: string;
  file: FileAttachment | null;
  languages: Record<string, string>;

  sidebarOpen: boolean;
  settingsOpen: boolean;
  settingsTab: SettingsTab;
  editingTaskId: string | null;
  dragging: boolean;
  running: RunningInfo | null;

  mainView: MainView;
  batchWizardKind: JobKind | null;
  batchWizardPrefill: BatchWizardPrefill | null;
  batchWizardPreset: BatchWizardPreset | null;
  libraryCollectionId: string | null;
  libraryItemId: string | null;
  pendingBatchDoc: FileAttachment | null;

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
  setLanguage: (taskId: string, lang: string) => void;
  clearInput: () => void;
  sendToComposer: (text: string, taskId?: string) => void;

  setSidebarOpen: (open: boolean) => void;
  toggleSidebar: () => void;
  openSettings: (tab?: SettingsTab, taskId?: string | null) => void;
  openBatchWizard: (kind?: JobKind, prefill?: BatchWizardPrefill, preset?: BatchWizardPreset) => void;
  clearBatchWizardPrefill: () => void;
  openBatchHome: () => void;
  openJob: (jobId: string) => void;
  openLibrary: (collectionId?: string, itemId?: string) => void;
  selectLibraryCollection: (collectionId: string | null) => void;
  selectLibraryItem: (itemId: string | null) => void;
  setPendingBatchDoc: (doc: FileAttachment | null) => void;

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
  setRunning: (running: RunningInfo | null) => void;
}

const MAX_SESSIONS = 150;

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
      languages: {},

      sidebarOpen: true,
      settingsOpen: false,
      settingsTab: "model",
      editingTaskId: null,
      dragging: false,
      running: null,

      mainView: "chat",
      batchWizardKind: null,
      batchWizardPrefill: null,
      batchWizardPreset: null,
      libraryCollectionId: null,
      libraryItemId: null,
      pendingBatchDoc: null,

      set: (patch) => set(patch),
      updateSettings: (patch) =>
        set((s) => {
          const next: Settings = { ...s.settings, ...patch };
          if (patch.batchConcurrency !== undefined) {
            next.batchConcurrency = clampSetting("concurrency", patch.batchConcurrency);
          }
          if (patch.batchDelaySec !== undefined) {
            next.batchDelaySec = clampSetting("delaySec", patch.batchDelaySec);
          }
          if (patch.batchRetries !== undefined) {
            next.batchRetries = clampSetting("retries", patch.batchRetries);
          }
          if (patch.translateChunkWords !== undefined) {
            next.translateChunkWords = clampSetting("chunkWords", patch.translateChunkWords);
          }
          return { settings: next };
        }),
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
      clearInput: () => set({ text: "", file: null, pendingBatchDoc: null }),
      sendToComposer: (text, taskId) => {
        set((s) => ({
          text,
          mainView: "chat",
          ...(taskId && s.tasks.some((t) => t.id === taskId) ? { taskId } : {}),
        }));
        focusInput();
      },

      setSidebarOpen: (open) => set({ sidebarOpen: open }),
      toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
      openSettings: (tab = "model", taskId = null) =>
        set({ settingsOpen: true, settingsTab: tab, editingTaskId: taskId }),

      openBatchWizard: (kind, prefill, preset) =>
        set({
          mainView: "batch-new",
          batchWizardKind: prefill?.kind ?? kind ?? null,
          batchWizardPrefill: prefill ?? null,
          batchWizardPreset: preset ?? null,
        }),

      clearBatchWizardPrefill: () => set({ batchWizardPrefill: null }),

      openBatchHome: () => set({ mainView: "batch-home" }),

      openJob: (jobId) => {
        useJobs.getState().setActiveJob(jobId);
        set({ mainView: "job" });
      },

      openLibrary: (collectionId, itemId) =>
        set((s) => ({
          mainView: "library",
          libraryCollectionId: collectionId !== undefined ? collectionId : s.libraryCollectionId,
          libraryItemId:
            itemId !== undefined
              ? itemId
              : collectionId !== undefined
                ? null
                : s.libraryItemId,
        })),

      selectLibraryCollection: (collectionId) =>
        set({
          libraryCollectionId: collectionId,
          libraryItemId: null,
        }),

      selectLibraryItem: (itemId) => set({ libraryItemId: itemId }),

      setPendingBatchDoc: (doc) => set({ pendingBatchDoc: doc }),

      newChat: () => {
        set({ activeSessionId: null, mainView: "chat" });
        focusInput();
      },

      selectSession: (id) =>
        set((s) => {
          const sess = s.sessions.find((x) => x.id === id);
          if (!sess) return {};
          const taskExists = s.tasks.some((t) => t.id === sess.taskId);
          return {
            activeSessionId: id,
            mainView: "chat",
            taskId: taskExists ? sess.taskId : s.taskId,
          };
        }),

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
          const runningSid = s.running?.sessionId;
          const kept = runningSid ? s.sessions.filter((x) => x.id === runningSid) : [];
          return {
            sessions: kept,
            activeSessionId: runningSid && s.activeSessionId === runningSid ? runningSid : null,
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
            : [session, ...s.sessions].slice(0, MAX_SESSIONS);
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

      setRunning: (running) => set({ running }),
    }),
    {
      name: "agyshell-v2",
      version: 7,
      migrate: (persisted, version) => {
        if (!persisted || typeof persisted !== "object") return persisted as AppState;
        let next: Partial<AppState> = { ...(persisted as Partial<AppState>) };
        if (next.settings) {
          const bg = next.settings.background as string | undefined;
          const coerced = coerceBackgroundId(bg);
          if (version < 6 || coerced !== bg) {
            const { backgroundMotion: _dropped, ...rest } = next.settings as Settings & {
              backgroundMotion?: boolean;
            };
            void _dropped;
            next = {
              ...next,
              settings: {
                ...rest,
                background: coerced,
              },
            };
          }
          if (version < 7 && next.settings) {
            const s = next.settings as Partial<Settings>;
            next = {
              ...next,
              settings: {
                ...DEFAULT_SETTINGS,
                ...next.settings,
                batchConcurrency: clampSetting("concurrency", s.batchConcurrency ?? BATCH_DEFAULTS.concurrency),
                batchDelaySec: clampSetting("delaySec", s.batchDelaySec ?? BATCH_DEFAULTS.delaySec),
                batchJitter: typeof s.batchJitter === "boolean" ? s.batchJitter : BATCH_DEFAULTS.jitter,
                batchRetries: clampSetting("retries", s.batchRetries ?? BATCH_DEFAULTS.retries),
                translateChunkWords: clampSetting("chunkWords", s.translateChunkWords ?? BATCH_DEFAULTS.chunkWords),
                batchSkipDone: typeof s.batchSkipDone === "boolean" ? s.batchSkipDone : BATCH_DEFAULTS.skipDone,
              },
            };
          }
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
      partialize: (s) => ({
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
            ...(p.settings ?? {}),
            ...(isLegacyPreamble(storedPreamble) ? { preamble: DEFAULT_PREAMBLE } : {}),
            background: coerceBackgroundId(p.settings?.background),
            batchConcurrency: clampSetting(
              "concurrency",
              p.settings?.batchConcurrency ?? BATCH_DEFAULTS.concurrency,
            ),
            batchDelaySec: clampSetting("delaySec", p.settings?.batchDelaySec ?? BATCH_DEFAULTS.delaySec),
            batchJitter: typeof p.settings?.batchJitter === "boolean" ? p.settings.batchJitter : BATCH_DEFAULTS.jitter,
            batchRetries: clampSetting("retries", p.settings?.batchRetries ?? BATCH_DEFAULTS.retries),
            translateChunkWords: clampSetting(
              "chunkWords",
              p.settings?.translateChunkWords ?? BATCH_DEFAULTS.chunkWords,
            ),
            batchSkipDone:
              typeof p.settings?.batchSkipDone === "boolean" ? p.settings.batchSkipDone : BATCH_DEFAULTS.skipDone,
          },
          tasks: mergedTasks,
          taskId: p.taskId && mergedTasks.some((t) => t.id === p.taskId) ? p.taskId : current.taskId,
          sessions: (p.sessions ?? []).map((sess) => ({
            ...sess,
            messages: sess.messages.map((m) =>
              m.status === "running"
                ? { ...m, status: "canceled" as const, error: i18n.t("chat.closedBeforeFinish") }
                : m,
            ),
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
