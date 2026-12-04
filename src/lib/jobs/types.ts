import type { FileKind } from "@/lib/batch-api";
import type { Usage } from "@/lib/store";
import type { TranscribeStyle } from "@/lib/tasks";

export type JobKind = "transcribe" | "translate";

export type JobStatus = "draft" | "running" | "paused" | "done" | "canceled";

export type ChoreKey = "save" | "stats" | "persist" | "prepare-next" | "order";
export type ChoreState = "pending" | "active" | "done";

export interface Chore {
  key: ChoreKey;
  state: ChoreState;
}

export type JobPhase =
  | { kind: "idle" }
  | { kind: "preparing"; fileId?: string }
  | { kind: "working" }
  | { kind: "resting"; until: number; chores: Chore[] }
  | { kind: "waiting-quota"; until?: number }
  | { kind: "finishing" };

export type JobFileStatus = "pending" | "preparing" | "running" | "done" | "error" | "skipped" | "canceled";
export type JobFileSkippedReason = "duplicate" | "empty" | "user";

export interface JobFile {
  id: string;
  path: string;
  name: string;
  relDir: string;
  kind: FileKind;
  size: number;
  mtime?: number;
  durationSecs?: number;
  pages?: number;
  words?: number;
  status: JobFileStatus;
  chunkCount: number;
  chunksDone: number;
  libraryItemId?: string;
  error?: string;
  skippedReason?: JobFileSkippedReason;
}

export type ItemStepKey = "prepare" | "send" | "think" | "write" | "save";
export type ItemStepState = "pending" | "active" | "done" | "error";

export interface ItemStep {
  key: ItemStepKey;
  state: ItemStepState;
  at?: number;
}

export type JobItemStatus = "pending" | "running" | "done" | "error" | "canceled" | "skipped";
export type JobItemErrorKind = "quota" | "network" | "agy" | "empty" | "canceled";

/** One unit of work corresponding to a single `agy` request (or transcribe + autoCorrect pair). */
export interface JobItem {
  id: string;
  fileId: string;
  /** 0-based chunk index within the parent file. */
  index: number;
  /** Total number of chunks for the parent file. */
  count: number;
  /** 1-based inclusive PDF page range `[start, end]`. */
  range?: [number, number];
  /** Path to the PDF (or lazily split sub-PDF) passed to `agy`. */
  chunkPath?: string;
  /** App-data relative path to the prepared chunk text (`jobs/<jobId>/<fileId>-<nnn>.txt`). */
  chunkRel?: string;
  words?: number;
  status: JobItemStatus;
  attempts: number;
  startedAt?: number;
  finishedAt?: number;
  error?: string;
  errorKind?: JobItemErrorKind;
  /** App-data relative path to the chunk output (`jobs/<jobId>/out-<itemId>.md`). */
  outputRel?: string;
  outputWords?: number;
  usage?: Usage;
  steps: ItemStep[];
}

export interface JobOptions {
  taskId: "transcribe" | "translate";
  language?: string;
  transcribeStyle?: TranscribeStyle;
  /** After transcription, run bookish correction as a second request in the same item flow. */
  autoCorrect?: boolean;
  /** Optional CLI model slug override for this job (unset = use task/auto default). */
  model?: string;
  /** Optional CLI thinking effort override for this job (unset = use embedded/default effort). */
  effort?: string;
  /** Optional CLI model slug override for the bookish auto-correct second pass. */
  autoCorrectModel?: string;
  /** Optional CLI thinking effort override for the bookish auto-correct second pass. */
  autoCorrectEffort?: string;
  /** Optional user context (names, topic, terminology). */
  note?: string;
  concurrency: number;
  delaySec: number;
  jitter: boolean;
  retries: number;
  chunkWords: number;
  skipDone: boolean;
  outputs: "per-file";
}

export interface JobSource {
  root?: string;
  recursive?: boolean;
  paths?: string[];
}

export type JobLogLevel = "info" | "warn" | "error";

export interface JobLogEntry {
  at: number;
  level: JobLogLevel;
  /** i18n key so logs render in the active UI language. */
  key: string;
  params?: Record<string, string | number>;
}

export interface JobTotals {
  usageTokens: number;
  activeMs: number;
}

export interface Job {
  id: string;
  kind: JobKind;
  title: string;
  status: JobStatus;
  createdAt: number;
  updatedAt: number;
  startedAt?: number;
  finishedAt?: number;
  source: JobSource;
  options: JobOptions;
  files: JobFile[];
  items: JobItem[];
  collectionId?: string;
  /** Kept capped at the last 300 entries. */
  log: JobLogEntry[];
  totals: JobTotals;
}

/** Ephemeral runtime-only state per job (never persisted to disk). */
export interface JobRuntime {
  phase: JobPhase;
  /** Last ~600 streamed characters per active itemId. */
  livePreview: Record<string, string>;
  nextStartAt?: number;
}

export interface JobIndexEntry {
  id: string;
  title: string;
  status: JobStatus;
  kind: JobKind;
  updatedAt: number;
}

export interface JobIndex {
  version: 1;
  jobs: JobIndexEntry[];
}

export interface JobCountSummary {
  total: number;
  done: number;
  running: number;
  error: number;
  skipped: number;
  canceled: number;
  pending: number;
}

export interface JobStats {
  files: JobCountSummary;
  items: JobCountSummary;
  /** Weighted progress percentage (0..100). */
  percent: number;
  totalDurationSecs: number;
  doneDurationSecs: number;
  totalWords: number;
  doneWords: number;
  /** Active working time accumulated across items (milliseconds). */
  elapsedMs: number;
  /** Estimated remaining time including average rest delays (milliseconds), or null until known. */
  etaMs: number | null;
  /** Average active seconds per completed item, or null if none finished yet. */
  avgSecondsPerItem: number | null;
}

export const ITEM_STEP_KEYS: readonly ItemStepKey[] = ["prepare", "send", "think", "write", "save"] as const;
export const CHORE_KEYS: readonly ChoreKey[] = ["save", "stats", "persist", "prepare-next", "order"] as const;

export function createInitialItemSteps(): ItemStep[] {
  return ITEM_STEP_KEYS.map((key) => ({ key, state: "pending" }));
}

export function createInitialChores(): Chore[] {
  return CHORE_KEYS.map((key) => ({ key, state: "pending" }));
}

export function defaultJobRuntime(): JobRuntime {
  return { phase: { kind: "idle" }, livePreview: {} };
}
