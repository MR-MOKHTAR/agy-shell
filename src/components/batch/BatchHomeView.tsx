import {
  AudioLines,
  BookOpenCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Cpu,
  FolderSync,
  Languages,
  Layers,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { isRtlLang } from "@/i18n";
import { jobStats, useJobs } from "@/lib/jobs/store";
import type { Job, JobKind, JobRuntime } from "@/lib/jobs/types";
import { resolveJobModel } from "@/lib/models";
import { fa } from "@/lib/rtl";
import { useApp, type BatchWizardPreset } from "@/lib/store";
import { cn } from "@/lib/utils";
import { formatCount, formatElapsedCompactMs, formatShortDate } from "./batch-format";

const RECENT_LIMIT = 5;

function statusRank(status: Job["status"]): number {
  if (status === "running") return 0;
  if (status === "paused" || status === "draft") return 1;
  if (status === "done") return 2;
  return 3;
}

const QUICK_START_CARDS = [
  {
    id: "transcribe",
    kind: "transcribe" as JobKind,
    preset: { autoCorrect: false } as BatchWizardPreset,
    icon: AudioLines,
    titleKey: "batch.wizard.kind.transcribeTitle",
    descKey: "batch.home.cards.transcribeShort",
    formatsKey: "batch.wizard.kind.transcribeFormats",
    accent: "bg-primary/12 text-primary",
  },
  {
    id: "transcribe-correct",
    kind: "transcribe" as JobKind,
    preset: { autoCorrect: true } as BatchWizardPreset,
    icon: BookOpenCheck,
    titleKey: "batch.home.cards.transcribeCorrectTitle",
    descKey: "batch.home.cards.transcribeCorrectDesc",
    formatsKey: "batch.home.cards.transcribeCorrectTag",
    accent: "bg-warning/14 text-warning",
  },
  {
    id: "translate",
    kind: "translate" as JobKind,
    preset: undefined as BatchWizardPreset | undefined,
    icon: Languages,
    titleKey: "batch.wizard.kind.translateTitle",
    descKey: "batch.home.cards.translateShort",
    formatsKey: "batch.wizard.kind.translateFormats",
    accent: "bg-success/12 text-success",
  },
] as const;

function BatchJobListRow({
  job,
  runtime,
  isRtl,
  reducedMotion,
  onOpen,
}: {
  job: Job;
  runtime?: JobRuntime;
  isRtl: boolean;
  reducedMotion: boolean | null;
  onOpen: () => void;
}) {
  const { t, i18n } = useTranslation();
  const tasks = useApp((s) => s.tasks);
  const settings = useApp((s) => s.settings);
  const models = useAgyStatus((s) => s.models);

  const stats = useMemo(() => jobStats(job), [job]);
  const pct = Math.round(stats.percent);
  const activeTotalFiles = Math.max(0, stats.files.total - stats.files.skipped);
  const hasErrors = stats.files.error > 0 || stats.items.error > 0;

  const statusKey =
    runtime?.phase.kind === "waiting-quota"
      ? "waiting-quota"
      : job.status === "running" && runtime?.phase.kind === "resting"
        ? "resting"
        : job.status;

  const statusPillClass =
    statusKey === "done"
      ? hasErrors
        ? "border-warning/40 bg-warning/12 text-warning"
        : "border-success/35 bg-success/12 text-success"
      : statusKey === "running"
        ? "border-primary/40 bg-primary/12 text-primary"
        : statusKey === "resting" || statusKey === "paused" || statusKey === "waiting-quota"
          ? "border-warning/40 bg-warning/12 text-warning"
          : "border-border bg-muted text-muted-foreground";

  const resolvedModel = useMemo(() => {
    const task = tasks.find((tk) => tk.id === job.options.taskId);
    return resolveJobModel(task, settings, models, {
      model: job.options.model,
      effort: job.options.effort,
    });
  }, [job.options.taskId, job.options.model, job.options.effort, tasks, settings, models, i18n.language]);

  const KindIcon = job.kind === "transcribe" ? AudioLines : Languages;
  const ChevronEnd = isRtl ? ChevronLeft : ChevronRight;
  const isRunning = job.status === "running";

  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex w-full items-center gap-3.5 rounded-xl border border-border/75 bg-background/60 px-4 py-3 text-start transition-colors outline-none hover:border-primary/45 hover:bg-card hover:shadow-2xs focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {/* Kind icon */}
      <span
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-xl",
          job.kind === "transcribe" ? "bg-primary/12 text-primary" : "bg-success/12 text-success",
        )}
        aria-hidden
      >
        <KindIcon className="size-4.5" />
      </span>

      {/* Start: title + status + progress bar */}
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 truncate text-sm font-semibold text-foreground" dir="auto" title={job.title}>
            {job.title}
          </span>
          <Badge variant="outline" className={cn("h-5 shrink-0 gap-1 rounded-full px-2 text-[0.6875rem]", statusPillClass)}>
            {isRunning && (
              <span
                className={cn("size-1.5 rounded-full bg-current", !reducedMotion && "animate-pulse")}
                aria-hidden
              />
            )}
            {t(`batch.job.status.${statusKey}`)}
          </Badge>
          {resolvedModel && (
            <span className="hidden items-center gap-1 rounded-full border border-border/70 bg-muted/40 px-2 py-0.5 text-[0.6875rem] text-muted-foreground md:inline-flex">
              {resolvedModel.source === "auto" ? (
                <Sparkles className="size-2.5 shrink-0 text-primary" />
              ) : (
                <Cpu className="size-2.5 shrink-0" />
              )}
              <bdi dir="ltr" className="max-w-32 truncate">
                {resolvedModel.displayFamily}
              </bdi>
            </span>
          )}
        </div>

        {/* Thin progress bar + inline file/date stats */}
        <div className="flex items-center gap-3">
          <div className="h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-muted sm:w-32">
            <div
              className={cn(
                "h-full rounded-full transition-[width] duration-300",
                statusKey === "done" && !hasErrors
                  ? "bg-success"
                  : isRunning
                    ? "bg-primary"
                    : "bg-warning",
              )}
              style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
            />
          </div>
          <span className="text-xs text-muted-foreground tabular-nums">
            {t("common.percent", { value: fa(pct) })}
            {" · "}
            {t("sidebar.batchSection.filesProgress", {
              done: fa(stats.files.done),
              total: fa(activeTotalFiles),
            })}
            {stats.elapsedMs > 0 && (
              <>
                {" · "}
                <bdi dir="ltr">{formatElapsedCompactMs(stats.elapsedMs)}</bdi>
              </>
            )}
          </span>
        </div>
      </div>

      {/* End: date + chevron */}
      <div className="flex shrink-0 items-center gap-2.5">
        <span className="hidden text-xs text-muted-foreground tabular-nums sm:inline">
          {formatShortDate(job.updatedAt, i18n.language)}
        </span>
        <ChevronEnd className="size-4 text-muted-foreground/70 transition-transform group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5 group-hover:text-foreground" />
      </div>
    </button>
  );
}

export function BatchHomeView() {
  const { t, i18n } = useTranslation();
  const isRtl = isRtlLang(i18n.language);
  const reducedMotion = useReducedMotion();

  const jobs = useJobs((s) => s.jobs);
  const runtimeMap = useJobs((s) => s.runtime);
  const openBatchWizard = useApp((s) => s.openBatchWizard);
  const openJob = useApp((s) => s.openJob);

  const [showAll, setShowAll] = useState(false);
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | JobKind>("all");

  const sortedJobs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return jobs
      .filter((job) => {
        if (kindFilter !== "all" && job.kind !== kindFilter) return false;
        if (q && !job.title.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        const rankDiff = statusRank(a.status) - statusRank(b.status);
        if (rankDiff !== 0) return rankDiff;
        return b.updatedAt - a.updatedAt;
      });
  }, [jobs, query, kindFilter]);

  const hasFilters = query.trim().length > 0 || kindFilter !== "all";
  const visibleJobs = showAll || hasFilters ? sortedJobs : sortedJobs.slice(0, RECENT_LIMIT);
  const hiddenCount = Math.max(0, sortedJobs.length - RECENT_LIMIT);

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
          {/* Top unified card containing the new batch job workflow cards */}
          <section className="rounded-2xl border border-border bg-card p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span
                  className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary"
                  aria-hidden
                >
                  <FolderSync className="size-5" />
                </span>
                <div>
                  <h1 className="text-base font-bold text-foreground">{t("batch.home.newJobTitle")}</h1>
                  <p className="mt-0.5 text-xs text-muted-foreground">{t("batch.home.newJobSubtitle")}</p>
                </div>
              </div>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {QUICK_START_CARDS.map((card) => {
                const Icon = card.icon;
                return (
                  <motion.button
                    key={card.id}
                    type="button"
                    whileHover={reducedMotion ? undefined : { y: -2 }}
                    whileTap={reducedMotion ? undefined : { scale: 0.99 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                    onClick={() => openBatchWizard(card.kind, undefined, card.preset)}
                    className="group flex flex-col items-start gap-3 rounded-xl border border-border/80 bg-background/70 p-4 text-start transition-colors outline-none hover:border-primary/45 hover:bg-background hover:shadow-2xs focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className={cn("grid size-10 place-items-center rounded-xl", card.accent)}>
                        <Icon className="size-5" />
                      </span>
                      <span className="inline-flex rounded-full border border-border/75 bg-card px-2 py-0.5 text-[0.6875rem] font-medium text-muted-foreground">
                        {t(card.formatsKey)}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <div className="text-sm font-bold text-foreground transition-colors group-hover:text-primary">
                        {t(card.titleKey)}
                      </div>
                      <p className="text-xs leading-5 text-muted-foreground">{t(card.descKey)}</p>
                    </div>
                  </motion.button>
                );
              })}
            </div>
          </section>

          {/* Recent batch jobs section */}
          <section className="rounded-2xl border border-border bg-card p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Layers className="size-4.5 text-muted-foreground" aria-hidden />
                <h2 className="text-sm font-bold text-foreground">{t("batch.home.recentTitle")}</h2>
                {jobs.length > 0 && (
                  <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
                    {formatCount(jobs.length)}
                  </span>
                )}
              </div>

              {jobs.length > RECENT_LIMIT && !hasFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowAll((v) => !v)}
                  className="h-8 gap-1.5 rounded-xl text-xs text-primary hover:bg-primary/10 hover:text-primary"
                >
                  {showAll ? (
                    <>
                      <span>{t("batch.home.showLess")}</span>
                      <ChevronUp className="size-3.5" />
                    </>
                  ) : (
                    <>
                      <span>{t("batch.home.viewAll", { n: formatCount(jobs.length) })}</span>
                      <ChevronDown className="size-3.5" />
                    </>
                  )}
                </Button>
              )}
            </div>

            {/* Inline search + kind filter when expanded or when there are multiple jobs */}
            {jobs.length > 0 && (showAll || jobs.length > RECENT_LIMIT || hasFilters) && (
              <div className="mt-3.5 flex flex-wrap items-center gap-2">
                <div className="relative min-w-48 flex-1">
                  <Search
                    className="pointer-events-none absolute top-1/2 start-3 size-3.5 -translate-y-1/2 text-muted-foreground"
                    aria-hidden
                  />
                  <input
                    type="text"
                    value={query}
                    dir="auto"
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t("sidebar.batchSection.searchPlaceholder")}
                    className="h-8.5 w-full rounded-xl border border-border/80 bg-background ps-8.5 pe-8 text-xs text-foreground placeholder:text-muted-foreground/75 outline-none transition-colors focus:border-primary/50 focus:ring-2 focus:ring-ring/30"
                  />
                  {query && (
                    <button
                      type="button"
                      aria-label={t("sidebar.clearSearch")}
                      onClick={() => setQuery("")}
                      className="absolute top-1/2 end-2 grid size-5 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-foreground/8 hover:text-foreground"
                    >
                      <X className="size-3" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1 rounded-xl border border-border/75 bg-background/70 p-0.5">
                  {(["all", "transcribe", "translate"] as const).map((k) => {
                    const active = kindFilter === k;
                    const labelKey =
                      k === "all"
                        ? "sidebar.batchSection.filterAll"
                        : k === "transcribe"
                          ? "sidebar.batchSection.filterTranscribe"
                          : "sidebar.batchSection.filterTranslate";
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setKindFilter(k)}
                        className={cn(
                          "rounded-lg px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                          active
                            ? "bg-primary/14 text-primary"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {t(labelKey)}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Job list or empty states */}
            <div className="mt-4">
              {jobs.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-background/40 px-4 py-10 text-center">
                  <p className="text-sm font-medium text-foreground">{t("sidebar.batchSection.emptyTitle")}</p>
                  <p className="mt-1 max-w-md text-xs leading-5 text-muted-foreground">
                    {t("batch.home.emptyHint")}
                  </p>
                </div>
              ) : visibleJobs.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-background/40 px-4 py-8 text-center">
                  <p className="text-xs text-muted-foreground">{t("sidebar.batchSection.noMatches")}</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setQuery("");
                      setKindFilter("all");
                    }}
                    className="mt-3 h-8 rounded-xl text-xs"
                  >
                    {t("sidebar.resetFilters")}
                  </Button>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {visibleJobs.map((job) => (
                    <BatchJobListRow
                      key={job.id}
                      job={job}
                      runtime={runtimeMap[job.id]}
                      isRtl={isRtl}
                      reducedMotion={reducedMotion}
                      onOpen={() => openJob(job.id)}
                    />
                  ))}
                </div>
              )}

              {/* Bottom "View all" button when truncated */}
              {!showAll && !hasFilters && hiddenCount > 0 && (
                <div className="mt-3 flex justify-center">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowAll(true)}
                    className="h-8.5 gap-1.5 rounded-xl px-4 text-xs"
                  >
                    <span>{t("batch.home.viewAllMore", { n: formatCount(hiddenCount) })}</span>
                    <ChevronDown className="size-3.5" />
                  </Button>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
