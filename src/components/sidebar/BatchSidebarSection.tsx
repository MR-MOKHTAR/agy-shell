import {
  AudioLines,
  CheckCircle2,
  ChevronDown,
  Clock,
  Ellipsis,
  FolderOpen,
  Languages,
  Layers,
  LibraryBig,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Search,
  Square,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { formatCount, formatShortDate } from "@/components/batch/batch-format";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { isRtlLang } from "@/i18n";
import { cancelJob, pauseJob, resumeJob, retryFailed } from "@/lib/jobs/runner";
import { jobStats, useJobs } from "@/lib/jobs/store";
import type { Job, JobRuntime } from "@/lib/jobs/types";
import { fa } from "@/lib/rtl";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";

type BatchGroupKey = "running" | "paused" | "done" | "canceled";

const BATCH_GROUP_ORDER: BatchGroupKey[] = ["running", "paused", "done", "canceled"];

function groupKeyOf(job: Job): BatchGroupKey {
  if (job.status === "running") return "running";
  if (job.status === "paused" || job.status === "draft") return "paused";
  if (job.status === "done") return "done";
  return "canceled";
}

const BatchJobRow = memo(function BatchJobRow({
  job,
  runtime,
  active,
  onOpen,
  onOpenLibrary,
  onRequestStop,
  onRequestDelete,
}: {
  job: Job;
  runtime?: JobRuntime;
  active: boolean;
  onOpen: () => void;
  onOpenLibrary: (collectionId: string) => void;
  onRequestStop: (job: Job) => void;
  onRequestDelete: (job: Job) => void;
}) {
  const { t, i18n } = useTranslation();
  const patchJob = useJobs((s) => s.patchJob);

  const [renaming, setRenaming] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const canceledRef = useRef(false);

  useEffect(() => {
    if (renaming) {
      canceledRef.current = false;
      requestAnimationFrame(() => inputRef.current?.select());
    }
  }, [renaming]);

  const finishRename = (save: boolean) => {
    if (!save) {
      canceledRef.current = true;
      setRenaming(false);
      return;
    }
    if (canceledRef.current) return;
    const clean = inputRef.current?.value.trim() ?? "";
    if (clean && clean !== job.title) {
      patchJob(job.id, () => ({ title: clean }));
    }
    setRenaming(false);
  };

  const stats = jobStats(job);
  const pct = Math.round(stats.percent);
  const isRunning = job.status === "running";
  const isWaitingQuota = runtime?.phase.kind === "waiting-quota";
  const hasErrors = stats.files.error > 0 || stats.items.error > 0;
  const canPause = job.status === "running";
  const canResume = job.status === "paused" || job.status === "draft";
  const canStop = job.status === "running" || job.status === "paused";
  const KindIcon = job.kind === "transcribe" ? AudioLines : Languages;

  let statusIcon: React.ReactNode;
  if (isRunning) {
    statusIcon = (
      <span
        className="size-3 shrink-0 animate-spin rounded-full border-[1.75px] border-primary/25 border-t-primary"
        aria-hidden
      />
    );
  } else if (isWaitingQuota) {
    statusIcon = <Clock className="size-3 shrink-0 text-warning" aria-hidden />;
  } else if (job.status === "paused" || job.status === "draft") {
    statusIcon = <Pause className="size-3 shrink-0 text-warning" aria-hidden />;
  } else if (job.status === "done" && !hasErrors) {
    statusIcon = <CheckCircle2 className="size-3 shrink-0 text-success" aria-hidden />;
  } else {
    statusIcon = <TriangleAlert className="size-3 shrink-0 text-warning" aria-hidden />;
  }

  const quickAction = canPause
    ? {
        icon: Pause,
        label: t("batch.job.actions.pause"),
        onClick: () => pauseJob(job.id),
      }
    : canResume
      ? {
          icon: Play,
          label: t("batch.job.actions.resume"),
          onClick: () => resumeJob(job.id),
        }
      : hasErrors
        ? {
            icon: RotateCcw,
            label: t("sidebar.batchSection.retryFailedShort"),
            onClick: () => retryFailed(job.id),
          }
        : null;

  if (renaming) {
    return (
      <div className="flex items-center gap-2 rounded-xl bg-background/80 px-2.5 py-2 ring-2 ring-primary/40">
        <input
          ref={inputRef}
          defaultValue={job.title}
          dir="auto"
          aria-label={t("batch.job.editTitleAria")}
          className="min-w-0 flex-1 bg-transparent text-xs font-medium text-foreground outline-none"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              finishRename(true);
            } else if (e.key === "Escape") {
              e.preventDefault();
              finishRename(false);
            }
          }}
          onBlur={() => finishRename(true)}
        />
      </div>
    );
  }

  const QuickIcon = quickAction?.icon;
  const activeTotalFiles = Math.max(0, stats.files.total - stats.files.skipped);

  return (
    <div
      role="button"
      tabIndex={0}
      aria-current={active ? "page" : undefined}
      onClick={onOpen}
      onDoubleClick={() => setRenaming(true)}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenuOpen(true);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        } else if (e.key === "F2") {
          e.preventDefault();
          setRenaming(true);
        }
      }}
      className={cn(
        "group/job relative flex cursor-pointer flex-col gap-1.5 rounded-xl px-2 py-2 text-start transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        active ? "sidebar-item-active" : "text-foreground/85 hover:bg-foreground/5 hover:text-foreground",
      )}
    >
      {/* Top row: kind icon, title, status/hover actions */}
      <div className="flex items-center gap-2">
        <span
          className={cn(
            "relative grid size-7 shrink-0 place-items-center rounded-lg",
            active ? "bg-primary-solid text-primary-foreground" : "bg-muted text-muted-foreground",
          )}
        >
          <KindIcon className="size-3.5" />
          {isRunning && (
            <span className="absolute -top-0.5 -end-0.5 size-2 animate-pulse rounded-full border-[1.5px] border-card bg-primary" />
          )}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            {statusIcon}
            <span className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground" dir="auto" title={job.title}>
              {job.title}
            </span>
          </div>
          <div className="mt-0.5 flex items-center justify-between gap-2 text-[0.6875rem] text-muted-foreground tabular-nums">
            <span className="truncate">
              {t("sidebar.batchSection.filesProgress", {
                done: formatCount(stats.files.done),
                total: formatCount(activeTotalFiles || stats.files.total),
              })}
              {hasErrors ? ` • ${t("sidebar.batchSection.errorsInline", { n: fa(stats.files.error) })}` : ""}
            </span>
            <span className="shrink-0 opacity-80">{formatShortDate(job.updatedAt, i18n.language)}</span>
          </div>
        </div>

        {/* Hover quick action + overflow menu */}
        <div
          className="flex shrink-0 items-center gap-0.5"
          onClick={(e) => e.stopPropagation()}
        >
          {quickAction && QuickIcon && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={quickAction.label}
                  onClick={quickAction.onClick}
                  className="grid size-6 place-items-center rounded-md text-muted-foreground opacity-0 transition-opacity outline-none group-hover/job:opacity-100 hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <QuickIcon className="size-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top">{quickAction.label}</TooltipContent>
            </Tooltip>
          )}

          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={t("sidebar.batchSection.optionsAria")}
                className="grid size-6 place-items-center rounded-md text-muted-foreground opacity-0 transition-opacity outline-none group-hover/job:opacity-100 hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50 aria-expanded:opacity-100"
              >
                <Ellipsis className="size-3.5" />
              </button>
            </DropdownMenuTrigger>
            {menuOpen && (
              <DropdownMenuContent align="start" className="w-52" onClick={(e) => e.stopPropagation()}>
                <DropdownMenuItem onSelect={onOpen}>
                  <FolderOpen />
                  {t("sidebar.batchSection.open")}
                </DropdownMenuItem>
                {canPause && (
                  <DropdownMenuItem onSelect={() => pauseJob(job.id)}>
                    <Pause />
                    {t("batch.job.actions.pause")}
                  </DropdownMenuItem>
                )}
                {canResume && (
                  <DropdownMenuItem onSelect={() => resumeJob(job.id)}>
                    <Play />
                    {t("batch.job.actions.resume")}
                  </DropdownMenuItem>
                )}
                {canStop && (
                  <DropdownMenuItem onSelect={() => onRequestStop(job)}>
                    <Square />
                    {t("batch.job.actions.stop")}
                  </DropdownMenuItem>
                )}
                {hasErrors && (
                  <DropdownMenuItem onSelect={() => retryFailed(job.id)}>
                    <RotateCcw />
                    {t("batch.job.actions.retryFailed", {
                      n: fa(Math.max(stats.files.error, stats.items.error)),
                    })}
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setRenaming(true)}>
                  <Pencil />
                  {t("sidebar.session.rename")}
                  <Kbd dir="ltr" className="ms-auto bg-transparent">
                    F2
                  </Kbd>
                </DropdownMenuItem>
                {job.collectionId && (
                  <DropdownMenuItem onSelect={() => onOpenLibrary(job.collectionId!)}>
                    <LibraryBig />
                    {t("batch.job.actions.openLibrary")}
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => onRequestDelete(job)}>
                  <Trash2 />
                  {t("batch.job.actions.deleteJob")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            )}
          </DropdownMenu>
        </div>
      </div>

      {/* Thin progress bar + percent */}
      <div className="flex items-center gap-2 ps-9">
        <div className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-foreground/10">
          <div
            className={cn(
              "h-full rounded-full transition-[width] duration-300",
              job.status === "done" && !hasErrors
                ? "bg-success"
                : job.status === "canceled" || hasErrors
                  ? "bg-warning"
                  : "bg-primary",
            )}
            style={{ width: `${Math.max(isRunning ? 4 : 0, Math.min(100, pct))}%` }}
          />
        </div>
        <span className="shrink-0 text-[0.625rem] text-muted-foreground tabular-nums">
          {t("common.percent", { value: fa(pct) })}
        </span>
      </div>
    </div>
  );
});

export function BatchSidebarSection({ onNavigate }: { onNavigate?: () => void }) {
  const { t, i18n } = useTranslation();
  const isRtl = isRtlLang(i18n.language);

  const jobs = useJobs((s) => s.jobs);
  const jobRuntime = useJobs((s) => s.runtime);
  const activeJobId = useJobs((s) => s.activeJobId);
  const removeJob = useJobs((s) => s.removeJob);

  const mainView = useApp((s) => s.mainView);
  const openJob = useApp((s) => s.openJob);
  const openLibrary = useApp((s) => s.openLibrary);
  const openBatchWizard = useApp((s) => s.openBatchWizard);

  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [stoppingJob, setStoppingJob] = useState<Job | null>(null);
  const [deletingJob, setDeletingJob] = useState<Job | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return jobs;
    return jobs.filter((j) => {
      if (j.title.toLowerCase().includes(q)) return true;
      if ((j.source.root ?? "").toLowerCase().includes(q)) return true;
      return j.files.some((f) => f.name.toLowerCase().includes(q));
    });
  }, [jobs, query]);

  const groups = useMemo(() => {
    const map = new Map<BatchGroupKey, Job[]>();
    for (const j of [...filtered].sort((a, b) => b.updatedAt - a.updatedAt)) {
      const k = groupKeyOf(j);
      const list = map.get(k);
      if (list) list.push(j);
      else map.set(k, [j]);
    }
    return BATCH_GROUP_ORDER.filter((k) => map.has(k)).map((k) => ({
      key: k,
      label: t(`sidebar.batchSection.groups.${k}`),
      items: map.get(k)!,
    }));
  }, [filtered, t]);

  const handleConfirmDelete = async () => {
    if (!deletingJob) return;
    const target = deletingJob;
    if (target.status === "running") {
      cancelJob(target.id);
    }
    await removeJob(target.id);
    setDeletingJob(null);
    if (mainView === "job" && useJobs.getState().jobs.length === 0) {
      openBatchWizard();
    }
  };

  return (
    <>
      {jobs.length > 0 && (
        <div className="shrink-0 px-3 pb-2">
          <label className="flex h-8.5 min-w-0 items-center gap-2 rounded-xl border border-input bg-background px-2.5 text-muted-foreground focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40">
            <Search className="size-3.5 shrink-0" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("sidebar.batchSection.searchPlaceholder")}
              dir="auto"
              onKeyDown={(e) => {
                if (e.key === "Escape" && query) {
                  e.preventDefault();
                  setQuery("");
                }
              }}
              className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
            />
            {query && (
              <button
                type="button"
                aria-label={t("sidebar.clearSearch")}
                onClick={() => setQuery("")}
                className="rounded p-0.5 hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            )}
          </label>
        </div>
      )}

      <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-2" aria-label={t("sidebar.tabs.batch")}>
        {jobs.length === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center px-4 text-center text-muted-foreground/80">
            <Layers className="mb-2 size-8 stroke-1 opacity-40" />
            <p className="text-xs font-medium">{t("sidebar.batchSection.emptyTitle")}</p>
            <p className="mt-1 text-[0.6875rem] leading-5 text-muted-foreground/70">
              {t("sidebar.batchSection.emptyHint")}
            </p>
          </div>
        ) : groups.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-muted-foreground">
            {t("sidebar.batchSection.noMatches")}
          </p>
        ) : (
          groups.map((grp) => {
            const isCollapsed = !!collapsed[grp.key];
            return (
              <section key={grp.key} className="mb-2.5">
                <div className="flex items-center gap-1 px-2 pt-1.5 pb-1">
                  <button
                    type="button"
                    onClick={() => setCollapsed((c) => ({ ...c, [grp.key]: !c[grp.key] }))}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-start text-[0.6875rem] font-bold text-muted-foreground/80 hover:text-foreground"
                  >
                    <ChevronDown
                      className={cn(
                        "size-3 shrink-0 transition-transform",
                        isCollapsed && (isRtl ? "rotate-90" : "-rotate-90"),
                      )}
                    />
                    <span className="truncate">{grp.label}</span>
                    <span className="text-[0.625rem] font-normal text-muted-foreground/60 tabular-nums">
                      {fa(grp.items.length)}
                    </span>
                  </button>
                </div>

                {!isCollapsed && (
                  <div className="flex flex-col gap-0.5">
                    {grp.items.map((job) => (
                      <BatchJobRow
                        key={job.id}
                        job={job}
                        runtime={jobRuntime[job.id]}
                        active={mainView === "job" && activeJobId === job.id}
                        onOpen={() => {
                          openJob(job.id);
                          onNavigate?.();
                        }}
                        onOpenLibrary={(colId) => {
                          openLibrary(colId);
                          onNavigate?.();
                        }}
                        onRequestStop={(target) => setStoppingJob(target)}
                        onRequestDelete={(target) => setDeletingJob(target)}
                      />
                    ))}
                  </div>
                )}
              </section>
            );
          })
        )}
      </nav>

      {jobs.length > 0 && (
        <div className="flex shrink-0 items-center justify-between border-t border-border/50 px-3.5 py-2.5 text-[0.6875rem] text-muted-foreground tabular-nums">
          <span>{t("sidebar.batchSection.jobCount", { count: jobs.length, n: fa(jobs.length) })}</span>
        </div>
      )}

      {/* Stop confirmation */}
      <AlertDialog
        open={!!stoppingJob}
        onOpenChange={(open) => {
          if (!open) setStoppingJob(null);
        }}
      >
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
                if (stoppingJob) cancelJob(stoppingJob.id);
                setStoppingJob(null);
              }}
            >
              {t("batch.job.stopDialog.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete confirmation (library kept) */}
      <AlertDialog
        open={!!deletingJob}
        onOpenChange={(open) => {
          if (!open) setDeletingJob(null);
        }}
      >
        <AlertDialogContent className="surface-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("batch.job.deleteDialog.title", { title: deletingJob?.title ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>{t("batch.job.deleteDialog.description")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void handleConfirmDelete()}>
              {t("batch.job.deleteDialog.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
