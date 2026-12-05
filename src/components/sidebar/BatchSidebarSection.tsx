import {
  ArrowDownWideNarrow,
  AudioLines,
  Check,
  Ellipsis,
  FolderOpen,
  Languages,
  Layers,
  LibraryBig,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { useReducedMotion } from "motion/react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { formatCount } from "@/components/batch/batch-format";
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
import type { Job, JobKind, JobRuntime } from "@/lib/jobs/types";
import { fa } from "@/lib/rtl";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";
import { SidebarGroupHeader } from "./SidebarGroupHeader";
import { SidebarSectionHeader } from "./SidebarSectionHeader";

type BatchGroupKey = "running" | "paused" | "done" | "canceled";
type BatchKindFilter = "all" | JobKind;
type BatchSort = "newest" | "name";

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
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();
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
  const activeTotalFiles = Math.max(0, stats.files.total - stats.files.skipped);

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
      <div className="flex h-12 items-center rounded-[0.5rem] bg-background px-2.5 ring-2 ring-ring/40">
        <input
          ref={inputRef}
          defaultValue={job.title}
          dir="auto"
          aria-label={t("batch.job.editTitleAria")}
          className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none"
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
        "group/job relative flex h-12 cursor-pointer flex-col justify-center gap-1 rounded-[0.5rem] px-2.5 text-start transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        active
          ? "bg-accent text-accent-foreground"
          : "text-foreground/85 hover:bg-foreground/[0.05] hover:text-foreground",
      )}
    >
      {/* Line 1: subtle status dot/spinner + title + hover actions */}
      <div className="flex items-center gap-2">
        {isRunning ? (
          <span
            className={cn(
              "size-3 shrink-0 rounded-full border-[1.5px] border-primary/25 border-t-primary",
              !reducedMotion && "animate-spin",
            )}
            aria-hidden
          />
        ) : (
          <span
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              isWaitingQuota || job.status === "paused" || job.status === "draft"
                ? "bg-warning"
                : job.status === "done" && !hasErrors
                  ? "bg-success"
                  : "bg-warning",
            )}
            aria-hidden
          />
        )}

        <span
          className={cn("min-w-0 flex-1 truncate text-sm leading-tight", active ? "font-medium" : "font-normal")}
          dir="auto"
          title={job.title}
        >
          {job.title}
        </span>

        <div className="flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()}>
          {quickAction && QuickIcon && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={quickAction.label}
                  onClick={quickAction.onClick}
                  className="grid size-6 place-items-center rounded-[0.5rem] text-muted-foreground opacity-0 transition-opacity outline-none group-hover/job:opacity-100 hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50"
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
                className="grid size-6 place-items-center rounded-[0.5rem] text-muted-foreground opacity-0 transition-opacity outline-none group-hover/job:opacity-100 hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50 aria-expanded:opacity-100"
              >
                <Ellipsis className="size-4" />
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

      {/* Line 2: thin progress bar + compact muted meta (percent, files) */}
      <div className="flex items-center gap-2">
        <div className="h-1 min-w-10 flex-1 overflow-hidden rounded-full bg-foreground/10">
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
        <span className="shrink-0 truncate text-xs leading-tight text-muted-foreground tabular-nums">
          {t("common.percent", { value: fa(pct) })}
          {" · "}
          {t("sidebar.batchSection.filesProgress", {
            done: formatCount(stats.files.done),
            total: formatCount(activeTotalFiles || stats.files.total),
          })}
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
  const openBatchHome = useApp((s) => s.openBatchHome);
  const openBatchWizard = useApp((s) => s.openBatchWizard);

  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [kindFilter, setKindFilter] = useState<BatchKindFilter>("all");
  const [sort, setSort] = useState<BatchSort>("newest");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [stoppingJob, setStoppingJob] = useState<Job | null>(null);
  const [deletingJob, setDeletingJob] = useState<Job | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return jobs.filter((j) => {
      if (kindFilter !== "all" && j.kind !== kindFilter) return false;
      if (!q) return true;
      if (j.title.toLowerCase().includes(q)) return true;
      if ((j.source.root ?? "").toLowerCase().includes(q)) return true;
      return j.files.some((f) => f.name.toLowerCase().includes(q));
    });
  }, [jobs, query, kindFilter]);

  const groups = useMemo(() => {
    const locale = i18n.language || "fa";
    const sorted = [...filtered].sort((a, b) => {
      if (sort === "name") {
        return a.title.localeCompare(b.title, locale, { numeric: true, sensitivity: "base" });
      }
      return b.updatedAt - a.updatedAt;
    });
    const map = new Map<BatchGroupKey, Job[]>();
    for (const j of sorted) {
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
  }, [filtered, sort, i18n.language, t]);

  const handleConfirmDelete = async () => {
    if (!deletingJob) return;
    const target = deletingJob;
    if (target.status === "running") {
      cancelJob(target.id);
    }
    await removeJob(target.id);
    setDeletingJob(null);
    if (mainView === "job" && useJobs.getState().jobs.length === 0) {
      openBatchHome();
    }
  };

  const hasCustomFilter = kindFilter !== "all" || sort !== "newest";

  const clearFilters = () => {
    setQuery("");
    setSearchOpen(false);
    setKindFilter("all");
    setSort("newest");
  };

  const menuContent =
    jobs.length > 0 ? (
      <>
        <div className="px-2 py-1 text-xs font-medium text-muted-foreground">
          {t("sidebar.batchSection.filterHeading")}
        </div>
        <DropdownMenuItem onSelect={() => setKindFilter("all")}>
          <Layers />
          <span className="flex-1 truncate">{t("sidebar.batchSection.filterAll")}</span>
          {kindFilter === "all" && <Check className="ms-auto size-3.5 text-primary" />}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setKindFilter("transcribe")}>
          <AudioLines />
          <span className="flex-1 truncate">{t("sidebar.batchSection.filterTranscribe")}</span>
          {kindFilter === "transcribe" && <Check className="ms-auto size-3.5 text-primary" />}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setKindFilter("translate")}>
          <Languages />
          <span className="flex-1 truncate">{t("sidebar.batchSection.filterTranslate")}</span>
          {kindFilter === "translate" && <Check className="ms-auto size-3.5 text-primary" />}
        </DropdownMenuItem>

        <DropdownMenuSeparator />
        <div className="px-2 py-1 text-xs font-medium text-muted-foreground">
          {t("sidebar.batchSection.sortHeading")}
        </div>
        <DropdownMenuItem onSelect={() => setSort("newest")}>
          <ArrowDownWideNarrow />
          <span className="flex-1 truncate">{t("sidebar.batchSection.sortNewest")}</span>
          {sort === "newest" && <Check className="ms-auto size-3.5 text-primary" />}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setSort("name")}>
          <ArrowDownWideNarrow />
          <span className="flex-1 truncate">{t("sidebar.batchSection.sortName")}</span>
          {sort === "name" && <Check className="ms-auto size-3.5 text-primary" />}
        </DropdownMenuItem>
      </>
    ) : undefined;

  const activeBanner =
    kindFilter !== "all" ? (
      <div className="flex items-center justify-between gap-2 rounded-[0.5rem] bg-accent px-2.5 py-1 text-xs text-accent-foreground">
        <span className="truncate font-medium">
          {kindFilter === "transcribe"
            ? t("sidebar.batchSection.filterTranscribe")
            : t("sidebar.batchSection.filterTranslate")}
        </span>
        <button
          type="button"
          aria-label={t("sidebar.resetFilters")}
          onClick={() => setKindFilter("all")}
          className="grid size-5 place-items-center rounded text-muted-foreground hover:bg-foreground/8 hover:text-foreground"
        >
          <X className="size-3" />
        </button>
      </div>
    ) : undefined;

  return (
    <>
      <SidebarSectionHeader
        title={t("sidebar.sectionHeaders.batch")}
        query={query}
        searchOpen={searchOpen}
        searchPlaceholder={t("sidebar.batchSection.searchPlaceholder")}
        showSearch={jobs.length > 0}
        hasActiveMenuFilter={hasCustomFilter}
        menuContent={menuContent}
        activeBanner={activeBanner}
        onQueryChange={setQuery}
        onSearchOpenChange={setSearchOpen}
      />

      <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-3" aria-label={t("sidebar.tabs.batch")}>
        {jobs.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-3 py-6 text-center">
            <p className="text-xs text-muted-foreground">{t("sidebar.batchSection.emptyTitle")}</p>
            <button
              type="button"
              onClick={() => {
                openBatchWizard();
                onNavigate?.();
              }}
              className="text-xs font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              {t("sidebar.newBatch")}
            </button>
          </div>
        ) : groups.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-3 py-6 text-center">
            <p className="text-xs text-muted-foreground">{t("sidebar.batchSection.noMatches")}</p>
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              {t("sidebar.resetFilters")}
            </button>
          </div>
        ) : (
          groups.map((grp) => {
            const isCollapsed = !!collapsed[grp.key];
            return (
              <section key={grp.key} className="mt-2">
                <SidebarGroupHeader
                  label={grp.label}
                  collapsed={isCollapsed}
                  isRtl={isRtl}
                  onToggle={() => setCollapsed((c) => ({ ...c, [grp.key]: !c[grp.key] }))}
                />

                {!isCollapsed && (
                  <div className="flex flex-col gap-1">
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
