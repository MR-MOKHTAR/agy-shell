import { toast } from "sonner";
import { useAgyStatus } from "@/hooks/use-agy-status";
import i18n from "@/i18n";
import { getCachedModels } from "@/lib/agy";
import { appdataRead, appdataRemove, appdataWrite, pdfSplit } from "@/lib/batch-api";
import { useLibrary } from "@/lib/library/store";
import { formatResolvedModelLabel, resolveJobModel } from "@/lib/models";
import {
  earliestFutureResetDelayMs,
  findQuotaGroupForModel,
  groupRemaining,
  isQuotaErrorText,
} from "@/lib/quota";
import { fa } from "@/lib/rtl";
import { useApp, type Usage } from "@/lib/store";
import { buildPrompt, DEFAULT_TASKS, type TaskPreset, usesBookishSkill } from "@/lib/tasks";
import { runAgyOnce } from "./agy-once";
import { countWords, lastWords } from "./chunking";
import { clampSetting } from "./limits";
import { planJob } from "./planner";
import { jobStats, sortItemsByFileOrder, useJobs } from "./store";
import {
  type Chore,
  type ChoreKey,
  type ChoreState,
  createInitialChores,
  createInitialItemSteps,
  type ItemStep,
  type ItemStepKey,
  type ItemStepState,
  type Job,
  type JobFile,
  type JobItem,
  type JobItemErrorKind,
} from "./types";

// ---------------------------------------------------------------------------
// Runner state: single active job at a time + simple FIFO queue
// ---------------------------------------------------------------------------

interface ActiveSession {
  jobId: string;
  pauseRequested: boolean;
  cancelRequested: boolean;
  quotaPaused: boolean;
  /** Aborted when the job is canceled (terminates running `agy` processes). */
  cancelController: AbortController;
  /** Aborted when the job is paused, quota-paused, or canceled (wakes up rest/backoff waits immediately). */
  stopLaunchController: AbortController;
  /** Per-item abort controllers so individual items can be skipped/canceled cleanly. */
  itemControllers: Map<string, AbortController>;
  /** In-memory cache for chunk texts preloaded during the "prepare-next" chore. */
  preloadedChunks: Map<string, string>;
}

let activeSession: ActiveSession | null = null;
const queuedJobIds: string[] = [];
const quotaResumeTimers = new Map<string, ReturnType<typeof setTimeout>>();

const MAX_TIMEOUT_MS = 2_147_483_000; // safe 32-bit setTimeout cap
const NETWORK_ERROR_RE =
  /timeout|timed?\s*out|econn|enotfound|etimedout|epipe|eai_again|socket|network|fetch failed|\b5\d\d\b|unavailable|overloaded|too many requests|\b429\b|rate/i;

const itemOutputRel = (jobId: string, itemId: string) => `jobs/${jobId}/out-${itemId}.md`;

export function getRunningJobId(): string | null {
  return activeSession?.jobId ?? null;
}

export function getQueuedJobIds(): string[] {
  return [...queuedJobIds];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function dirname(p: string): string {
  const i = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
  if (i > 0) return p.slice(0, i);
  if (i === 0) return p[0];
  return ".";
}

function stripExt(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

/** Compute a rest delay in ms with optional ±30% uniform random jitter. */
function computeRestMs(delaySec: number, jitter: boolean): number {
  const baseMs = clampSetting("delaySec", delaySec) * 1000;
  if (!jitter) return baseMs;
  const factor = 0.7 + Math.random() * 0.6;
  return Math.max(1000, Math.round(baseMs * factor));
}

function sleepAbortable(ms: number, ...signals: Array<AbortSignal | undefined>): Promise<boolean> {
  if (ms <= 0) return Promise.resolve(true);
  for (const sig of signals) {
    if (sig?.aborted) return Promise.resolve(false);
  }
  return new Promise<boolean>((resolve) => {
    const activeSignals = signals.filter((s): s is AbortSignal => !!s);
    let done = false;
    const finish = (completed: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      for (const s of activeSignals) s.removeEventListener("abort", onAbort);
      resolve(completed);
    };
    const onAbort = () => finish(false);
    const timer = setTimeout(() => finish(true), Math.min(ms, MAX_TIMEOUT_MS));
    for (const s of activeSignals) s.addEventListener("abort", onAbort, { once: true });
  });
}

function clearQuotaTimer(jobId: string): void {
  const t = quotaResumeTimers.get(jobId);
  if (t !== undefined) {
    clearTimeout(t);
    quotaResumeTimers.delete(jobId);
  }
}

function removeFromQueue(jobId: string): void {
  const idx = queuedJobIds.indexOf(jobId);
  if (idx >= 0) queuedJobIds.splice(idx, 1);
}

function getJob(jobId: string): Job | undefined {
  return useJobs.getState().jobs.find((j) => j.id === jobId);
}

function resolveTaskPreset(taskId: "transcribe" | "translate" | "correct"): TaskPreset {
  const tasks = useApp.getState().tasks;
  return (
    tasks.find((t) => t.id === taskId) ??
    DEFAULT_TASKS.find((t) => t.id === taskId) ??
    DEFAULT_TASKS[0]
  );
}

function mergeUsage(a?: Usage, b?: Usage): Usage | undefined {
  if (!a && !b) return undefined;
  const add = (x?: number, y?: number) => (x ?? 0) + (y ?? 0) || undefined;
  return {
    input_tokens: add(a?.input_tokens, b?.input_tokens),
    output_tokens: add(a?.output_tokens, b?.output_tokens),
    thinking_tokens: add(a?.thinking_tokens, b?.thinking_tokens),
    cache_read_tokens: add(a?.cache_read_tokens, b?.cache_read_tokens),
    total_tokens: add(a?.total_tokens, b?.total_tokens),
  };
}

function totalTokensOf(u?: Usage): number {
  if (!u) return 0;
  if (typeof u.total_tokens === "number" && u.total_tokens > 0) return u.total_tokens;
  return (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.thinking_tokens ?? 0);
}

function setStepStates(steps: ItemStep[], updates: Partial<Record<ItemStepKey, ItemStepState>>): ItemStep[] {
  const now = Date.now();
  return steps.map((s) => {
    const next = updates[s.key];
    if (!next || next === s.state) return s;
    return { ...s, state: next, at: now };
  });
}

function classifyError(errorText: string, emptyOutput: boolean): JobItemErrorKind {
  if (isQuotaErrorText(errorText)) return "quota";
  if (emptyOutput) return "empty";
  if (NETWORK_ERROR_RE.test(errorText)) return "network";
  return "agy";
}

function findNextPendingItem(job: Job): JobItem | undefined {
  const fileById = new Map<string, JobFile>();
  for (const f of job.files) fileById.set(f.id, f);

  for (const it of job.items) {
    if (it.status !== "pending") continue;
    const f = fileById.get(it.fileId);
    if (!f || f.status === "skipped" || f.status === "canceled") continue;
    return it;
  }
  return undefined;
}

function resolveQuotaResetUntil(modelHint: string): number | undefined {
  const quota = useAgyStatus.getState().quota;
  if (!quota) return undefined;
  const now = Date.now();

  const group = findQuotaGroupForModel(quota, modelHint);
  if (group) {
    const { limitingBucket } = groupRemaining(group);
    if (limitingBucket?.reset_time) {
      const ts = Date.parse(limitingBucket.reset_time);
      if (Number.isFinite(ts) && ts > now) {
        return ts + 60_000;
      }
    }
  }

  const delayMs = earliestFutureResetDelayMs(quota, now);
  if (delayMs !== null) {
    // earliestFutureResetDelayMs adds 5s; bump to +60s buffer.
    return now + delayMs + 55_000;
  }

  return undefined;
}

// ---------------------------------------------------------------------------
// Rest-time chores
// ---------------------------------------------------------------------------

async function runRestWithChores(session: ActiveSession, restMs: number): Promise<boolean> {
  const { jobId } = session;
  const until = Date.now() + restMs;
  let chores: Chore[] = createInitialChores();

  const updatePhase = () => {
    useJobs.getState().setRuntime(jobId, {
      phase: { kind: "resting", until, chores: chores.map((c) => ({ ...c })) },
      nextStartAt: until,
    });
  };

  const setChore = (key: ChoreKey, state: ChoreState) => {
    chores = chores.map((c) => (c.key === key ? { ...c, state } : c));
    updatePhase();
  };

  updatePhase();

  const runChore = async (key: ChoreKey, fn: () => Promise<void> | void) => {
    if (session.stopLaunchController.signal.aborted) return;
    setChore(key, "active");
    try {
      await fn();
    } catch (err) {
      console.warn(`Batch rest chore "${key}" failed:`, err);
    }
    if (!session.stopLaunchController.signal.aborted) {
      setChore(key, "done");
    }
  };

  // 1. save: flush library outputs + index
  await runChore("save", async () => {
    await useLibrary.getState().flush();
  });

  // 2. stats: reconcile per-file chunk completion counts
  await runChore("stats", () => {
    const job = getJob(jobId);
    if (!job) return;
    const doneByFile = new Map<string, number>();
    for (const it of job.items) {
      if (it.status === "done") {
        doneByFile.set(it.fileId, (doneByFile.get(it.fileId) ?? 0) + 1);
      }
    }
    let changed = false;
    const nextFiles = job.files.map((f) => {
      const done = doneByFile.get(f.id) ?? 0;
      if (f.chunksDone !== done) {
        changed = true;
        return { ...f, chunksDone: done };
      }
      return f;
    });
    if (changed) {
      useJobs.getState().patchJob(jobId, () => ({ files: nextFiles }));
    }
  });

  // 3. persist: flush job JSON & jobs index to app-data
  await runChore("persist", async () => {
    await useJobs.getState().flushJob(jobId);
  });

  // 4. prepare-next: lazily split the next PDF chunk or preload the next text chunk
  await runChore("prepare-next", async () => {
    const job = getJob(jobId);
    if (!job) return;
    const nextItem = findNextPendingItem(job);
    if (!nextItem) return;
    const nextFile = job.files.find((f) => f.id === nextItem.fileId);
    if (!nextFile) return;

    if (nextFile.kind === "pdf" && nextItem.range && !nextItem.chunkPath) {
      const paths = await pdfSplit(nextFile.path, [nextItem.range]);
      if (paths[0]) {
        useJobs.getState().patchItem(jobId, nextItem.id, () => ({ chunkPath: paths[0] }));
      }
    } else if ((nextFile.kind === "text" || nextFile.kind === "docx") && nextItem.chunkRel) {
      if (!session.preloadedChunks.has(nextItem.id)) {
        const text = await appdataRead(nextItem.chunkRel);
        if (text !== null) {
          session.preloadedChunks.set(nextItem.id, text);
        }
      }
    }
  });

  // 5. order: re-sort queue so reordered or skipped files take effect immediately
  await runChore("order", () => {
    const job = getJob(jobId);
    if (!job) return;
    const sorted = sortItemsByFileOrder(job.files, job.items);
    const sameOrder = sorted.every((it, idx) => it.id === job.items[idx]?.id);
    if (!sameOrder) {
      useJobs.getState().patchJob(jobId, () => ({ items: sorted }));
    }
  });

  if (session.stopLaunchController.signal.aborted) {
    return false;
  }

  // Wait any remaining rest time; if chores already took longer, continue right away.
  const remaining = until - Date.now();
  if (remaining > 0) {
    const completed = await sleepAbortable(remaining, session.stopLaunchController.signal);
    if (!completed) return false;
  }

  return !session.stopLaunchController.signal.aborted;
}

// ---------------------------------------------------------------------------
// Prompt building for each item kind
// ---------------------------------------------------------------------------

interface PreparedRequest {
  prompt: string;
  model?: string;
  effort?: string;
  modelHint: string;
  modelLabel: string;
  addDirs: string[];
  cwd?: string;
}

async function prepareItemRequest(
  session: ActiveSession,
  job: Job,
  file: JobFile,
  item: JobItem,
): Promise<PreparedRequest> {
  const settings = useApp.getState().settings;
  const task = resolveTaskPreset(job.options.taskId);
  const resolved = resolveJobModel(task, settings, getCachedModels(), {
    model: job.options.model,
    effort: job.options.effort,
  });
  const modelLabel = formatResolvedModelLabel(resolved);
  const modelHint = resolved.cliModel || resolved.displayFamily || "";

  if (file.kind === "audio") {
    const prompt = buildPrompt(settings.preamble, task.prompt, {
      file: file.path,
      text: job.options.note ?? "",
      transcribeStyle: job.options.transcribeStyle ?? task.transcribeStyle,
    });
    const dir = dirname(file.path);
    return {
      prompt,
      model: resolved.cliModel,
      effort: resolved.cliEffort,
      modelHint,
      modelLabel,
      addDirs: [dir],
      cwd: settings.cwd || dir,
    };
  }

  const CLEAN_OUTPUT_NOTE =
    "Write a clean final translation only — never include your own corrections, doubts or comments.";
  const PART_FRAGMENT_NOTE =
    "This part may begin or end in the middle of a sentence: translate the fragment exactly as it is, without completing or dropping it.";

  if (file.kind === "pdf") {
    let pdfPath = item.chunkPath;
    if (!pdfPath) {
      if (item.count === 1 || !item.range) {
        pdfPath = file.path;
      } else {
        const splitPaths = await pdfSplit(file.path, [item.range]);
        pdfPath = splitPaths[0];
        if (!pdfPath) {
          throw new Error(i18n.t("jobs.errors.pdfSplitFailed"));
        }
        useJobs.getState().patchItem(job.id, item.id, () => ({ chunkPath: pdfPath }));
      }
    }

    const basePrompt = buildPrompt(settings.preamble, task.prompt, {
      file: pdfPath,
      text: "",
      language: job.options.language,
    });

    const pageNote = item.range ? ` (pages ${item.range[0]}–${item.range[1]})` : "";
    const extraPdfNote =
      item.count > 1 ? ` ${PART_FRAGMENT_NOTE} ${CLEAN_OUTPUT_NOTE}` : ` ${CLEAN_OUTPUT_NOTE}`;
    const parts: string[] = [
      basePrompt,
      `The attached PDF file is located at: ${pdfPath}\n` +
        `This PDF is part ${item.index + 1} of ${item.count}${pageNote} of «${file.name}»: ` +
        `read the PDF file yourself with your file tool, translate ALL of its text completely and in order ` +
        `(page by page, including footnotes, headings, and tables as Markdown tables), do not summarize, ` +
        `do not skip pages, and output only the translation in Markdown. For scanned pages, read the image text directly.` +
        extraPdfNote,
    ];
    if (job.options.note?.trim()) {
      parts.push(`ADDITIONAL CONTEXT / TERMINOLOGY NOTES:\n${job.options.note.trim()}`);
    }

    const dir = dirname(pdfPath);
    return {
      prompt: parts.join("\n\n"),
      model: resolved.cliModel,
      effort: resolved.cliEffort,
      modelHint,
      modelLabel,
      addDirs: [dir],
      cwd: settings.cwd || dir,
    };
  }

  // Text or DOCX chunk
  let chunkText = session.preloadedChunks.get(item.id);
  if (chunkText === undefined) {
    if (!item.chunkRel) {
      throw new Error(i18n.t("jobs.errors.missingChunk"));
    }
    const read = await appdataRead(item.chunkRel);
    if (read === null) {
      throw new Error(i18n.t("jobs.errors.missingChunk"));
    }
    chunkText = read;
  } else {
    session.preloadedChunks.delete(item.id);
  }

  const basePrompt = buildPrompt(settings.preamble, task.prompt, {
    text: chunkText,
    language: job.options.language,
  });

  const sections: string[] = [basePrompt];

  if (item.count > 1) {
    let continuityBlock = "";
    if (item.index > 0) {
      const prevItem = job.items.find((it) => it.fileId === file.id && it.index === item.index - 1);
      if (prevItem?.chunkRel) {
        const prevText = await appdataRead(prevItem.chunkRel).catch(() => null);
        const tail = prevText ? lastWords(prevText, 120) : "";
        if (tail) {
          continuityBlock = `\n\nPREVIOUS CONTEXT (do not translate, for continuity only):\n${tail}`;
        }
      }
    }

    sections.push(
      `NOTE: This is part ${item.index + 1} of ${item.count} of «${file.name}». ` +
        `Translate exactly this part completely, keep its headings and structure, output only the translation ` +
        `with no extra notes, and keep terminology consistent with the previous part. ` +
        `${PART_FRAGMENT_NOTE} ${CLEAN_OUTPUT_NOTE}` +
        continuityBlock,
    );
  } else {
    sections.push(`NOTE: ${CLEAN_OUTPUT_NOTE}`);
  }

  if (job.options.note?.trim()) {
    sections.push(`ADDITIONAL CONTEXT / TERMINOLOGY NOTES:\n${job.options.note.trim()}`);
  }

  return {
    prompt: sections.join("\n\n"),
    model: resolved.cliModel,
    effort: resolved.cliEffort,
    modelHint,
    modelLabel,
    addDirs: [],
    cwd: settings.cwd || undefined,
  };
}

// ---------------------------------------------------------------------------
// File assembly into the in-app Library
// ---------------------------------------------------------------------------

async function assembleAndSaveFileIfComplete(jobId: string, fileId: string, modelLabel?: string): Promise<void> {
  const job = getJob(jobId);
  if (!job) return;
  const file = job.files.find((f) => f.id === fileId);
  if (!file) return;

  const fileItems = job.items
    .filter((it) => it.fileId === fileId && it.status !== "skipped")
    .sort((a, b) => a.index - b.index);

  if (fileItems.length === 0) return;
  if (!fileItems.every((it) => it.status === "done")) return;

  const parts: string[] = [];
  for (const it of fileItems) {
    if (!it.outputRel) continue;
    const content = await appdataRead(it.outputRel);
    if (content && content.trim()) {
      parts.push(content.trim());
    }
  }
  const assembled = parts.join("\n\n");

  // Ensure the job's library collection exists (created on first saved file).
  let collectionId = getJob(jobId)?.collectionId;
  if (!collectionId) {
    const col = useLibrary.getState().createCollection({
      title: job.title,
      kind: job.kind,
      jobId: job.id,
      sourceRoot: job.source.root,
      language: job.kind === "translate" ? job.options.language : undefined,
    });
    collectionId = col.id;
    useJobs.getState().patchJob(jobId, () => ({ collectionId }));
  }

  const libItem = await useLibrary.getState().addItem(
    {
      collectionId,
      title: stripExt(file.name),
      kind: job.kind === "transcribe" ? "transcript" : "translation",
      sourceName: file.name,
      sourcePath: file.path,
      sourceSize: file.size,
      sourceMtime: file.mtime,
      relDir: file.relDir || undefined,
      language: job.kind === "translate" ? job.options.language : undefined,
      model: modelLabel || undefined,
      durationSecs: file.durationSecs,
      pages: file.pages,
    },
    assembled,
  );

  // Mark file done only after the library item write succeeded.
  useJobs.getState().patchFile(jobId, fileId, () => ({
    status: "done",
    chunksDone: fileItems.length,
    libraryItemId: libItem.id,
    error: undefined,
  }));
  useJobs.getState().appendLog(jobId, "info", "jobs.log.fileDone", {
    name: file.name,
    words: libItem.words,
  });

  // Delete per-chunk output files only AFTER the library write succeeded.
  for (const it of fileItems) {
    if (it.outputRel) {
      await appdataRemove(it.outputRel).catch(() => undefined);
    }
  }
}

// ---------------------------------------------------------------------------
// Single item execution (including optional autoCorrect + retry/backoff)
// ---------------------------------------------------------------------------

function triggerQuotaPause(session: ActiveSession, itemId: string, modelHint: string): void {
  const { jobId } = session;
  const agyStatus = useAgyStatus.getState();
  if (modelHint) agyStatus.markQuotaExhausted(modelHint);

  // Reset this item back to pending so it runs again after the quota window resets.
  useJobs.getState().patchItem(jobId, itemId, () => ({
    status: "pending",
    startedAt: undefined,
    error: undefined,
    errorKind: undefined,
    steps: createInitialItemSteps(),
  }));
  useJobs.getState().clearLivePreview(jobId, itemId);

  if (session.quotaPaused) return;
  session.quotaPaused = true;
  session.pauseRequested = true;
  session.stopLaunchController.abort();

  const until = resolveQuotaResetUntil(modelHint);
  useJobs.getState().patchJob(jobId, () => ({ status: "paused" }));
  useJobs.getState().setRuntime(jobId, {
    phase: { kind: "waiting-quota", until },
    nextStartAt: until,
  });

  if (until && until > Date.now()) {
    const mins = Math.max(1, Math.round((until - Date.now()) / 60_000));
    useJobs.getState().appendLog(jobId, "warn", "jobs.log.quotaPausedUntil", {
      minutes: fa(mins),
    });
    clearQuotaTimer(jobId);
    const delay = Math.min(Math.max(5_000, until - Date.now()), MAX_TIMEOUT_MS);
    const timer = setTimeout(() => {
      quotaResumeTimers.delete(jobId);
      const cur = getJob(jobId);
      if (cur && cur.status === "paused") {
        useJobs.getState().appendLog(jobId, "info", "jobs.log.quotaAutoResume");
        resumeJob(jobId);
      }
    }, delay);
    quotaResumeTimers.set(jobId, timer);
  } else {
    useJobs.getState().appendLog(jobId, "warn", "jobs.log.quotaPaused");
  }
}

async function runItemWithRetries(session: ActiveSession, itemId: string): Promise<void> {
  const { jobId } = session;
  const itemController = new AbortController();
  session.itemControllers.set(itemId, itemController);

  // Propagate job-level cancel into this item's controller.
  const onJobCancel = () => itemController.abort();
  session.cancelController.signal.addEventListener("abort", onJobCancel, { once: true });

  const patchSteps = (updates: Partial<Record<ItemStepKey, ItemStepState>>) => {
    useJobs.getState().patchItem(jobId, itemId, (it) => ({
      steps: setStepStates(it.steps, updates),
    }));
  };

  try {
    let attemptIndex = 0;

    while (true) {
      if (itemController.signal.aborted) {
        useJobs.getState().clearLivePreview(jobId, itemId);
        const curItem = getJob(jobId)?.items.find((it) => it.id === itemId);
        if (curItem && curItem.status === "running") {
          useJobs.getState().patchItem(jobId, itemId, () => ({
            status: "canceled",
            errorKind: "canceled",
            finishedAt: Date.now(),
          }));
        }
        return;
      }

      const job = getJob(jobId);
      const item = job?.items.find((it) => it.id === itemId);
      const file = job?.files.find((f) => f.id === item?.fileId);
      if (!job || !item || !file) return;

      const attemptStartedAt = Date.now();
      const nextAttempts = item.attempts + 1;
      attemptIndex++;

      useJobs.getState().patchFile(jobId, file.id, (f) =>
        f.status === "pending" ? { status: "running", error: undefined } : {},
      );
      useJobs.getState().patchItem(jobId, itemId, () => ({
        status: "running",
        attempts: nextAttempts,
        startedAt: attemptStartedAt,
        finishedAt: undefined,
        error: undefined,
        errorKind: undefined,
        steps: setStepStates(createInitialItemSteps(), { prepare: "active" }),
      }));

      let req: PreparedRequest;
      try {
        req = await prepareItemRequest(session, job, file, item);
      } catch (err) {
        const msg = String(err);
        useJobs.getState().patchItem(jobId, itemId, (it) => ({
          status: "error",
          error: msg,
          errorKind: "agy",
          finishedAt: Date.now(),
          steps: setStepStates(it.steps, { prepare: "error" }),
        }));
        useJobs.getState().patchFile(jobId, file.id, () => ({ status: "error", error: msg }));
        useJobs.getState().appendLog(jobId, "error", "jobs.log.itemError", {
          name: file.name,
          error: msg,
        });
        return;
      }

      if (itemController.signal.aborted) continue;

      patchSteps({ prepare: "done", send: "active" });

      const firstRes = await runAgyOnce({
        prompt: req.prompt,
        model: req.model,
        effort: req.effort,
        addDirs: req.addDirs,
        cwd: req.cwd,
        signal: itemController.signal,
        onStep: (ev) => {
          if (ev.kind === "think") {
            patchSteps({ send: "done", think: "active" });
          } else if (ev.kind === "write") {
            patchSteps({ send: "done", think: "done", write: "active" });
          }
        },
        onDelta: (_delta, fullText) => {
          useJobs.getState().setLivePreview(jobId, itemId, fullText);
        },
      });

      // Refresh quota indicator asynchronously after each agy call (non-blocking).
      const agyStatus = useAgyStatus.getState();
      if (agyStatus.info?.version) {
        void agyStatus.loadQuota(useApp.getState().settings.bin);
      }

      if (firstRes.status === "canceled" || itemController.signal.aborted) {
        useJobs.getState().clearLivePreview(jobId, itemId);
        const curItem = getJob(jobId)?.items.find((it) => it.id === itemId);
        if (curItem && curItem.status !== "skipped") {
          useJobs.getState().patchItem(jobId, itemId, () => ({
            status: "canceled",
            errorKind: "canceled",
            finishedAt: Date.now(),
          }));
        }
        return;
      }

      let finalText = firstRes.text.trim();
      let combinedUsage: Usage | undefined = firstRes.usage;
      let failedStatus = firstRes.status === "error" || !finalText;
      let combinedErrText = [firstRes.error, ...firstRes.stderrTail.slice(-6)].filter(Boolean).join("\n");
      let primaryError = firstRes.error || (!finalText ? i18n.t("jobs.errors.emptyResponse") : "");
      let wasEmpty = firstRes.status === "done" && !finalText;
      let activeModelHint = req.modelHint;

      // Optional autoCorrect second request for audio transcription (obeys rest delay).
      if (!failedStatus && job.kind === "transcribe" && job.options.autoCorrect) {
        const restMs = computeRestMs(job.options.delaySec, job.options.jitter);
        const waited = await sleepAbortable(restMs, itemController.signal);
        if (!waited || itemController.signal.aborted) {
          useJobs.getState().clearLivePreview(jobId, itemId);
          const curItem = getJob(jobId)?.items.find((it) => it.id === itemId);
          if (curItem && curItem.status !== "skipped") {
            useJobs.getState().patchItem(jobId, itemId, () => ({
              status: "canceled",
              errorKind: "canceled",
              finishedAt: Date.now(),
            }));
          }
          return;
        }

        const correctTask = resolveTaskPreset("correct");
        let skillDir: string | null = null;
        if (usesBookishSkill(correctTask)) {
          skillDir = useAgyStatus.getState().skillsDir;
          if (!skillDir) {
            await useAgyStatus.getState().ensureSkills();
            skillDir = useAgyStatus.getState().skillsDir;
          }
        }

        const settings = useApp.getState().settings;
        const correctResolved = resolveJobModel(correctTask, settings, getCachedModels(), {
          model: job.options.autoCorrectModel,
          effort: job.options.autoCorrectEffort,
        });
        activeModelHint = correctResolved.cliModel || correctResolved.displayFamily || req.modelHint;
        const correctPrompt = buildPrompt(settings.preamble, correctTask.prompt, {
          text: finalText,
          skillDir: skillDir ?? undefined,
        });
        const correctAddDirs = skillDir ? [skillDir] : [];

        // Keep step "write" active throughout the correction pass.
        patchSteps({ send: "done", think: "done", write: "active" });

        const secondRes = await runAgyOnce({
          prompt: correctPrompt,
          model: correctResolved.cliModel,
          effort: correctResolved.cliEffort,
          addDirs: correctAddDirs,
          cwd: settings.cwd || undefined,
          signal: itemController.signal,
          onDelta: (_delta, fullText) => {
            useJobs.getState().setLivePreview(jobId, itemId, fullText);
          },
        });

        if (agyStatus.info?.version) {
          void agyStatus.loadQuota(settings.bin);
        }

        if (secondRes.status === "canceled" || itemController.signal.aborted) {
          useJobs.getState().clearLivePreview(jobId, itemId);
          const curItem = getJob(jobId)?.items.find((it) => it.id === itemId);
          if (curItem && curItem.status !== "skipped") {
            useJobs.getState().patchItem(jobId, itemId, () => ({
              status: "canceled",
              errorKind: "canceled",
              finishedAt: Date.now(),
            }));
          }
          return;
        }

        combinedUsage = mergeUsage(combinedUsage, secondRes.usage);
        const correctedText = secondRes.text.trim();
        if (secondRes.status === "error" || !correctedText) {
          failedStatus = true;
          wasEmpty = secondRes.status === "done" && !correctedText;
          primaryError = secondRes.error || (!correctedText ? i18n.t("jobs.errors.emptyResponse") : "");
          combinedErrText = [secondRes.error, ...secondRes.stderrTail.slice(-6)].filter(Boolean).join("\n");
        } else {
          finalText = correctedText;
        }
      }

      if (!failedStatus) {
        // Save per-item output to app-data
        patchSteps({ send: "done", think: "done", write: "done", save: "active" });
        const outRel = itemOutputRel(jobId, itemId);
        try {
          await appdataWrite(outRel, finalText);
        } catch (err) {
          const msg = String(err);
          useJobs.getState().patchItem(jobId, itemId, (it) => ({
            status: "error",
            error: msg,
            errorKind: "agy",
            finishedAt: Date.now(),
            steps: setStepStates(it.steps, { save: "error" }),
          }));
          useJobs.getState().patchFile(jobId, file.id, () => ({ status: "error", error: msg }));
          useJobs.getState().clearLivePreview(jobId, itemId);
          return;
        }

        const finishedAt = Date.now();
        const activeDeltaMs = Math.max(0, finishedAt - attemptStartedAt);
        const outputWords = countWords(finalText);
        const addedTokens = totalTokensOf(combinedUsage);

        useJobs.getState().patchJob(jobId, (j) => ({
          totals: {
            usageTokens: (j.totals?.usageTokens ?? 0) + addedTokens,
            activeMs: (j.totals?.activeMs ?? 0) + activeDeltaMs,
          },
          items: j.items.map((it) =>
            it.id === itemId
              ? {
                  ...it,
                  status: "done" as const,
                  outputRel: outRel,
                  outputWords,
                  usage: combinedUsage,
                  finishedAt,
                  error: undefined,
                  errorKind: undefined,
                  steps: setStepStates(it.steps, {
                    prepare: "done",
                    send: "done",
                    think: "done",
                    write: "done",
                    save: "done",
                  }),
                }
              : it,
          ),
        }));
        useJobs.getState().clearLivePreview(jobId, itemId);

        // Update file chunk progress and assemble into the library when all chunks are done.
        const updatedJob = getJob(jobId);
        if (updatedJob) {
          const doneChunks = updatedJob.items.filter((it) => it.fileId === file.id && it.status === "done").length;
          useJobs.getState().patchFile(jobId, file.id, () => ({ chunksDone: doneChunks }));
          try {
            await assembleAndSaveFileIfComplete(jobId, file.id, req.modelLabel);
          } catch (err) {
            const msg = String(err);
            useJobs.getState().patchFile(jobId, file.id, () => ({ status: "error", error: msg }));
            useJobs.getState().appendLog(jobId, "error", "jobs.log.librarySaveError", {
              name: file.name,
              error: msg,
            });
          }
        }
        return;
      }

      // Failure path: classify error and apply quota / retry / backoff policy.
      const errorKind = classifyError(combinedErrText || primaryError, wasEmpty);

      if (errorKind === "quota") {
        triggerQuotaPause(session, itemId, activeModelHint);
        return;
      }

      const maxRetries =
        errorKind === "network" || errorKind === "empty"
          ? job.options.retries
          : Math.min(1, job.options.retries);
      const retriesUsed = attemptIndex - 1;

      if (retriesUsed < maxRetries && !session.pauseRequested && !session.cancelRequested) {
        const backoffMs =
          errorKind === "network"
            ? retriesUsed === 0
              ? 30_000
              : 90_000
            : errorKind === "empty"
              ? retriesUsed === 0
                ? 5_000
                : 15_000
              : 10_000;

        useJobs.getState().appendLog(jobId, "warn", "jobs.log.itemRetry", {
          name: file.name,
          attempt: fa(retriesUsed + 1),
          max: fa(maxRetries),
          seconds: fa(Math.round(backoffMs / 1000)),
        });

        const slept = await sleepAbortable(backoffMs, itemController.signal, session.stopLaunchController.signal);
        if (!slept) {
          useJobs.getState().clearLivePreview(jobId, itemId);
          if (session.cancelRequested || itemController.signal.aborted) {
            useJobs.getState().patchItem(jobId, itemId, () => ({
              status: "canceled",
              errorKind: "canceled",
              finishedAt: Date.now(),
            }));
          } else {
            // Paused during retry backoff: return item to pending so resume tries again cleanly.
            useJobs.getState().patchItem(jobId, itemId, () => ({
              status: "pending",
              startedAt: undefined,
              steps: createInitialItemSteps(),
            }));
          }
          return;
        }
        continue;
      }

      // Retries exhausted: mark item and parent file as error, then let job continue with other files.
      const finalErrorMsg = primaryError || combinedErrText || i18n.t("jobs.errors.unknown");
      useJobs.getState().patchItem(jobId, itemId, (it) => ({
        status: "error",
        error: finalErrorMsg,
        errorKind,
        finishedAt: Date.now(),
        steps: it.steps.map((s) => (s.state === "active" ? { ...s, state: "error" as const, at: Date.now() } : s)),
      }));
      useJobs.getState().patchFile(jobId, file.id, () => ({
        status: "error",
        error: finalErrorMsg,
      }));
      useJobs.getState().clearLivePreview(jobId, itemId);
      useJobs.getState().appendLog(jobId, "error", "jobs.log.itemError", {
        name: file.name,
        error: finalErrorMsg,
      });
      return;
    }
  } finally {
    session.cancelController.signal.removeEventListener("abort", onJobCancel);
    session.itemControllers.delete(itemId);
  }
}

// ---------------------------------------------------------------------------
// Main job execution loop
// ---------------------------------------------------------------------------

async function runJobLoop(jobId: string): Promise<void> {
  const initialJob = getJob(jobId);
  if (!initialJob) return;

  clearQuotaTimer(jobId);

  const session: ActiveSession = {
    jobId,
    pauseRequested: false,
    cancelRequested: false,
    quotaPaused: false,
    cancelController: new AbortController(),
    stopLaunchController: new AbortController(),
    itemControllers: new Map(),
    preloadedChunks: new Map(),
  };
  activeSession = session;

  try {
    useJobs.getState().patchJob(jobId, (j) => ({
      status: "running",
      startedAt: j.startedAt ?? Date.now(),
      finishedAt: undefined,
    }));
    useJobs.getState().appendLog(jobId, "info", "jobs.log.started");

    // 1. Plan pending files (phase: "preparing").
    useJobs.getState().setRuntime(jobId, { phase: { kind: "preparing" }, nextStartAt: undefined });
    await planJob(jobId, session.stopLaunchController.signal);

    if (session.cancelRequested) {
      await finalizeCanceled(jobId);
      return;
    }
    if (session.pauseRequested) {
      await finalizePaused(jobId, session.quotaPaused);
      return;
    }

    // 2. Main concurrent scheduling loop with rest delays & chores.
    const inFlight = new Map<string, Promise<void>>();
    let hasStartedAnyItem = false;

    while (true) {
      if (session.cancelRequested) {
        session.cancelController.abort();
        await Promise.allSettled(Array.from(inFlight.values()));
        await finalizeCanceled(jobId);
        return;
      }

      if (session.pauseRequested) {
        // Let currently running items finish cleanly; do not start any new items.
        await Promise.allSettled(Array.from(inFlight.values()));
        await finalizePaused(jobId, session.quotaPaused);
        return;
      }

      const job = getJob(jobId);
      if (!job) return;

      const concurrency = clampSetting("concurrency", job.options.concurrency);
      const nextCandidate = findNextPendingItem(job);

      if (!nextCandidate) {
        if (inFlight.size === 0) break;
        await Promise.race(Array.from(inFlight.values()));
        continue;
      }

      if (inFlight.size >= concurrency) {
        await Promise.race(Array.from(inFlight.values()));
        continue;
      }

      // Wait for rest delay + chores before every item except the very first of this run.
      if (hasStartedAnyItem) {
        const restMs = computeRestMs(job.options.delaySec, job.options.jitter);
        const ok = await runRestWithChores(session, restMs);
        if (!ok) {
          continue; // Loop head handles cancel / pause cleanly.
        }
      }

      // Re-pick after rest/order chore so user reorders or skips are respected immediately.
      const freshJob = getJob(jobId);
      if (!freshJob || session.cancelRequested || session.pauseRequested) continue;

      const nextItem = findNextPendingItem(freshJob);
      if (!nextItem) continue;

      useJobs.getState().setRuntime(jobId, { phase: { kind: "working" }, nextStartAt: undefined });

      // Mark item running synchronously before the next loop iteration so it is never picked twice.
      useJobs.getState().patchItem(jobId, nextItem.id, () => ({
        status: "running",
        startedAt: Date.now(),
      }));

      hasStartedAnyItem = true;
      const promise = runItemWithRetries(session, nextItem.id).finally(() => {
        inFlight.delete(nextItem.id);
      });
      inFlight.set(nextItem.id, promise);
    }

    // 3. Finishing phase: flush everything, mark done, notify via toast.
    useJobs.getState().setRuntime(jobId, { phase: { kind: "finishing" }, nextStartAt: undefined });
    reconcileFileStatuses(jobId);
    await useLibrary.getState().flush();
    useJobs.getState().patchJob(jobId, () => ({
      status: "done",
      finishedAt: Date.now(),
    }));
    useJobs.getState().appendLog(jobId, "info", "jobs.log.finished");
    await useJobs.getState().flushJob(jobId);
    useJobs.getState().setRuntime(jobId, { phase: { kind: "idle" }, nextStartAt: undefined });

    const doneJob = getJob(jobId);
    if (doneJob) {
      const st = jobStats(doneJob);
      if (st.files.error > 0) {
        toast.warning(
          i18n.t("jobs.toasts.finishedWithErrors", {
            title: doneJob.title,
            done: fa(st.files.done),
            error: fa(st.files.error),
          }),
        );
      } else {
        toast.success(
          i18n.t("jobs.toasts.finished", {
            title: doneJob.title,
            done: fa(st.files.done),
          }),
        );
      }
    }
  } finally {
    session.preloadedChunks.clear();
    if (activeSession === session) {
      activeSession = null;
    }
    pumpQueue();
  }
}

function reconcileFileStatuses(jobId: string): void {
  const job = getJob(jobId);
  if (!job) return;
  useJobs.getState().patchJob(jobId, (j) => ({
    files: j.files.map((f) => {
      if (f.status === "done" || f.status === "skipped" || f.status === "canceled") return f;
      const fItems = j.items.filter((it) => it.fileId === f.id);
      if (fItems.some((it) => it.status === "error")) {
        return { ...f, status: "error" as const };
      }
      if (fItems.length > 0 && fItems.every((it) => it.status === "skipped")) {
        return { ...f, status: "skipped" as const, skippedReason: f.skippedReason ?? ("user" as const) };
      }
      return f;
    }),
  }));
}

async function finalizePaused(jobId: string, quotaPaused: boolean): Promise<void> {
  useJobs.getState().patchJob(jobId, (j) => ({
    status: "paused",
    files: j.files.map((f) =>
      f.status === "running" || f.status === "preparing" ? { ...f, status: "pending" as const } : f,
    ),
  }));
  await useLibrary.getState().flush();
  await useJobs.getState().flushJob(jobId);
  if (!quotaPaused) {
    useJobs.getState().setRuntime(jobId, { phase: { kind: "idle" }, nextStartAt: undefined });
  }
}

async function finalizeCanceled(jobId: string): Promise<void> {
  useJobs.getState().patchJob(jobId, (j) => ({
    status: "canceled",
    finishedAt: Date.now(),
    files: j.files.map((f) =>
      f.status === "pending" || f.status === "preparing" || f.status === "running"
        ? { ...f, status: "canceled" as const }
        : f,
    ),
    items: j.items.map((it) =>
      it.status === "pending" || it.status === "running"
        ? { ...it, status: "canceled" as const, errorKind: "canceled" as const, finishedAt: Date.now() }
        : it,
    ),
  }));
  useJobs.getState().clearLivePreview(jobId);
  useJobs.getState().appendLog(jobId, "warn", "jobs.log.canceled");
  await useLibrary.getState().flush();
  await useJobs.getState().flushJob(jobId);
  useJobs.getState().setRuntime(jobId, { phase: { kind: "idle" }, nextStartAt: undefined });
}

function pumpQueue(): void {
  if (activeSession) return;
  while (queuedJobIds.length > 0) {
    const nextId = queuedJobIds.shift()!;
    const job = getJob(nextId);
    if (job && job.status === "running") {
      void runJobLoop(nextId);
      return;
    }
  }
}

// ---------------------------------------------------------------------------
// Public runner controls
// ---------------------------------------------------------------------------

/**
 * Start a draft, paused, or queued batch job.
 * Only one job executes at a time: starting a second job while one is active
 * marks it `"running"` and queues it to begin automatically once the active job finishes.
 */
export function startJob(jobId: string): void {
  const job = getJob(jobId);
  if (!job) return;
  if (activeSession?.jobId === jobId) return;

  clearQuotaTimer(jobId);

  if (activeSession) {
    if (!queuedJobIds.includes(jobId)) {
      queuedJobIds.push(jobId);
      useJobs.getState().patchJob(jobId, () => ({ status: "running" }));
      useJobs.getState().appendLog(jobId, "info", "jobs.log.queued");
    }
    return;
  }

  removeFromQueue(jobId);
  void runJobLoop(jobId);
}

/**
 * Pause a running or queued job.
 * No new items will start; any currently in-flight `agy` request finishes cleanly.
 */
export function pauseJob(jobId: string): void {
  clearQuotaTimer(jobId);

  if (activeSession?.jobId === jobId) {
    activeSession.pauseRequested = true;
    activeSession.stopLaunchController.abort();
    useJobs.getState().patchJob(jobId, () => ({ status: "paused" }));
    useJobs.getState().appendLog(jobId, "info", "jobs.log.paused");
    return;
  }

  removeFromQueue(jobId);
  const job = getJob(jobId);
  if (job && job.status === "running") {
    useJobs.getState().patchJob(jobId, () => ({ status: "paused" }));
    useJobs.getState().setRuntime(jobId, { phase: { kind: "idle" }, nextStartAt: undefined });
    useJobs.getState().appendLog(jobId, "info", "jobs.log.paused");
  }
}

/** Resume a paused job (starts immediately or queues if another job is active). */
export function resumeJob(jobId: string): void {
  const job = getJob(jobId);
  if (!job) return;
  clearQuotaTimer(jobId);
  useJobs.getState().setRuntime(jobId, { phase: { kind: "idle" }, nextStartAt: undefined });
  startJob(jobId);
}

/**
 * Cancel a job: aborts all running items via `cancel_agy`, marks remaining items/files
 * canceled, and sets the job status to `"canceled"`.
 */
export function cancelJob(jobId: string): void {
  clearQuotaTimer(jobId);

  if (activeSession?.jobId === jobId) {
    activeSession.cancelRequested = true;
    activeSession.stopLaunchController.abort();
    activeSession.cancelController.abort();
    return;
  }

  removeFromQueue(jobId);
  const job = getJob(jobId);
  if (job && job.status !== "done" && job.status !== "canceled") {
    void finalizeCanceled(jobId);
  }
}

/** Reset all failed items and files back to pending (attempts = 0) and resume the job. */
export function retryFailed(jobId: string): void {
  const job = getJob(jobId);
  if (!job) return;

  const hasErrors = job.items.some((it) => it.status === "error") || job.files.some((f) => f.status === "error");
  if (!hasErrors) return;

  useJobs.getState().patchJob(jobId, (j) => ({
    files: j.files.map((f) => (f.status === "error" ? { ...f, status: "pending" as const, error: undefined } : f)),
    items: j.items.map((it) =>
      it.status === "error"
        ? {
            ...it,
            status: "pending" as const,
            attempts: 0,
            error: undefined,
            errorKind: undefined,
            startedAt: undefined,
            finishedAt: undefined,
            steps: createInitialItemSteps(),
          }
        : it,
    ),
  }));
  useJobs.getState().appendLog(jobId, "info", "jobs.log.retryingFailed");
  startJob(jobId);
}

/** Reset a single item back to pending and ensure the job runs it. */
export function retryItem(jobId: string, itemId: string): void {
  const job = getJob(jobId);
  if (!job) return;
  const target = job.items.find((it) => it.id === itemId);
  if (!target || target.status === "running") return;

  useJobs.getState().patchJob(jobId, (j) => ({
    files: j.files.map((f) =>
      f.id === target.fileId && (f.status === "error" || f.status === "canceled" || f.status === "skipped")
        ? { ...f, status: "pending" as const, error: undefined, skippedReason: undefined }
        : f,
    ),
    items: j.items.map((it) =>
      it.id === itemId
        ? {
            ...it,
            status: "pending" as const,
            attempts: 0,
            error: undefined,
            errorKind: undefined,
            startedAt: undefined,
            finishedAt: undefined,
            steps: createInitialItemSteps(),
          }
        : it,
    ),
  }));

  if (activeSession?.jobId !== jobId) {
    startJob(jobId);
  }
}

/** Reset a single failed/canceled/skipped file (and its non-done items) back to pending and run it. */
export function retryFile(jobId: string, fileId: string): void {
  const job = getJob(jobId);
  if (!job) return;
  const target = job.files.find((f) => f.id === fileId);
  if (!target || target.status === "running" || target.status === "done") return;

  useJobs.getState().patchJob(jobId, (j) => ({
    files: j.files.map((f) =>
      f.id === fileId ? { ...f, status: "pending" as const, error: undefined, skippedReason: undefined } : f,
    ),
    items: j.items.map((it) =>
      it.fileId === fileId && it.status !== "done"
        ? {
            ...it,
            status: "pending" as const,
            attempts: 0,
            error: undefined,
            errorKind: undefined,
            startedAt: undefined,
            finishedAt: undefined,
            steps: createInitialItemSteps(),
          }
        : it,
    ),
  }));

  if (activeSession?.jobId !== jobId) {
    startJob(jobId);
  }
}

/** Skip a single pending, errored, or running item (aborting it if currently running). */
export function skipItem(jobId: string, itemId: string): void {
  const job = getJob(jobId);
  if (!job) return;
  const target = job.items.find((it) => it.id === itemId);
  if (!target || target.status === "done" || target.status === "skipped") return;

  // Mark skipped first so an aborting running item preserves the "skipped" status.
  useJobs.getState().patchItem(jobId, itemId, () => ({
    status: "skipped",
    error: undefined,
    errorKind: undefined,
    finishedAt: Date.now(),
  }));

  if (activeSession?.jobId === jobId) {
    activeSession.itemControllers.get(itemId)?.abort();
  }

  const updated = getJob(jobId);
  if (!updated) return;
  const siblingItems = updated.items.filter((it) => it.fileId === target.fileId);
  if (siblingItems.length > 0 && siblingItems.every((it) => it.status === "skipped")) {
    useJobs.getState().patchFile(jobId, target.fileId, () => ({
      status: "skipped",
      skippedReason: "user",
    }));
  } else if (siblingItems.some((it) => it.status === "done")) {
    void assembleAndSaveFileIfComplete(jobId, target.fileId);
  }
}
