import { create } from "zustand";
import i18n from "@/i18n";
import { appdataReadJson, appdataRemove, appdataWriteJson, type ScannedFile } from "@/lib/batch-api";
import { nameOf } from "@/lib/io";
import { newSafeId } from "@/lib/library/types";
import { useApp } from "@/lib/store";
import { LANGUAGES } from "@/lib/tasks";
import { clampSetting } from "./limits";
import {
  createInitialItemSteps,
  defaultJobRuntime,
  type Job,
  type JobCountSummary,
  type JobFile,
  type JobIndex,
  type JobIndexEntry,
  type JobItem,
  type JobKind,
  type JobLogEntry,
  type JobLogLevel,
  type JobOptions,
  type JobRuntime,
  type JobSource,
  type JobStats,
} from "./types";

const JOBS_INDEX_REL = "jobs/index.json";
const jobFileRel = (id: string) => `jobs/${id}.json`;
const jobDirRel = (id: string) => `jobs/${id}`;

const MAX_LOG_ENTRIES = 300;
const LIVE_PREVIEW_MAX_CHARS = 600;
const PERSIST_DEBOUNCE_MS = 250;

// ---------------------------------------------------------------------------
// Debounced, serialized writers for `jobs/index.json` and each `jobs/<id>.json`
// ---------------------------------------------------------------------------

interface WriterSlot {
  dirty: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  inflight: Promise<void> | null;
}

const jobWriters = new Map<string, WriterSlot>();
const indexWriter: WriterSlot = { dirty: false, timer: null, inflight: null };
let loadPromise: Promise<void> | null = null;

function getJobWriter(jobId: string): WriterSlot {
  let slot = jobWriters.get(jobId);
  if (!slot) {
    slot = { dirty: false, timer: null, inflight: null };
    jobWriters.set(jobId, slot);
  }
  return slot;
}

function runIndexWriteLoop(): Promise<void> {
  if (indexWriter.inflight) return indexWriter.inflight;
  indexWriter.inflight = (async () => {
    try {
      while (indexWriter.dirty) {
        indexWriter.dirty = false;
        const jobs = useJobs.getState().jobs;
        const entries: JobIndexEntry[] = jobs.map((j) => ({
          id: j.id,
          title: j.title,
          status: j.status,
          kind: j.kind,
          updatedAt: j.updatedAt,
        }));
        const payload: JobIndex = { version: 1, jobs: entries };
        try {
          await appdataWriteJson(JOBS_INDEX_REL, payload);
        } catch (err) {
          console.warn("Failed to write jobs index:", err);
        }
      }
    } finally {
      indexWriter.inflight = null;
      if (indexWriter.dirty && !indexWriter.timer) {
        scheduleIndexPersist();
      }
    }
  })();
  return indexWriter.inflight;
}

function scheduleIndexPersist(): void {
  indexWriter.dirty = true;
  if (indexWriter.timer !== null) clearTimeout(indexWriter.timer);
  indexWriter.timer = setTimeout(() => {
    indexWriter.timer = null;
    void runIndexWriteLoop();
  }, PERSIST_DEBOUNCE_MS);
}

function runJobWriteLoop(jobId: string): Promise<void> {
  const slot = getJobWriter(jobId);
  if (slot.inflight) return slot.inflight;
  slot.inflight = (async () => {
    try {
      while (slot.dirty) {
        slot.dirty = false;
        const job = useJobs.getState().jobs.find((j) => j.id === jobId);
        if (!job) break;
        try {
          await appdataWriteJson(jobFileRel(jobId), job);
        } catch (err) {
          console.warn(`Failed to write job ${jobId}:`, err);
        }
      }
    } finally {
      slot.inflight = null;
      if (!useJobs.getState().jobs.some((j) => j.id === jobId)) {
        jobWriters.delete(jobId);
      } else if (slot.dirty && !slot.timer) {
        scheduleJobPersist(jobId, false);
      }
    }
  })();
  return slot.inflight;
}

function scheduleJobPersist(jobId: string, touchIndex = true): void {
  const slot = getJobWriter(jobId);
  slot.dirty = true;
  if (slot.timer !== null) clearTimeout(slot.timer);
  slot.timer = setTimeout(() => {
    slot.timer = null;
    void runJobWriteLoop(jobId);
  }, PERSIST_DEBOUNCE_MS);
  if (touchIndex) scheduleIndexPersist();
}

async function flushIndex(): Promise<void> {
  if (indexWriter.timer !== null) {
    clearTimeout(indexWriter.timer);
    indexWriter.timer = null;
  }
  while (indexWriter.dirty || indexWriter.inflight) {
    if (indexWriter.inflight) await indexWriter.inflight;
    if (indexWriter.dirty) await runIndexWriteLoop();
  }
}

async function flushJobWriter(jobId: string): Promise<void> {
  const slot = jobWriters.get(jobId);
  if (slot) {
    if (slot.timer !== null) {
      clearTimeout(slot.timer);
      slot.timer = null;
    }
    while (slot.dirty || slot.inflight) {
      if (slot.inflight) await slot.inflight;
      if (slot.dirty) await runJobWriteLoop(jobId);
    }
  }
  await flushIndex();
}

async function flushAllWriters(): Promise<void> {
  const ids = Array.from(jobWriters.keys());
  await Promise.all(ids.map((id) => flushJobWriter(id)));
  await flushIndex();
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function buildDefaultTitle(kind: JobKind, source: JobSource, files: ScannedFile[]): string {
  const rootName = source.root ? nameOf(source.root.replace(/[\\/]+$/, "")) : "";
  if (rootName) {
    return i18n.t(kind === "transcribe" ? "jobs.defaultTitle.transcribeFolder" : "jobs.defaultTitle.translateFolder", {
      name: rootName,
    });
  }
  if (files.length === 1) {
    return i18n.t(kind === "transcribe" ? "jobs.defaultTitle.transcribeFile" : "jobs.defaultTitle.translateFile", {
      name: files[0].name,
    });
  }
  return i18n.t(kind === "transcribe" ? "jobs.defaultTitle.transcribeGeneric" : "jobs.defaultTitle.translateGeneric", {
    count: files.length,
  });
}

function appendLogEntries(existing: JobLogEntry[], entry: JobLogEntry): JobLogEntry[] {
  const next = [...existing, entry];
  return next.length > MAX_LOG_ENTRIES ? next.slice(next.length - MAX_LOG_ENTRIES) : next;
}

/** Sort pending items to match the current order of `files` while preserving chunk `index` within each file. */
export function sortItemsByFileOrder(files: JobFile[], items: JobItem[]): JobItem[] {
  const fileRank = new Map<string, number>();
  files.forEach((f, idx) => fileRank.set(f.id, idx));
  return [...items].sort((a, b) => {
    const ra = fileRank.get(a.fileId) ?? Number.MAX_SAFE_INTEGER;
    const rb = fileRank.get(b.fileId) ?? Number.MAX_SAFE_INTEGER;
    if (ra !== rb) return ra - rb;
    return a.index - b.index;
  });
}

// ---------------------------------------------------------------------------
// Computed statistics selector
// ---------------------------------------------------------------------------

function emptyCounts(): JobCountSummary {
  return { total: 0, done: 0, running: 0, error: 0, skipped: 0, canceled: 0, pending: 0 };
}

/**
 * Compute live progress, counts, totals, active elapsed time, and ETA for a job.
 * Weighting uses duration for audio transcription and word counts (or pages) for translation,
 * gracefully falling back to item/file counts when metadata is missing.
 */
export function jobStats(job: Job, now = Date.now()): JobStats {
  const files = emptyCounts();
  const items = emptyCounts();

  files.total = job.files.length;
  for (const f of job.files) {
    switch (f.status) {
      case "done":
        files.done++;
        break;
      case "running":
        files.running++;
        break;
      case "error":
        files.error++;
        break;
      case "skipped":
        files.skipped++;
        break;
      case "canceled":
        files.canceled++;
        break;
      case "pending":
      case "preparing":
        files.pending++;
        break;
    }
  }

  items.total = job.items.length;
  let runningElapsedMs = 0;
  for (const it of job.items) {
    switch (it.status) {
      case "done":
        items.done++;
        break;
      case "running":
        items.running++;
        if (it.startedAt && now > it.startedAt) {
          runningElapsedMs += now - it.startedAt;
        }
        break;
      case "error":
        items.error++;
        break;
      case "skipped":
        items.skipped++;
        break;
      case "canceled":
        items.canceled++;
        break;
      case "pending":
        items.pending++;
        break;
    }
  }

  // Group items by fileId for accurate per-file progress.
  const itemsByFile = new Map<string, JobItem[]>();
  for (const it of job.items) {
    const arr = itemsByFile.get(it.fileId);
    if (arr) arr.push(it);
    else itemsByFile.set(it.fileId, [it]);
  }

  let totalDurationSecs = 0;
  let doneDurationSecs = 0;
  let totalWords = 0;
  let doneWords = 0;
  let totalPages = 0;
  let donePages = 0;

  let activeFileCount = 0;
  let finishedFileCount = 0;

  for (const f of job.files) {
    if (f.status === "skipped") continue;
    activeFileCount++;

    const fItems = itemsByFile.get(f.id) ?? [];
    const activeItems = fItems.filter((it) => it.status !== "skipped");
    const doneItems = activeItems.filter((it) => it.status === "done");
    const fileRatio =
      f.status === "done"
        ? 1
        : activeItems.length > 0
          ? doneItems.length / activeItems.length
          : 0;

    if (f.status === "done" || f.status === "error" || f.status === "canceled") {
      finishedFileCount++;
    }

    if (f.durationSecs && f.durationSecs > 0) {
      totalDurationSecs += f.durationSecs;
      doneDurationSecs += f.durationSecs * fileRatio;
    }

    if (activeItems.length > 0 && activeItems.some((it) => (it.words ?? 0) > 0)) {
      for (const it of activeItems) {
        const w = it.words ?? 0;
        totalWords += w;
        if (it.status === "done") doneWords += w;
      }
    } else if (f.words && f.words > 0) {
      totalWords += f.words;
      doneWords += Math.round(f.words * fileRatio);
    }

    if (f.pages && f.pages > 0) {
      totalPages += f.pages;
      if (activeItems.length > 0 && activeItems.some((it) => !!it.range)) {
        for (const it of activeItems) {
          if (it.status === "done" && it.range) {
            donePages += Math.max(0, it.range[1] - it.range[0] + 1);
          }
        }
      } else {
        donePages += f.pages * fileRatio;
      }
    }
  }

  let percent = 0;
  if (job.status === "done" && activeFileCount > 0) {
    percent = 100;
  } else if (job.kind === "transcribe" && totalDurationSecs > 0) {
    percent = (doneDurationSecs / totalDurationSecs) * 100;
  } else if (job.kind === "translate" && totalWords > 0) {
    percent = (doneWords / totalWords) * 100;
  } else if (job.kind === "translate" && totalPages > 0) {
    percent = (donePages / totalPages) * 100;
  } else {
    const activeItemTotal = items.total - items.skipped;
    if (activeItemTotal > 0) {
      percent = ((items.done + items.error) / activeItemTotal) * 100;
    } else if (activeFileCount > 0) {
      percent = (finishedFileCount / activeFileCount) * 100;
    }
  }
  percent = Math.max(0, Math.min(100, Math.round(percent * 10) / 10));

  const elapsedMs = Math.max(0, (job.totals?.activeMs ?? 0) + runningElapsedMs);
  const completedCount = items.done;
  const avgSecondsPerItem =
    completedCount > 0 && (job.totals?.activeMs ?? 0) > 0
      ? job.totals.activeMs / 1000 / completedCount
      : null;

  const remainingItems = items.total > 0 ? items.pending + items.running : files.pending + files.running;
  let etaMs: number | null = null;
  if (remainingItems === 0) {
    etaMs = 0;
  } else if (avgSecondsPerItem !== null) {
    const workMsPerItem = avgSecondsPerItem * 1000;
    const extraRestForAutoCorrect = job.kind === "transcribe" && job.options.autoCorrect ? 1 : 0;
    const restMsPerItem = job.options.delaySec * 1000 * (1 + extraRestForAutoCorrect);
    const concurrency = Math.max(1, job.options.concurrency || 1);
    const effectivePerItemMs =
      concurrency === 1
        ? workMsPerItem + restMsPerItem
        : Math.max(workMsPerItem / concurrency, restMsPerItem);
    const rawEta = remainingItems * effectivePerItemMs - runningElapsedMs;
    etaMs = Math.max(0, Math.round(rawEta));
  }

  return {
    files,
    items,
    percent,
    totalDurationSecs: Math.round(totalDurationSecs),
    doneDurationSecs: Math.round(doneDurationSecs),
    totalWords: Math.round(totalWords),
    doneWords: Math.round(doneWords),
    elapsedMs,
    etaMs,
    avgSecondsPerItem,
  };
}

// ---------------------------------------------------------------------------
// Zustand store
// ---------------------------------------------------------------------------

interface JobsState {
  loaded: boolean;
  loading: boolean;
  jobs: Job[];
  runtime: Record<string, JobRuntime>;
  activeJobId: string | null;

  /** Load persisted jobs from app-data and recover any jobs interrupted while running. */
  load: () => Promise<void>;
  /** Create a new draft job from scanned files and persist it immediately. */
  createDraft: (
    kind: JobKind,
    source: JobSource,
    options: Partial<JobOptions>,
    scanned: ScannedFile[],
    title?: string,
  ) => Job;
  setActiveJob: (id: string | null) => void;
  patchJob: (jobId: string, fn: (job: Job) => Partial<Job>) => void;
  patchFile: (jobId: string, fileId: string, fn: (file: JobFile) => Partial<JobFile>) => void;
  patchItem: (jobId: string, itemId: string, fn: (item: JobItem) => Partial<JobItem>) => void;
  appendLog: (jobId: string, level: JobLogLevel, key: string, params?: Record<string, string | number>) => void;
  /** Update ephemeral runtime state (phase, nextStartAt, previews) without writing to disk. */
  setRuntime: (jobId: string, updater: Partial<JobRuntime> | ((prev: JobRuntime) => JobRuntime)) => void;
  /** Store the last ~600 streamed chars for an active item. */
  setLivePreview: (jobId: string, itemId: string, text: string) => void;
  clearLivePreview: (jobId: string, itemId?: string) => void;
  /** Remove a job and its temporary chunk directory (never touches the library). */
  removeJob: (id: string) => Promise<void>;
  /** Reorder pending files (ignored if either index is not a pending file). */
  reorderFiles: (jobId: string, fromIndex: number, toIndex: number) => void;
  /** Mark a pending/errored file and its pending/errored items as skipped by the user. */
  skipFile: (jobId: string, fileId: string) => void;
  /** Flush a single job JSON and the jobs index to disk. */
  flushJob: (jobId: string) => Promise<void>;
  /** Flush all dirty job files and the index. */
  flushAll: () => Promise<void>;
}

export const useJobs = create<JobsState>((set, get) => ({
  loaded: false,
  loading: false,
  jobs: [],
  runtime: {},
  activeJobId: null,

  load: async () => {
    if (get().loaded) return;
    if (loadPromise) return loadPromise;

    set({ loading: true });
    loadPromise = (async () => {
      try {
        const index = await appdataReadJson<JobIndex>(JOBS_INDEX_REL);
        const entries = Array.isArray(index?.jobs) ? index.jobs : [];
        const loadedJobs: Job[] = [];
        const recoveredIds: string[] = [];
        const now = Date.now();

        for (const entry of entries) {
          if (!entry?.id) continue;
          const raw = await appdataReadJson<Job>(jobFileRel(entry.id));
          if (!raw || typeof raw.id !== "string") continue;

          if (raw.status === "running") {
            const recovered: Job = {
              ...raw,
              status: "paused",
              updatedAt: now,
              files: (raw.files ?? []).map((f) =>
                f.status === "running" || f.status === "preparing" ? { ...f, status: "pending" as const } : f,
              ),
              items: (raw.items ?? []).map((it) =>
                it.status === "running"
                  ? {
                      ...it,
                      status: "pending" as const,
                      startedAt: undefined,
                      steps: createInitialItemSteps(),
                    }
                  : it,
              ),
              log: appendLogEntries(raw.log ?? [], {
                at: now,
                level: "warn",
                key: "jobs.log.interrupted",
              }),
            };
            loadedJobs.push(recovered);
            recoveredIds.push(recovered.id);
          } else {
            loadedJobs.push({
              ...raw,
              files: Array.isArray(raw.files) ? raw.files : [],
              items: Array.isArray(raw.items) ? raw.items : [],
              log: Array.isArray(raw.log) ? raw.log : [],
              totals: raw.totals ?? { usageTokens: 0, activeMs: 0 },
            });
          }
        }

        const runtime: Record<string, JobRuntime> = {};
        for (const j of loadedJobs) {
          runtime[j.id] = defaultJobRuntime();
        }

        set((s) => ({
          jobs: loadedJobs,
          runtime: { ...runtime, ...s.runtime },
          activeJobId: s.activeJobId ?? loadedJobs[0]?.id ?? null,
          loaded: true,
        }));

        for (const id of recoveredIds) {
          scheduleJobPersist(id, true);
        }
      } catch (err) {
        console.warn("Failed to load batch jobs:", err);
        set({ loaded: true });
      } finally {
        set({ loading: false });
        loadPromise = null;
      }
    })();

    return loadPromise;
  },

  createDraft: (kind, source, options, scanned, title) => {
    const appState = useApp.getState();
    const s = appState.settings;
    const translateTask = appState.tasks.find((t) => t.id === "translate");
    const transcribeTask = appState.tasks.find((t) => t.id === "transcribe");

    const defaultLang =
      kind === "translate"
        ? options.language ||
          appState.languages["translate"] ||
          translateTask?.defaultLanguage ||
          LANGUAGES[0]
        : undefined;

    const resolvedOptions: JobOptions = {
      taskId: kind,
      language: defaultLang,
      transcribeStyle:
        kind === "transcribe" ? (options.transcribeStyle ?? transcribeTask?.transcribeStyle ?? "tidy") : undefined,
      autoCorrect: kind === "transcribe" ? Boolean(options.autoCorrect ?? transcribeTask?.autoCorrect ?? false) : false,
      model: options.model?.trim() || undefined,
      effort: options.effort?.trim() || undefined,
      autoCorrectModel: kind === "transcribe" ? options.autoCorrectModel?.trim() || undefined : undefined,
      autoCorrectEffort: kind === "transcribe" ? options.autoCorrectEffort?.trim() || undefined : undefined,
      note: options.note?.trim() || undefined,
      concurrency: clampSetting("concurrency", options.concurrency ?? s.batchConcurrency),
      delaySec: clampSetting("delaySec", options.delaySec ?? s.batchDelaySec),
      jitter: options.jitter ?? s.batchJitter,
      retries: clampSetting("retries", options.retries ?? s.batchRetries),
      chunkWords: clampSetting("chunkWords", options.chunkWords ?? s.translateChunkWords),
      skipDone: options.skipDone ?? s.batchSkipDone,
      outputs: "per-file",
    };

    const seenPaths = new Set<string>();
    const files: JobFile[] = [];
    for (const f of scanned) {
      if (!f?.path || seenPaths.has(f.path)) continue;
      seenPaths.add(f.path);
      files.push({
        id: newSafeId(),
        path: f.path,
        name: f.name || nameOf(f.path),
        relDir: f.relDir ?? "",
        kind: f.kind,
        size: f.size ?? 0,
        mtime: f.modified ?? undefined,
        durationSecs: f.durationSecs ?? undefined,
        pages: f.pages ?? undefined,
        words: f.words ?? undefined,
        status: "pending",
        chunkCount: 0,
        chunksDone: 0,
      });
    }

    const now = Date.now();
    const id = newSafeId();
    const job: Job = {
      id,
      kind,
      title: title?.trim() || buildDefaultTitle(kind, source, scanned),
      status: "draft",
      createdAt: now,
      updatedAt: now,
      source,
      options: resolvedOptions,
      files,
      items: [],
      log: [
        {
          at: now,
          level: "info",
          key: "jobs.log.created",
          params: { count: files.length },
        },
      ],
      totals: { usageTokens: 0, activeMs: 0 },
    };

    set((state) => ({
      jobs: [job, ...state.jobs],
      runtime: { ...state.runtime, [id]: defaultJobRuntime() },
      activeJobId: id,
    }));
    scheduleJobPersist(id, true);
    return job;
  },

  setActiveJob: (id) => set({ activeJobId: id }),

  patchJob: (jobId, fn) => {
    const now = Date.now();
    let changed = false;
    let indexFieldsChanged = false;
    set((state) => ({
      jobs: state.jobs.map((j) => {
        if (j.id !== jobId) return j;
        changed = true;
        const patch = fn(j);
        if (patch.title !== undefined || patch.status !== undefined) {
          indexFieldsChanged = true;
        }
        return { ...j, ...patch, id: j.id, updatedAt: now };
      }),
    }));
    if (changed) scheduleJobPersist(jobId, indexFieldsChanged);
  },

  patchFile: (jobId, fileId, fn) => {
    const now = Date.now();
    let changed = false;
    set((state) => ({
      jobs: state.jobs.map((j) => {
        if (j.id !== jobId) return j;
        changed = true;
        return {
          ...j,
          updatedAt: now,
          files: j.files.map((f) => (f.id === fileId ? { ...f, ...fn(f), id: f.id } : f)),
        };
      }),
    }));
    if (changed) scheduleJobPersist(jobId, false);
  },

  patchItem: (jobId, itemId, fn) => {
    const now = Date.now();
    let changed = false;
    set((state) => ({
      jobs: state.jobs.map((j) => {
        if (j.id !== jobId) return j;
        changed = true;
        return {
          ...j,
          updatedAt: now,
          items: j.items.map((it) => (it.id === itemId ? { ...it, ...fn(it), id: it.id } : it)),
        };
      }),
    }));
    if (changed) scheduleJobPersist(jobId, false);
  },

  appendLog: (jobId, level, key, params) => {
    const entry: JobLogEntry = { at: Date.now(), level, key, ...(params ? { params } : {}) };
    get().patchJob(jobId, (j) => ({
      log: appendLogEntries(j.log, entry),
    }));
  },

  setRuntime: (jobId, updater) => {
    set((state) => {
      const prev = state.runtime[jobId] ?? defaultJobRuntime();
      const next = typeof updater === "function" ? updater(prev) : { ...prev, ...updater };
      return {
        runtime: { ...state.runtime, [jobId]: next },
      };
    });
  },

  setLivePreview: (jobId, itemId, text) => {
    const tail = text.length > LIVE_PREVIEW_MAX_CHARS ? text.slice(text.length - LIVE_PREVIEW_MAX_CHARS) : text;
    set((state) => {
      const prev = state.runtime[jobId] ?? defaultJobRuntime();
      return {
        runtime: {
          ...state.runtime,
          [jobId]: {
            ...prev,
            livePreview: { ...prev.livePreview, [itemId]: tail },
          },
        },
      };
    });
  },

  clearLivePreview: (jobId, itemId) => {
    set((state) => {
      const prev = state.runtime[jobId];
      if (!prev) return {};
      if (!itemId) {
        return {
          runtime: { ...state.runtime, [jobId]: { ...prev, livePreview: {} } },
        };
      }
      if (!(itemId in prev.livePreview)) return {};
      const nextPreview = { ...prev.livePreview };
      delete nextPreview[itemId];
      return {
        runtime: { ...state.runtime, [jobId]: { ...prev, livePreview: nextPreview } },
      };
    });
  },

  removeJob: async (id) => {
    // Cancel any pending debounced write for this job before removing files.
    const slot = jobWriters.get(id);
    if (slot) {
      slot.dirty = false;
      if (slot.timer !== null) {
        clearTimeout(slot.timer);
        slot.timer = null;
      }
      if (slot.inflight) {
        await slot.inflight.catch(() => undefined);
      }
      jobWriters.delete(id);
    }

    set((state) => {
      const remaining = state.jobs.filter((j) => j.id !== id);
      const nextRuntime = { ...state.runtime };
      delete nextRuntime[id];
      return {
        jobs: remaining,
        runtime: nextRuntime,
        activeJobId: state.activeJobId === id ? (remaining[0]?.id ?? null) : state.activeJobId,
      };
    });

    scheduleIndexPersist();
    await flushIndex();

    try {
      await appdataRemove(jobFileRel(id));
    } catch (err) {
      console.warn(`Failed to remove job JSON ${id}:`, err);
    }
    try {
      await appdataRemove(jobDirRel(id));
    } catch (err) {
      console.warn(`Failed to remove job chunk folder ${id}:`, err);
    }
  },

  reorderFiles: (jobId, fromIndex, toIndex) => {
    const job = get().jobs.find((j) => j.id === jobId);
    if (!job) return;
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= job.files.length ||
      toIndex >= job.files.length
    ) {
      return;
    }
    // Only pending files can be reordered.
    if (job.files[fromIndex].status !== "pending" || job.files[toIndex].status !== "pending") {
      return;
    }

    const nextFiles = [...job.files];
    const [moved] = nextFiles.splice(fromIndex, 1);
    nextFiles.splice(toIndex, 0, moved);

    const nextItems = sortItemsByFileOrder(nextFiles, job.items);
    get().patchJob(jobId, () => ({ files: nextFiles, items: nextItems }));
  },

  skipFile: (jobId, fileId) => {
    const job = get().jobs.find((j) => j.id === jobId);
    if (!job) return;
    const target = job.files.find((f) => f.id === fileId);
    if (!target || (target.status !== "pending" && target.status !== "error")) return;

    get().patchJob(jobId, (j) => ({
      files: j.files.map((f) =>
        f.id === fileId ? { ...f, status: "skipped" as const, skippedReason: "user" as const } : f,
      ),
      items: j.items.map((it) =>
        it.fileId === fileId && (it.status === "pending" || it.status === "error")
          ? { ...it, status: "skipped" as const }
          : it,
      ),
    }));
    get().appendLog(jobId, "info", "jobs.log.skippedUser", { name: target.name });
  },

  flushJob: flushJobWriter,
  flushAll: flushAllWriters,
}));
