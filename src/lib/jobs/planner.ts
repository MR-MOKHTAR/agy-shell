import i18n from "@/i18n";
import { appdataWrite, pdfInfo, readDocumentText, type ScannedFile } from "@/lib/batch-api";
import { useLibrary } from "@/lib/library/store";
import { newSafeId } from "@/lib/library/types";
import { countWords, planPdfRanges, splitTextSmart } from "./chunking";
import { clampSetting } from "./limits";
import { sortItemsByFileOrder, useJobs } from "./store";
import { createInitialItemSteps, type Job, type JobItem, type JobKind } from "./types";

const chunkTextRel = (jobId: string, fileId: string, partIndex: number) =>
  `jobs/${jobId}/${fileId}-${String(partIndex + 1).padStart(3, "0")}.txt`;

/**
 * Estimate how many planned chunks a scanned file will produce under the same rules as `planJob`:
 * - Audio files always produce 1 chunk.
 * - PDF files use `planPdfRanges` with the file's page count and estimated words-per-page.
 * - Text / `.docx` files match `splitTextSmart`'s target & 35% trailing-chunk merge threshold.
 */
export function estimateFileChunks(
  file: Pick<ScannedFile, "kind" | "pages" | "words">,
  chunkWords: number,
): number {
  const target = clampSetting("chunkWords", chunkWords);
  if (file.kind === "audio") return 1;
  if (file.kind === "pdf") {
    const pages = file.pages && file.pages > 0 ? file.pages : 0;
    if (pages <= 0) return 1;
    const wpp = file.words && file.words > 0 ? file.words / pages : 300;
    return Math.max(1, planPdfRanges(pages, wpp, target).length);
  }
  const words = file.words && file.words > 0 ? file.words : 0;
  if (words <= target) return 1;
  const full = Math.floor(words / target);
  const rem = words - full * target;
  if (rem === 0) return full;
  // Mirrors splitTextSmart: merge tiny trailing chunk (< 35% of target) into previous when <= 135%.
  if (full >= 1 && rem < target * 0.35) return full;
  return full + 1;
}

/**
 * Estimate the total number of `agy` requests for a list of scanned files.
 * For audio with `autoCorrect`, each file takes 2 requests (transcribe + bookish correction).
 * For documents, returns the sum of planned chunks across all files.
 */
export function estimateJobRequests(
  files: ReadonlyArray<Pick<ScannedFile, "kind" | "pages" | "words">>,
  kind: JobKind,
  opts: { chunkWords: number; autoCorrect?: boolean },
): number {
  if (kind === "transcribe") {
    return files.length * (opts.autoCorrect ? 2 : 1);
  }
  let total = 0;
  for (const f of files) {
    total += estimateFileChunks(f, opts.chunkWords);
  }
  return total;
}

/**
 * Plan work items for every pending file in `job`:
 * - When `skipDone` is enabled, files already present in the library (same path, size, mtime, kind, language)
 *   are marked `skipped` ("duplicate") before chunking.
 * - Audio files produce 1 item each.
 * - Text / `.docx` files are read, smart-split into word-bounded chunks, and stored under `jobs/<jobId>/`.
 * - PDFs are inspected with `pdfInfo` (never text-extracted) and split into page ranges; single-range PDFs
 *   use the original path directly while multi-range PDFs are split lazily by the runner.
 * - Re-planning a file that already has items is a no-op so items are never duplicated.
 */
export async function planJob(jobOrId: Job | string, signal?: AbortSignal): Promise<void> {
  const jobId = typeof jobOrId === "string" ? jobOrId : jobOrId.id;
  const jobsStore = useJobs.getState();
  const initialJob = jobsStore.jobs.find((j) => j.id === jobId);
  if (!initialJob) return;

  // Ensure the library index is loaded before duplicate checks.
  const library = useLibrary.getState();
  if (!library.loaded) {
    await library.load();
  }

  // 1. Skip duplicates before planning when `skipDone` is enabled.
  if (initialJob.options.skipDone) {
    const latest = useJobs.getState().jobs.find((j) => j.id === jobId);
    if (!latest) return;
    const itemKind = latest.kind === "transcribe" ? "transcript" : "translation";

    for (const file of latest.files) {
      if (signal?.aborted) return;
      if (file.status !== "pending") continue;
      if (latest.items.some((it) => it.fileId === file.id)) continue;

      const dup = useLibrary.getState().findDuplicate({
        sourcePath: file.path,
        sourceSize: file.size,
        sourceMtime: file.mtime ?? null,
        kind: itemKind,
        language: latest.kind === "translate" ? latest.options.language : undefined,
      });

      if (dup) {
        useJobs.getState().patchFile(jobId, file.id, () => ({
          status: "skipped",
          skippedReason: "duplicate",
          libraryItemId: dup.id,
        }));
        useJobs.getState().appendLog(jobId, "info", "jobs.log.skippedDuplicate", { name: file.name });
      }
    }
  }

  // 2. Plan every remaining pending file that does not yet have items.
  const currentJob = useJobs.getState().jobs.find((j) => j.id === jobId);
  if (!currentJob) return;

  const fileIds = currentJob.files.map((f) => f.id);

  for (const fileId of fileIds) {
    if (signal?.aborted) return;

    const latest = useJobs.getState().jobs.find((j) => j.id === jobId);
    if (!latest || latest.status === "canceled" || latest.status === "paused") return;

    const file = latest.files.find((f) => f.id === fileId);
    if (!file || file.status !== "pending") continue;

    // Never duplicate items if this file was already planned earlier.
    const existingItems = latest.items.filter((it) => it.fileId === file.id);
    if (existingItems.length > 0) {
      const doneCount = existingItems.filter((it) => it.status === "done").length;
      if (file.chunkCount !== existingItems.length || file.chunksDone !== doneCount) {
        useJobs.getState().patchFile(jobId, file.id, () => ({
          chunkCount: existingItems.length,
          chunksDone: doneCount,
        }));
      }
      continue;
    }

    useJobs.getState().setRuntime(jobId, { phase: { kind: "preparing", fileId: file.id } });
    useJobs.getState().patchFile(jobId, file.id, () => ({ status: "preparing", error: undefined }));

    try {
      const newItems: JobItem[] = [];
      let nextWords = file.words;
      let nextPages = file.pages;

      if (file.kind === "audio") {
        newItems.push({
          id: newSafeId(),
          fileId: file.id,
          index: 0,
          count: 1,
          status: "pending",
          attempts: 0,
          steps: createInitialItemSteps(),
        });
      } else if (file.kind === "text" || file.kind === "docx") {
        const rawText = await readDocumentText(file.path);
        if (signal?.aborted) {
          useJobs.getState().patchFile(jobId, file.id, () => ({ status: "pending" }));
          return;
        }
        const trimmed = rawText.trim();
        if (!trimmed) {
          useJobs.getState().patchFile(jobId, file.id, () => ({
            status: "skipped",
            skippedReason: "empty",
            chunkCount: 0,
            chunksDone: 0,
          }));
          useJobs.getState().appendLog(jobId, "warn", "jobs.log.skippedEmpty", { name: file.name });
          continue;
        }

        const chunks = splitTextSmart(trimmed, latest.options.chunkWords);
        let sumWords = 0;
        for (let i = 0; i < chunks.length; i++) {
          const chunkText = chunks[i];
          const w = countWords(chunkText);
          sumWords += w;
          const rel = chunkTextRel(jobId, file.id, i);
          await appdataWrite(rel, chunkText);
          newItems.push({
            id: newSafeId(),
            fileId: file.id,
            index: i,
            count: chunks.length,
            chunkRel: rel,
            words: w,
            status: "pending",
            attempts: 0,
            steps: createInitialItemSteps(),
          });
        }
        nextWords = sumWords;
      } else if (file.kind === "pdf") {
        const info = await pdfInfo(file.path);
        if (signal?.aborted) {
          useJobs.getState().patchFile(jobId, file.id, () => ({ status: "pending" }));
          return;
        }
        if (info.encrypted) {
          const msg = i18n.t("jobs.errors.pdfEncrypted");
          useJobs.getState().patchFile(jobId, file.id, () => ({
            status: "error",
            pages: info.pages || file.pages,
            error: msg,
          }));
          useJobs.getState().appendLog(jobId, "error", "jobs.log.pdfEncrypted", { name: file.name });
          continue;
        }
        if (info.pages <= 0) {
          useJobs.getState().patchFile(jobId, file.id, () => ({
            status: "skipped",
            skippedReason: "empty",
            chunkCount: 0,
            chunksDone: 0,
          }));
          useJobs.getState().appendLog(jobId, "warn", "jobs.log.skippedEmpty", { name: file.name });
          continue;
        }

        const ranges = planPdfRanges(info.pages, info.wordsPerPage, latest.options.chunkWords);
        const wpp = info.wordsPerPage && info.wordsPerPage > 0 ? info.wordsPerPage : 300;
        nextPages = info.pages;
        nextWords = info.wordsEstimate ?? info.pages * wpp;

        for (let i = 0; i < ranges.length; i++) {
          const range = ranges[i];
          const rangePages = range[1] - range[0] + 1;
          const estWords = ranges.length === 1 && info.wordsEstimate ? info.wordsEstimate : rangePages * wpp;
          newItems.push({
            id: newSafeId(),
            fileId: file.id,
            index: i,
            count: ranges.length,
            range,
            // Single-range PDFs go straight to the model as the original file;
            // multi-range PDFs are split lazily via `pdfSplit` before running.
            chunkPath: ranges.length === 1 ? file.path : undefined,
            words: estWords,
            status: "pending",
            attempts: 0,
            steps: createInitialItemSteps(),
          });
        }
      }

      // Append items atomically and re-check deduplication against concurrent mutations.
      useJobs.getState().patchJob(jobId, (j) => {
        const alreadyHas = j.items.some((it) => it.fileId === file.id);
        const mergedItems = alreadyHas ? j.items : sortItemsByFileOrder(j.files, [...j.items, ...newItems]);
        return {
          items: mergedItems,
          files: j.files.map((f) =>
            f.id === file.id
              ? {
                  ...f,
                  status: "pending" as const,
                  words: nextWords,
                  pages: nextPages,
                  chunkCount: alreadyHas ? f.chunkCount : newItems.length,
                  chunksDone: 0,
                  error: undefined,
                }
              : f,
          ),
        };
      });

      if (newItems.length > 1) {
        useJobs.getState().appendLog(jobId, "info", "jobs.log.plannedChunks", {
          name: file.name,
          count: newItems.length,
        });
      }
    } catch (err) {
      const msg = String(err);
      useJobs.getState().patchFile(jobId, file.id, () => ({
        status: "error",
        error: msg,
      }));
      useJobs.getState().appendLog(jobId, "error", "jobs.log.planError", {
        name: file.name,
        error: msg,
      });
    }
  }
}
