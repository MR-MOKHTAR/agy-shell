import {
  AudioLines,
  Download,
  Ellipsis,
  FolderSync,
  Languages,
  LibraryBig,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Square,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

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
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useElementWidth } from "@/hooks/useElementWidth";
import { cancelJob, pauseJob, resumeJob, retryFailed, retryFile } from "@/lib/jobs/runner";
import { jobStats, useJobs } from "@/lib/jobs/store";
import { defaultJobRuntime } from "@/lib/jobs/types";
import { useLibrary } from "@/lib/library/store";
import { fa } from "@/lib/rtl";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";
import { ExportCollectionDialog } from "./ExportCollectionDialog";
import { JobActivityLog } from "./JobActivityLog";
import { JobPhaseCard } from "./JobPhaseCard";
import { JobProgressHero } from "./JobProgressHero";
import { JobTimeline } from "./JobTimeline";

export function JobView() {
  const { t } = useTranslation();
  const [containerRef, containerWidth] = useElementWidth(960);
  const jobs = useJobs((s) => s.jobs);
  const activeJobId = useJobs((s) => s.activeJobId);
  const runtimeMap = useJobs((s) => s.runtime);
  const patchJob = useJobs((s) => s.patchJob);
  const reorderFiles = useJobs((s) => s.reorderFiles);
  const skipFile = useJobs((s) => s.skipFile);
  const removeJob = useJobs((s) => s.removeJob);

  const libraryItems = useLibrary((s) => s.items);
  const openBatchWizard = useApp((s) => s.openBatchWizard);
  const openLibrary = useApp((s) => s.openLibrary);
  const newChat = useApp((s) => s.newChat);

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

  const isTightHeader = containerWidth < 960;
  const useOverflowMenu = containerWidth < 900;

  const hasFailures = stats.files.error > 0 || stats.items.error > 0;
  const hasSaved = !!job.collectionId;
  const canPause = job.status === "running";
  const canResume = job.status === "paused" || job.status === "draft";
  const canStop = job.status === "running" || job.status === "paused";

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
      newChat();
    }
  };

  return (
    <main ref={containerRef} className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Header: switches to two rows when space is tight, and folds secondary actions into overflow menu below 900px */}
      <header className="shrink-0 border-b border-border bg-card/80 px-5 py-3.5 sm:px-6">
        <div
          className={cn(
            "mx-auto flex w-full max-w-5xl",
            isTightHeader ? "flex-col gap-2.5" : "items-center justify-between gap-3",
          )}
        >
          {/* Row 1 (or start side when wide): icon + title + status */}
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <span className="grid size-9.5 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary">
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
            {hasSaved && (
              <Button
                variant="outline"
                size="sm"
                className="rounded-xl"
                onClick={() => openLibrary(job.collectionId)}
              >
                <LibraryBig className="size-3.5" />
                {t("batch.job.actions.openLibrary")}
              </Button>
            )}

            {useOverflowMenu ? (
              <DropdownMenu>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="outline"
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
                <DropdownMenuContent align="end" sideOffset={6} className="w-48">
                  {hasSaved && (
                    <>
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
            ) : (
              <>
                {hasSaved && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="rounded-xl"
                    onClick={() => setExportOpen(true)}
                  >
                    <Download className="size-3.5" />
                    {t("batch.job.actions.exportAll")}
                  </Button>
                )}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("batch.job.actions.deleteJob")}
                      className="size-8 rounded-xl text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      onClick={() => setDeleteConfirmOpen(true)}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t("batch.job.actions.deleteJob")}</TooltipContent>
                </Tooltip>
              </>
            )}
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
