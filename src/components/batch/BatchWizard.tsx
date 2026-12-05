import { ArrowLeft, ArrowRight, Check, Play } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { ModelSelect } from "@/components/ModelSelect";
import { Button } from "@/components/ui/button";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { isRtlLang } from "@/i18n";
import { inspectFiles, scanFolder, type ScannedFile, type ScanResult } from "@/lib/batch-api";
import { nameOf, pickBatchFiles, pickDirectory } from "@/lib/io";
import { BATCH_DEFAULTS, clampSetting } from "@/lib/jobs/limits";
import { estimateJobRequests } from "@/lib/jobs/planner";
import { startJob } from "@/lib/jobs/runner";
import { useJobs } from "@/lib/jobs/store";
import type { JobKind, JobSource } from "@/lib/jobs/types";
import { useLibrary } from "@/lib/library/store";
import { initialModelValueForTask, resolveControlledModel } from "@/lib/models";
import { fa } from "@/lib/rtl";
import { useApp } from "@/lib/store";
import { LANGUAGES } from "@/lib/tasks";
import { cn } from "@/lib/utils";
import { estimateBatchDurationRange, formatCount, formatShortDate, formatTimeRange } from "./batch-format";
import { WizardStepKind } from "./WizardStepKind";
import { WizardStepReview } from "./WizardStepReview";
import { WizardStepSettings, type WizardSettingsState } from "./WizardStepSettings";
import { WizardStepSource } from "./WizardStepSource";

type WizardStep = 1 | 2 | 3 | 4;

const STEP_META = [
  { id: 1 as WizardStep, key: "batch.wizard.steps.kind" as const },
  { id: 2 as WizardStep, key: "batch.wizard.steps.source" as const },
  { id: 3 as WizardStep, key: "batch.wizard.steps.review" as const },
  { id: 4 as WizardStep, key: "batch.wizard.steps.settings" as const },
];

function buildDefaultWizardTitle(kind: JobKind, source: JobSource, files: ScannedFile[], lang: string): string {
  const datePart = formatShortDate(Date.now(), lang);
  const rootName = source.root ? nameOf(source.root.replace(/[\\/]+$/, "")) : "";
  const base = rootName || (files.length === 1 ? files[0].name : "");
  if (base) return `${base} — ${datePart}`;
  return `${kind === "transcribe" ? "Audio" : "Documents"} — ${datePart}`;
}

export function BatchWizard() {
  const { t, i18n } = useTranslation();
  const isRtl = isRtlLang(i18n.language);
  const reducedMotion = useReducedMotion();

  const initialKind = useApp((s) => s.batchWizardKind);
  const prefill = useApp((s) => s.batchWizardPrefill);
  const preset = useApp((s) => s.batchWizardPreset);
  const clearBatchWizardPrefill = useApp((s) => s.clearBatchWizardPrefill);
  const settings = useApp((s) => s.settings);
  const tasks = useApp((s) => s.tasks);
  const languages = useApp((s) => s.languages);
  const openJob = useApp((s) => s.openJob);
  const openBatchHome = useApp((s) => s.openBatchHome);

  const libraryItems = useLibrary((s) => s.items);
  const findDuplicate = useLibrary((s) => s.findDuplicate);
  const models = useAgyStatus((s) => s.models);

  const transcribeTask = tasks.find((tk) => tk.id === "transcribe");
  const translateTask = tasks.find((tk) => tk.id === "translate");
  const correctTask = tasks.find((tk) => tk.id === "correct");
  const defaultLanguage = languages["translate"] || translateTask?.defaultLanguage || LANGUAGES[0];
  const modelTouchedRef = useRef(false);

  const [step, setStep] = useState<WizardStep>(initialKind ? 2 : 1);
  const [kind, setKind] = useState<JobKind | null>(initialKind);
  const [recursive, setRecursive] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [source, setSource] = useState<JobSource>({});
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(() => new Set());
  const [starting, setStarting] = useState(false);

  const [wizardSettings, setWizardSettings] = useState<WizardSettingsState>(() => {
    const initialTask = initialKind === "translate" ? translateTask : transcribeTask;
    const initModel = initialModelValueForTask(initialTask, settings);
    const initCorrectModel = initialModelValueForTask(correctTask, settings);
    return {
      title: "",
      transcribeStyle: transcribeTask?.transcribeStyle ?? "tidy",
      autoCorrect:
        typeof preset?.autoCorrect === "boolean"
          ? preset.autoCorrect
          : Boolean(transcribeTask?.autoCorrect ?? false),
      language: defaultLanguage,
      model: initModel.model,
      effort: initModel.effort,
      autoCorrectModel: initCorrectModel.model,
      autoCorrectEffort: initCorrectModel.effort,
      note: "",
      concurrency: clampSetting("concurrency", settings.batchConcurrency),
      delaySec: clampSetting("delaySec", settings.batchDelaySec),
      jitter: typeof settings.batchJitter === "boolean" ? settings.batchJitter : BATCH_DEFAULTS.jitter,
      retries: clampSetting("retries", settings.batchRetries),
      chunkWords: clampSetting("chunkWords", settings.translateChunkWords),
    };
  });

  // Keep the default model synced with the chosen kind until the user picks one manually.
  useEffect(() => {
    if (!kind || modelTouchedRef.current) return;
    const targetTask = kind === "translate" ? translateTask : transcribeTask;
    const nextModel = initialModelValueForTask(targetTask, settings);
    setWizardSettings((prev) =>
      prev.model === nextModel.model && prev.effort === nextModel.effort
        ? prev
        : { ...prev, model: nextModel.model, effort: nextModel.effort },
    );
  }, [kind, transcribeTask, translateTask, settings.model, settings.effort]);

  // Compute duplicate paths against the in-app library for the current kind & target language.
  const duplicatePaths = useMemo(() => {
    const out = new Set<string>();
    if (!scan || !kind) return out;
    const itemKind = kind === "transcribe" ? "transcript" : "translation";
    for (const f of scan.files) {
      const dup = findDuplicate({
        sourcePath: f.path,
        sourceSize: f.size,
        sourceMtime: f.modified,
        kind: itemKind,
        language: kind === "translate" ? wizardSettings.language : undefined,
      });
      if (dup) out.add(f.path);
    }
    return out;
  }, [scan, kind, wizardSettings.language, libraryItems, findDuplicate]);

  const applyScanResult = useCallback(
    (result: ScanResult, nextSource: JobSource, targetKind: JobKind, customTitle?: string) => {
      if (result.files.length === 0) {
        setScanError(t("batch.wizard.source.emptyError"));
        return;
      }
      setScan(result);
      setSource(nextSource);
      setScanError(null);

      // Compute initial checked set (skip already-done files when settings.batchSkipDone is on).
      const itemKind = targetKind === "transcribe" ? "transcript" : "translation";
      const nextSelected = new Set<string>();
      for (const f of result.files) {
        const isDup =
          settings.batchSkipDone &&
          !!useLibrary.getState().findDuplicate({
            sourcePath: f.path,
            sourceSize: f.size,
            sourceMtime: f.modified,
            kind: itemKind,
            language: targetKind === "translate" ? wizardSettings.language : undefined,
          });
        if (!isDup) nextSelected.add(f.path);
      }
      // If every file in a single-file/manual prefill was already done, still check all so user can review cleanly.
      if (nextSelected.size === 0 && result.files.length === 1) {
        nextSelected.add(result.files[0].path);
      }
      setSelectedPaths(nextSelected);

      setWizardSettings((prev) => ({
        ...prev,
        title: customTitle?.trim() || buildDefaultWizardTitle(targetKind, nextSource, result.files, i18n.language),
      }));
      setStep(3);
    },
    [settings.batchSkipDone, wizardSettings.language, i18n.language, t],
  );

  // Consume pre-scanned wizard payloads (from drag & drop or composer long-text suggestion).
  useEffect(() => {
    if (!prefill) return;
    setKind(prefill.kind);
    applyScanResult(prefill.scan, prefill.source, prefill.kind, prefill.title);
    clearBatchWizardPrefill();
  }, [prefill, applyScanResult, clearBatchWizardPrefill]);

  // Re-sync default selection if initialKind changes externally while on step 1
  useEffect(() => {
    if (initialKind && !kind && !prefill) {
      setKind(initialKind);
      setStep(2);
    }
  }, [initialKind, kind, prefill]);

  const handleSelectKind = (picked: JobKind) => {
    if (kind !== picked) {
      setScan(null);
      setSource({});
      setSelectedPaths(new Set());
      setScanError(null);
      modelTouchedRef.current = false;
    }
    setKind(picked);
    setStep(2);
  };

  const handlePickFolder = async () => {
    if (!kind || scanning) return;
    setScanError(null);
    try {
      const mockDir = kind === "transcribe" ? "/mock/lectures-course" : "/mock/books-collection";
      const dir = await pickDirectory(mockDir);
      if (!dir) return;
      setScanning(true);
      const res = await scanFolder(dir, kind === "transcribe" ? "audio" : "documents", recursive);
      applyScanResult(res, { root: dir, recursive }, kind);
    } catch (err) {
      setScanError(`${t("batch.wizard.source.scanError")}: ${String(err)}`);
    } finally {
      setScanning(false);
    }
  };

  const handlePickFiles = async () => {
    if (!kind || scanning) return;
    setScanError(null);
    try {
      const paths = await pickBatchFiles(kind === "transcribe" ? "audio" : "documents");
      if (!paths || paths.length === 0) return;
      setScanning(true);
      const inspected = await inspectFiles(paths);
      const filtered = inspected.filter((f) =>
        kind === "transcribe" ? f.kind === "audio" : f.kind !== "audio",
      );
      const res: ScanResult = {
        root: "",
        files: filtered,
        skipped: [],
        totalSize: filtered.reduce((acc, f) => acc + f.size, 0),
        totalDurationSecs: filtered.reduce((acc, f) => acc + (f.durationSecs ?? 0), 0),
        totalPages: filtered.reduce((acc, f) => acc + (f.pages ?? 0), 0),
        totalWords: filtered.reduce((acc, f) => acc + (f.words ?? 0), 0),
        truncated: false,
      };
      applyScanResult(res, { paths }, kind);
    } catch (err) {
      setScanError(`${t("batch.wizard.source.scanError")}: ${String(err)}`);
    } finally {
      setScanning(false);
    }
  };

  const selectedFiles = useMemo(
    () => (scan ? scan.files.filter((f) => selectedPaths.has(f.path)) : []),
    [scan, selectedPaths],
  );

  const togglePath = (path: string) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const selectAll = () => {
    if (!scan) return;
    setSelectedPaths(new Set(scan.files.map((f) => f.path)));
  };

  const selectNone = () => {
    setSelectedPaths(new Set());
  };

  const selectOnlyNew = () => {
    if (!scan) return;
    setSelectedPaths(new Set(scan.files.filter((f) => !duplicatePaths.has(f.path)).map((f) => f.path)));
  };

  const handleStart = () => {
    if (!kind || selectedFiles.length === 0 || starting) return;
    setStarting(true);
    try {
      const job = useJobs.getState().createDraft(
        kind,
        source,
        {
          taskId: kind,
          language: kind === "translate" ? wizardSettings.language : undefined,
          transcribeStyle: kind === "transcribe" ? wizardSettings.transcribeStyle : undefined,
          autoCorrect: kind === "transcribe" ? wizardSettings.autoCorrect : false,
          model: wizardSettings.model || undefined,
          effort: wizardSettings.effort || undefined,
          autoCorrectModel:
            kind === "transcribe" && wizardSettings.autoCorrect
              ? wizardSettings.autoCorrectModel || undefined
              : undefined,
          autoCorrectEffort:
            kind === "transcribe" && wizardSettings.autoCorrect
              ? wizardSettings.autoCorrectEffort || undefined
              : undefined,
          note: wizardSettings.note.trim() || undefined,
          concurrency: wizardSettings.concurrency,
          delaySec: wizardSettings.delaySec,
          jitter: wizardSettings.jitter,
          retries: wizardSettings.retries,
          chunkWords: wizardSettings.chunkWords,
          // Explicit file selection already happened in Step 3 Review.
          skipDone: false,
        },
        selectedFiles,
        wizardSettings.title.trim() || undefined,
      );
      startJob(job.id);
      openJob(job.id);
    } finally {
      setStarting(false);
    }
  };

  const canGoNext =
    (step === 1 && !!kind) ||
    (step === 2 && !!scan && scan.files.length > 0 && !scanning) ||
    (step === 3 && selectedFiles.length > 0);

  const step4Summary = useMemo(() => {
    if (step !== 4 || !kind || selectedFiles.length === 0) return "";
    const requests = estimateJobRequests(selectedFiles, kind, {
      chunkWords: wizardSettings.chunkWords,
      autoCorrect: wizardSettings.autoCorrect,
    });
    const [minSecs, maxSecs] = estimateBatchDurationRange(selectedFiles, kind, {
      concurrency: wizardSettings.concurrency,
      delaySec: wizardSettings.delaySec,
      chunkWords: wizardSettings.chunkWords,
      autoCorrect: wizardSettings.autoCorrect,
    });
    return t("batch.wizard.settings.summaryLine", {
      files: formatCount(selectedFiles.length),
      requests: formatCount(requests),
      estimate: formatTimeRange(minSecs, maxSecs),
    });
  }, [
    step,
    kind,
    selectedFiles,
    wizardSettings.chunkWords,
    wizardSettings.autoCorrect,
    wizardSettings.concurrency,
    wizardSettings.delaySec,
    t,
  ]);

  const resolvedWizardModel = useMemo(
    () =>
      kind
        ? resolveControlledModel(kind, { model: wizardSettings.model, effort: wizardSettings.effort }, models)
        : null,
    [kind, wizardSettings.model, wizardSettings.effort, models, i18n.language],
  );

  const PrevIcon = isRtl ? ArrowRight : ArrowLeft;
  const NextIcon = isRtl ? ArrowLeft : ArrowRight;

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Top header + animated 4-step indicator */}
      <header className="shrink-0 border-b border-border bg-card/80 px-6 py-4">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-base font-bold text-foreground">{t("batch.wizard.title")}</h1>
              <p className="mt-0.5 text-xs text-muted-foreground">{t("batch.wizard.subtitle")}</p>
            </div>
            <Button variant="ghost" size="sm" className="rounded-xl text-xs" onClick={() => openBatchHome()}>
              <PrevIcon className="size-3.5" />
              {t("batch.wizard.backToChat")}
            </Button>
          </div>

          <nav aria-label={t("batch.wizard.title")} className="flex items-center gap-1.5 sm:gap-2">
            {STEP_META.map((item, idx) => {
              const isDone = step > item.id;
              const isCurrent = step === item.id;
              const clickable =
                item.id < step ||
                (item.id === 2 && !!kind) ||
                (item.id === 3 && !!scan && scan.files.length > 0) ||
                (item.id === 4 && !!scan && selectedFiles.length > 0);

              return (
                <div key={item.id} className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    disabled={!clickable}
                    onClick={() => clickable && setStep(item.id)}
                    aria-current={isCurrent ? "step" : undefined}
                    className={cn(
                      "relative flex min-w-0 flex-1 items-center gap-2 rounded-xl px-2.5 py-2 text-start transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-default",
                      isCurrent
                        ? "text-foreground"
                        : clickable
                          ? "text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
                          : "text-muted-foreground/55",
                    )}
                  >
                    {isCurrent && (
                      <motion.span
                        layoutId="wizard-active-step"
                        transition={reducedMotion ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-xl border border-primary/40 bg-primary/12"
                        aria-hidden
                      />
                    )}
                    <span
                      className={cn(
                        "relative z-10 grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold tabular-nums transition-colors",
                        isDone
                          ? "bg-success/18 text-success ring-1 ring-success/40"
                          : isCurrent
                            ? "bg-primary-solid text-primary-foreground"
                            : "border border-border/80 bg-muted text-muted-foreground",
                      )}
                    >
                      {isDone ? <Check className="size-3.5" strokeWidth={2.6} /> : fa(item.id)}
                    </span>
                    <span className="relative z-10 hidden truncate text-xs font-semibold sm:inline">
                      {t(item.key)}
                    </span>
                  </button>
                  {idx < STEP_META.length - 1 && (
                    <span
                      className={cn(
                        "hidden h-0.5 w-4 shrink-0 rounded-full transition-colors md:block",
                        step > item.id ? "bg-success/60" : "bg-border",
                      )}
                      aria-hidden
                    />
                  )}
                </div>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Step Body */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-7">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={step}
            initial={reducedMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reducedMotion ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            {step === 1 && <WizardStepKind selected={kind} onSelect={handleSelectKind} />}

            {step === 2 && kind && (
              <WizardStepSource
                kind={kind}
                recursive={recursive}
                onRecursiveChange={setRecursive}
                scanning={scanning}
                error={scanError}
                selectedRoot={source.root}
                selectedCount={scan?.files.length ?? 0}
                onPickFolder={() => void handlePickFolder()}
                onPickFiles={() => void handlePickFiles()}
              />
            )}

            {step === 3 && kind && scan && (
              <WizardStepReview
                kind={kind}
                scan={scan}
                selectedPaths={selectedPaths}
                duplicatePaths={duplicatePaths}
                chunkWords={wizardSettings.chunkWords}
                concurrency={wizardSettings.concurrency}
                delaySec={wizardSettings.delaySec}
                autoCorrect={wizardSettings.autoCorrect}
                model={wizardSettings.model}
                effort={wizardSettings.effort}
                onModelChange={({ model, effort }) => {
                  modelTouchedRef.current = true;
                  setWizardSettings((prev) => ({ ...prev, model, effort }));
                }}
                onTogglePath={togglePath}
                onSelectAll={selectAll}
                onSelectNone={selectNone}
                onSelectOnlyNew={selectOnlyNew}
                onChangeSource={() => setStep(2)}
              />
            )}

            {step === 4 && kind && (
              <WizardStepSettings
                kind={kind}
                selectedFiles={selectedFiles}
                value={wizardSettings}
                onChange={(patch) => {
                  if (patch.model !== undefined || patch.effort !== undefined) {
                    modelTouchedRef.current = true;
                  }
                  setWizardSettings((prev) => ({ ...prev, ...patch }));
                }}
                onStart={handleStart}
                starting={starting}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Sticky footer navigation (steps 1–4) */}
      <footer className="shrink-0 border-t border-border bg-card/85 px-6 py-3 backdrop-blur-xs">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3">
          <div>
            {step > 1 && (
              <Button
                variant="outline"
                size="sm"
                className="rounded-xl"
                onClick={() => setStep((s) => Math.max(1, s - 1) as WizardStep)}
              >
                <PrevIcon className="size-3.5" />
                {t("batch.wizard.prev")}
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            {step === 4 && kind && resolvedWizardModel && (
              <ModelSelect
                taskId={kind}
                value={{ model: wizardSettings.model, effort: wizardSettings.effort }}
                resolvedOverride={resolvedWizardModel}
                onChange={({ model, effort }) => {
                  modelTouchedRef.current = true;
                  setWizardSettings((prev) => ({ ...prev, model, effort }));
                }}
                variant="chip"
                side="top"
                align="end"
                triggerClassName="hidden h-7 rounded-full px-2.5 text-[0.6875rem] md:inline-flex"
              />
            )}
            {step === 4 && step4Summary && (
              <span className="hidden text-xs font-medium text-muted-foreground tabular-nums sm:inline">
                {step4Summary}
              </span>
            )}
            {step < 4 ? (
              <Button
                size="sm"
                disabled={!canGoNext}
                className="rounded-xl px-5"
                onClick={() => setStep((s) => Math.min(4, s + 1) as WizardStep)}
              >
                {t("batch.wizard.next")}
                <NextIcon className="size-3.5" />
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={starting || selectedFiles.length === 0}
                onClick={handleStart}
                className="h-9 min-w-32 rounded-xl px-5 font-bold shadow-xs"
              >
                <Play className="size-3.5 fill-current" />
                {starting ? t("batch.wizard.starting") : t("batch.wizard.start")}
              </Button>
            )}
          </div>
        </div>
      </footer>
    </main>
  );
}
