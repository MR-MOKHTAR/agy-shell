import {
  ArrowLeft,
  ArrowRight,
  AudioLines,
  ChevronDown,
  Cpu,
  Download,
  Ellipsis,
  FolderSync,
  Languages,
  LibraryBig,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { ModelSelect, type ModelValue } from "@/components/ModelSelect";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { useElementWidth } from "@/hooks/useElementWidth";
import { isRtlLang } from "@/i18n";
import { cancelJob, pauseJob, resumeJob, retryFailed, retryFile } from "@/lib/jobs/runner";
import { jobStats, useJobs } from "@/lib/jobs/store";
import { defaultJobRuntime } from "@/lib/jobs/types";
import { useLibrary } from "@/lib/library/store";
import { formatResolvedModelLabel, resolveControlledModel, resolveJobModel } from "@/lib/models";
import { fa } from "@/lib/rtl";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";
import { ExportCollectionDialog } from "./ExportCollectionDialog";
import { JobActivityLog } from "./JobActivityLog";
import { JobPhaseCard } from "./JobPhaseCard";
import { JobProgressHero } from "./JobProgressHero";
import { JobTimeline } from "./JobTimeline";

export function JobView() {
  const { t, i18n } = useTranslation();
  const [containerRef, containerWidth] = useElementWidth(960);
  const jobs = useJobs((s) => s.jobs);
  const activeJobId = useJobs((s) => s.activeJobId);
  const runtimeMap = useJobs((s) => s.runtime);
  const patchJob = useJobs((s) => s.patchJob);
  const appendLog = useJobs((s) => s.appendLog);
  const reorderFiles = useJobs((s) => s.reorderFiles);
  const skipFile = useJobs((s) => s.skipFile);
  const removeJob = useJobs((s) => s.removeJob);

  const libraryItems = useLibrary((s) => s.items);
  const settings = useApp((s) => s.settings);
  const tasks = useApp((s) => s.tasks);
  const models = useAgyStatus((s) => s.models);
  const openBatchHome = useApp((s) => s.openBatchHome);
  const openBatchWizard = useApp((s) => s.openBatchWizard);
  const openLibrary = useApp((s) => s.openLibrary);
  const isRtl = isRtlLang(i18n.language);
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;

  const job = useMemo(
    () => jobs.find((j) => j.id === activeJobId) ?? jobs[0] ?? null,
    [jobs, activeJobId],
  );
  const runtime = (job && runtimeMap[job.id]) || defaultJobRuntime();

  const [now, setNow] = useState(() => Date.now());
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [stopConfirmOpen, setStopConfirmOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [modelPopoverOpen, setModelPopoverOpen] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const titleCanceledRef = useRef(false);

  // Tick every second while the job is actively running to update elapsed time smoothly.
  const isRunning = job?.status === "running";
  useEffect(() => {
    if (!isRunning) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isRunning]);

  useEffect(() => {
    if (editingTitle) {
      titleCanceledRef.current = false;
      requestAnimationFrame(() => titleInputRef.current?.select());
    }
  }, [editingTitle]);

  const stats = useMemo(() => (job ? jobStats(job, now) : null), [job, now]);

  const resolvedModel = useMemo(() => {
    if (!job) return null;
    const task = tasks.find((tk) => tk.id === job.options.taskId);
    return resolveJobModel(task, settings, models, {
      model: job.options.model,
      effort: job.options.effort,
    });
  }, [job, tasks, settings.model, settings.effort, models, i18n.language]);

  const wordsProduced = useMemo(() => {
    if (!job) return 0;
    let sum = 0;
    for (const it of job.items) {
      if (it.outputWords) sum += it.outputWords;
    }
    if (sum > 0) return sum;
    if (job.collectionId) {
      return libraryItems
        .filter((li) => li.collectionId === job.collectionId)
        .reduce((acc, li) => acc + li.words, 0);
    }
    return 0;
  }, [job, libraryItems]);

  if (!job || !stats) {
    return (
      <main ref={containerRef} className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-6">
        <div className="flex max-w-md flex-col items-center text-center">
          <div className="mb-4 grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary">
            <FolderSync className="size-7" />
          </div>
          <h1 className="text-lg font-bold text-foreground">{t("batch.job.emptyTitle")}</h1>
          <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{t("batch.job.emptyHint")}</p>
          <Button className="mt-5 rounded-xl" onClick={() => openBatchWizard()}>
            <FolderSync className="size-4" />
            {t("batch.job.startNewBatch")}
          </Button>
        </div>
      </main>
    );
  }

  const KindIcon = job.kind === "transcribe" ? AudioLines : Languages;
  const statusKey =
    runtime.phase.kind === "waiting-quota"
      ? "waiting-quota"
      : job.status === "running" && runtime.phase.kind === "resting"
        ? "resting"
        : job.status;

  const statusPillClass =
    statusKey === "done"
      ? "border-success/35 bg-success/12 text-success"
      : statusKey === "running"
        ? "border-primary/40 bg-primary/12 text-primary"
        : statusKey === "resting" || statusKey === "paused" || statusKey === "waiting-quota"
          ? "border-warning/40 bg-warning/12 text-warning"
          : "border-border bg-muted text-muted-foreground";

  const isTightHeader = containerWidth < 720;

  const hasFailures = stats.files.error > 0 || stats.items.error > 0;
  const hasSaved = !!job.collectionId;
  const canPause = job.status === "running";
  const canResume = job.status === "paused" || job.status === "draft";
  const canStop = job.status === "running" || job.status === "paused";
  const canChangeModel =
    job.status === "paused" || job.status === "draft" || job.status === "running" || hasFailures;
  const hasAutoCorrect = job.kind === "transcribe" && !!job.options.autoCorrect;

  const handleModelChange = (next: ModelValue) => {
    const nextModel = next.model.trim() || undefined;
    const nextEffort = next.effort.trim() || undefined;
    if (nextModel === job.options.model && nextEffort === job.options.effort) return;

    patchJob(job.id, (j) => ({
      options: {
        ...j.options,
        model: nextModel,
        effort: nextEffort,
      },
    }));

    const task = tasks.find((tk) => tk.id === job.options.taskId);
    const nextResolved = nextModel
      ? resolveControlledModel(job.kind, next, models)
      : resolveJobModel(task, settings, models);
    const label = formatResolvedModelLabel(nextResolved);
    appendLog(job.id, "info", "jobs.log.modelChanged", { model: label });
    toast.success(t("batch.job.model.changedToast", { model: label }));
    if (!(job.kind === "transcribe" && job.options.autoCorrect)) {
      setModelPopoverOpen(false);
    }
  };

  const handleAutoCorrectModelChange = (next: ModelValue) => {
    const nextModel = next.model.trim() || undefined;
    const nextEffort = next.effort.trim() || undefined;
    if (nextModel === job.options.autoCorrectModel && nextEffort === job.options.autoCorrectEffort) return;

    patchJob(job.id, (j) => ({
      options: {
        ...j.options,
        autoCorrectModel: nextModel,
        autoCorrectEffort: nextEffort,
      },
    }));

    const correctTask = tasks.find((tk) => tk.id === "correct");
    const nextResolved = nextModel
      ? resolveControlledModel("correct", next, models)
      : resolveJobModel(correctTask, settings, models);
    const label = formatResolvedModelLabel(nextResolved);
    appendLog(job.id, "info", "jobs.log.autoCorrectModelChanged", { model: label });
    toast.success(t("batch.job.model.changedToast", { model: label }));
  };

  const commitTitle = (save: boolean) => {
    if (!save) {
      titleCanceledRef.current = true;
      setEditingTitle(false);
      return;
    }
    if (titleCanceledRef.current) return;
    const clean = titleDraft.trim();
    if (clean && clean !== job.title) {
      patchJob(job.id, () => ({ title: clean }));
    }
    setEditingTitle(false);
  };

  const handleDeleteJob = async () => {
    const id = job.id;
    if (job.status === "running") {
      cancelJob(id);
    }
    await removeJob(id);
    setDeleteConfirmOpen(false);
    if (useJobs.getState().jobs.length === 0) {
      openBatchHome();
    }
  };

  return (
    <main ref={containerRef} className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Header: primary controls visible (Pause/Resume, Stop, Retry failed), secondary actions tucked in «…» */}
      <header className="shrink-0 border-b border-border bg-card/80 px-5 py-3.5 sm:px-6">
        <div
          className={cn(
            "mx-auto flex w-full max-w-5xl",
            isTightHeader ? "flex-col gap-2.5" : "items-center justify-between gap-3",
          )}
        >
          {/* Row 1 (or start side when wide): back + icon + title + status */}
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={t("batch.job.backToBatch")}
                  onClick={() => openBatchHome()}
                  className="h-8.5 shrink-0 gap-1.5 rounded-xl px-2.5 text-xs text-muted-foreground hover:text-foreground"
                >
                  <BackIcon className="size-4" />
                  <span className="hidden sm:inline">{t("batch.job.backToBatch")}</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{t("batch.job.backToBatch")}</TooltipContent>
            </Tooltip>

            <span className="h-5 w-px shrink-0 bg-border/80" aria-hidden />

            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary">
              <KindIcon className="size-4.5" />
            </span>

            <div className="flex min-w-0 flex-1 items-center gap-2">
              {editingTitle ? (
                <input
                  ref={titleInputRef}
                  value={titleDraft}
                  dir="auto"
                  aria-label={t("batch.job.editTitleAria")}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitTitle(true);
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      commitTitle(false);
                    }
                  }}
                  onBlur={() => commitTitle(true)}
                  className="h-8 min-w-0 flex-1 max-w-md rounded-lg border border-primary/50 bg-background px-2.5 text-sm font-bold text-foreground outline-none ring-2 ring-primary/20"
                />
              ) : (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => {
                        setTitleDraft(job.title);
                        setEditingTitle(true);
                      }}
                      aria-label={t("batch.job.editTitleAria")}
                      className="group inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-lg px-1 py-0.5 text-start outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring/50"
                    >
                      <h1 className="min-w-0 truncate text-base font-bold text-foreground" dir="auto">
                        {job.title}
                      </h1>
                      <Pencil className="size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" align="start" className="max-w-md break-words" dir="auto">
                    {job.title}
                  </TooltipContent>
                </Tooltip>
              )}

              <Badge
                variant="outline"
                className={cn("h-6 shrink-0 gap-1.5 rounded-full px-2.5 text-xs", statusPillClass)}
              >
                {statusKey === "running" && (
                  <span className="size-1.5 animate-pulse rounded-full bg-current" aria-hidden />
                )}
                {t(`batch.job.status.${statusKey}`)}
              </Badge>

              {resolvedModel &&
                (canChangeModel ? (
                  hasAutoCorrect ? (
                    <Popover open={modelPopoverOpen} onOpenChange={setModelPopoverOpen}>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          title={t("batch.job.model.changeTooltip")}
                          aria-label={t("batch.job.model.changeAria")}
                          className="inline-flex h-6 max-w-52 shrink-0 items-center gap-1 rounded-full border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors outline-none hover:border-primary/45 hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50"
                        >
                          {resolvedModel.source === "auto" ? (
                            <Sparkles className="size-3 shrink-0 text-primary" />
                          ) : (
                            <Cpu className="size-3 shrink-0 text-muted-foreground" />
                          )}
                          <bdi dir="ltr" className="truncate">
                            {resolvedModel.displayFamily}
                          </bdi>
                          {resolvedModel.displayEffort && (
                            <>
                              <span className="opacity-50" aria-hidden>
                                ·
                              </span>
                              <span className="shrink-0 text-muted-foreground">{resolvedModel.displayEffort}</span>
                            </>
                          )}
                          <ChevronDown className="size-3 shrink-0 opacity-60" />
                        </button>
                      </PopoverTrigger>
                      <PopoverContent
                        align="start"
                        sideOffset={8}
                        className="w-80 space-y-3 p-3.5"
                        onPointerDownOutside={(e) => {
                          if ((e.target as HTMLElement | null)?.closest('[data-slot^="dropdown-menu"]')) {
                            e.preventDefault();
                          }
                        }}
                        onFocusOutside={(e) => {
                          if ((e.target as HTMLElement | null)?.closest('[data-slot^="dropdown-menu"]')) {
                            e.preventDefault();
                          }
                        }}
                        onInteractOutside={(e) => {
                          if ((e.target as HTMLElement | null)?.closest('[data-slot^="dropdown-menu"]')) {
                            e.preventDefault();
                          }
                        }}
                      >
                        <div>
                          <div className="text-xs font-bold text-foreground">{t("batch.job.model.popoverTitle")}</div>
                          <p className="mt-0.5 text-[0.6875rem] leading-5 text-muted-foreground">
                            {t("batch.job.model.popoverHint")}
                          </p>
                        </div>
                        <ModelSelect
                          taskId={job.kind}
                          value={{
                            model: job.options.model ?? "",
                            effort: job.options.effort ?? "",
                          }}
                          onChange={handleModelChange}
                          variant="field"
                          side="bottom"
                          align="start"
                          modal={false}
                        />
                        <div className="space-y-1.5 border-t border-border/70 pt-2.5">
                          <Label className="text-[0.6875rem] font-semibold text-muted-foreground">
                            {t("batch.wizard.settings.autoCorrectModelLabel")}
                          </Label>
                          <ModelSelect
                            taskId="correct"
                            value={{
                              model: job.options.autoCorrectModel ?? "",
                              effort: job.options.autoCorrectEffort ?? "",
                            }}
                            onChange={handleAutoCorrectModelChange}
                            variant="field"
                            side="bottom"
                            align="start"
                            modal={false}
                          />
                        </div>
                      </PopoverContent>
                    </Popover>
                  ) : (
                    <ModelSelect
                      taskId={job.kind}
                      value={{
                        model: job.options.model ?? "",
                        effort: job.options.effort ?? "",
                      }}
                      resolvedOverride={resolvedModel}
                      onChange={handleModelChange}
                      variant="chip"
                      side="bottom"
                      align="start"
                      ariaLabel={t("batch.job.model.changeAria")}
                      tooltip={
                        <div>
                          <div className="font-medium">{t("batch.job.model.changeTooltip")}</div>
                          <div className="mt-0.5 text-[0.6875rem] opacity-85">{t("batch.job.model.popoverHint")}</div>
                        </div>
                      }
                      triggerClassName="h-6 max-w-52 rounded-full px-2.5 text-xs"
                    />
                  )
                ) : (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Badge
                        variant="outline"
                        className="h-6 max-w-48 shrink-0 gap-1 rounded-full border-border bg-background/80 px-2.5 text-xs font-medium text-foreground/90"
                      >
                        {resolvedModel.source === "auto" ? (
                          <Sparkles className="size-3 shrink-0 text-primary" />
                        ) : (
                          <Cpu className="size-3 shrink-0 text-muted-foreground" />
                        )}
                        <bdi dir="ltr" className="truncate">
                          {resolvedModel.displayFamily}
                        </bdi>
                        {resolvedModel.displayEffort && (
                          <>
                            <span className="opacity-50" aria-hidden>
                              ·
                            </span>
                            <span className="shrink-0 text-muted-foreground">{resolvedModel.displayEffort}</span>
                          </>
                        )}
                      </Badge>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className="max-w-xs">
                      <div className="font-medium">{formatResolvedModelLabel(resolvedModel)}</div>
                    </TooltipContent>
                  </Tooltip>
                ))}
            </div>
          </div>

          {/* Row 2 (when tight) or end side (when wide): actions toolbar */}
          <div
            className={cn(
              "flex flex-wrap items-center gap-1.5",
              isTightHeader ? "w-full justify-end" : "shrink-0",
            )}
          >
            {canPause && (
              <Button variant="outline" size="sm" className="rounded-xl" onClick={() => pauseJob(job.id)}>
                <Pause className="size-3.5" />
                {t("batch.job.actions.pause")}
              </Button>
            )}
            {canResume && (
              <Button size="sm" className="rounded-xl" onClick={() => resumeJob(job.id)}>
                <Play className="size-3.5 fill-current" />
                {t("batch.job.actions.resume")}
              </Button>
            )}
            {canStop && (
              <Button
                variant="outline"
                size="sm"
                className="rounded-xl text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => setStopConfirmOpen(true)}
              >
                <Square className="size-3.5" />
                {t("batch.job.actions.stop")}
              </Button>
            )}
            {hasFailures && (
              <Button
                variant="outline"
                size="sm"
                className="rounded-xl"
                onClick={() => retryFailed(job.id)}
              >
                <RotateCcw className="size-3.5" />
                {t("batch.job.actions.retryFailed", { n: fa(Math.max(stats.files.error, stats.items.error)) })}
              </Button>
            )}

            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("batch.job.actions.moreActions")}
                      className="size-8 rounded-xl text-muted-foreground hover:text-foreground"
                    >
                      <Ellipsis className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent>{t("batch.job.actions.moreActions")}</TooltipContent>
              </Tooltip>
              <DropdownMenuContent align="end" sideOffset={6} className="w-52">
                {hasSaved && (
                  <>
                    <DropdownMenuItem onSelect={() => openLibrary(job.collectionId)}>
                      <LibraryBig />
                      {t("batch.job.actions.openLibrary")}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setExportOpen(true)}>
                      <Download />
                      {t("batch.job.actions.exportAll")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                )}
                <DropdownMenuItem variant="destructive" onSelect={() => setDeleteConfirmOpen(true)}>
                  <Trash2 />
                  {t("batch.job.actions.deleteJob")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      {/* Main scrollable content */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
          <JobProgressHero job={job} stats={stats} wordsProduced={wordsProduced} />

          <JobPhaseCard
            job={job}
            runtime={runtime}
            stats={stats}
            wordsProduced={wordsProduced}
            now={now}
            onResume={() => resumeJob(job.id)}
            onOpenLibrary={() => openLibrary(job.collectionId)}
            onExportAll={() => setExportOpen(true)}
          />

          <JobTimeline
            job={job}
            scrollContainerRef={scrollRef}
            onMoveFile={(from, to) => reorderFiles(job.id, from, to)}
            onSkipFile={(fileId) => skipFile(job.id, fileId)}
            onRetryFile={(fileId) => retryFile(job.id, fileId)}
          />

          <JobActivityLog entries={job.log} />
        </div>
      </div>

      {/* Stop job confirmation */}
      <AlertDialog open={stopConfirmOpen} onOpenChange={setStopConfirmOpen}>
        <AlertDialogContent className="surface-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("batch.job.stopDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("batch.job.stopDialog.description")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                cancelJob(job.id);
                setStopConfirmOpen(false);
              }}
            >
              {t("batch.job.stopDialog.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete job confirmation */}
      <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <AlertDialogContent className="surface-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("batch.job.deleteDialog.title", { title: job.title })}</AlertDialogTitle>
            <AlertDialogDescription>{t("batch.job.deleteDialog.description")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void handleDeleteJob()}>
              {t("batch.job.deleteDialog.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Export all dialog */}
      <ExportCollectionDialog
        collectionId={job.collectionId ?? null}
        open={exportOpen}
        onOpenChange={setExportOpen}
      />
    </main>
  );
}
