import {
  Clock,
  Download,
  LibraryBig,
  Loader2,
  Pause,
  Play,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import type { Chore, ItemStep, Job, JobRuntime, JobStats } from "@/lib/jobs/types";
import { fa } from "@/lib/rtl";
import { cn } from "@/lib/utils";
import { formatClockTime, formatCount, formatElapsedMs, isLatinName } from "./batch-format";

function SelfDrawingCheck({ className }: { className?: string }) {
  const reducedMotion = useReducedMotion();
  return (
    <svg viewBox="0 0 16 16" fill="none" className={cn("size-3.5", className)} aria-hidden>
      <motion.path
        d="M3.2 8.4L6.5 11.6L12.8 4.6"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={reducedMotion ? { pathLength: 1 } : { pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: reducedMotion ? 0 : 0.28, ease: "easeOut" }}
      />
    </svg>
  );
}

function StepChecklist({ steps, now }: { steps: ItemStep[]; now: number }) {
  const { t } = useTranslation();

  return (
    <ol className="grid grid-cols-2 gap-2 sm:grid-cols-5">
      {steps.map((step, idx) => {
        const nextAt = steps[idx + 1]?.at;
        let secLabel = "";
        if (step.at) {
          const endTs = step.state === "active" ? now : nextAt;
          if (endTs && endTs >= step.at) {
            const secs = Math.max(0.1, (endTs - step.at) / 1000);
            secLabel = t("units.shortSec", { n: fa(secs < 10 ? secs.toFixed(1) : Math.round(secs)) });
          }
        }

        return (
          <li
            key={step.key}
            className={cn(
              "flex items-center gap-2 rounded-xl border px-2.5 py-2 text-xs transition-colors",
              step.state === "active"
                ? "border-primary/40 bg-primary/8 text-foreground"
                : step.state === "done"
                  ? "border-success/25 bg-success/6 text-foreground/90"
                  : step.state === "error"
                    ? "border-destructive/35 bg-destructive/8 text-destructive"
                    : "border-border/60 bg-background/50 text-muted-foreground",
            )}
          >
            <span className="grid size-5 shrink-0 place-items-center">
              {step.state === "done" && (
                <span className="grid size-5 place-items-center rounded-full bg-success/15 text-success">
                  <SelfDrawingCheck />
                </span>
              )}
              {step.state === "active" && (
                <span className="size-4 animate-spin rounded-full border-2 border-primary/25 border-t-primary" />
              )}
              {step.state === "error" && (
                <span className="grid size-5 place-items-center rounded-full bg-destructive/15 text-destructive">
                  <X className="size-3" />
                </span>
              )}
              {step.state === "pending" && <span className="size-2 rounded-full bg-muted-foreground/35" />}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">{t(`jobs.steps.${step.key}`)}</div>
              {secLabel && (
                <div className="text-[0.625rem] text-muted-foreground tabular-nums">{secLabel}</div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function RestingPhaseView({ until, chores, totalDelaySec }: { until: number; chores: Chore[]; totalDelaySec: number }) {
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(id);
  }, []);

  const remainingMs = Math.max(0, until - now);
  const remainingSecs = Math.ceil(remainingMs / 1000);
  const totalMs = Math.max(1000, totalDelaySec * 1000);
  const progress = Math.max(0, Math.min(1, 1 - remainingMs / totalMs));

  const size = 58;
  const r = 24;
  const circ = 2 * Math.PI * r;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-4">
        <div className="relative grid size-[58px] shrink-0 place-items-center">
          <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden>
            <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={4.5} className="stroke-muted" />
            <motion.circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              strokeWidth={4.5}
              strokeLinecap="round"
              strokeDasharray={circ}
              animate={{ strokeDashoffset: circ * (1 - progress) }}
              transition={reducedMotion ? { duration: 0 } : { duration: 0.25, ease: "linear" }}
              className="stroke-primary"
            />
          </svg>
          <span className="absolute text-xs font-bold text-foreground tabular-nums">{fa(remainingSecs)}</span>
        </div>

        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-bold text-foreground">
            {t("batch.job.phase.restingTitle", { seconds: fa(remainingSecs) })}
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{t("batch.job.phase.restingHint")}</p>
        </div>
      </div>

      <ul className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-5">
        {chores.map((chore) => (
          <li
            key={chore.key}
            className={cn(
              "flex items-center gap-2 rounded-xl border px-2.5 py-2 text-xs transition-colors",
              chore.state === "done"
                ? "border-success/25 bg-success/6 text-foreground/90"
                : chore.state === "active"
                  ? "border-primary/35 bg-primary/8 text-foreground"
                  : "border-border/60 bg-background/50 text-muted-foreground",
            )}
          >
            <span className="grid size-4 shrink-0 place-items-center">
              {chore.state === "done" && <SelfDrawingCheck className="text-success" />}
              {chore.state === "active" && (
                <span className="size-3 animate-spin rounded-full border-2 border-primary/25 border-t-primary" />
              )}
              {chore.state === "pending" && <span className="size-1.5 rounded-full bg-muted-foreground/35" />}
            </span>
            <span className="truncate font-medium">{t(`jobs.chores.${chore.key}`)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DonePhaseView({
  job,
  stats,
  wordsProduced,
  onOpenLibrary,
  onExportAll,
}: {
  job: Job;
  stats: JobStats;
  wordsProduced: number;
  onOpenLibrary: () => void;
  onExportAll: () => void;
}) {
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();
  const hasErrors = stats.files.error > 0;

  return (
    <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
      <div className="flex items-center gap-4">
        <div className="relative grid size-12 shrink-0 place-items-center">
          {!reducedMotion && (
            <motion.span
              initial={{ scale: 0.7, opacity: 0.65 }}
              animate={{ scale: 1.55, opacity: 0 }}
              transition={{ duration: 0.75, ease: "easeOut" }}
              className={cn(
                "absolute inset-0 rounded-full border-2",
                hasErrors ? "border-warning" : "border-success",
              )}
              aria-hidden
            />
          )}
          <motion.span
            initial={reducedMotion ? false : { scale: 0.8 }}
            animate={{ scale: 1 }}
            transition={{ type: "spring", stiffness: 360, damping: 22 }}
            className={cn(
              "grid size-12 place-items-center rounded-2xl",
              hasErrors ? "bg-warning/15 text-warning" : "bg-success/15 text-success",
            )}
          >
            <SelfDrawingCheck className="size-6" />
          </motion.span>
        </div>

        <div className="min-w-0">
          <h3 className="text-base font-bold text-foreground">
            {hasErrors
              ? t("batch.job.phase.doneWithErrorsTitle", { error: fa(stats.files.error) })
              : t("batch.job.phase.doneTitle")}
          </h3>
          <p className="mt-0.5 text-xs leading-5 text-muted-foreground tabular-nums">
            {t("batch.job.phase.doneSummary", {
              done: formatCount(stats.files.done),
              words: formatCount(wordsProduced),
              elapsed: formatElapsedMs(stats.elapsedMs),
            })}
          </p>
        </div>
      </div>

      {job.collectionId && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button size="sm" className="rounded-xl" onClick={onOpenLibrary}>
            <LibraryBig className="size-3.5" />
            {t("batch.job.actions.openLibrary")}
          </Button>
          <Button size="sm" variant="outline" className="rounded-xl" onClick={onExportAll}>
            <Download className="size-3.5" />
            {t("batch.job.actions.exportAll")}
          </Button>
        </div>
      )}
    </div>
  );
}

export function JobPhaseCard({
  job,
  runtime,
  stats,
  wordsProduced,
  now,
  onResume,
  onOpenLibrary,
  onExportAll,
}: {
  job: Job;
  runtime: JobRuntime;
  stats: JobStats;
  wordsProduced: number;
  now: number;
  onResume: () => void;
  onOpenLibrary: () => void;
  onExportAll: () => void;
}) {
  const { t, i18n } = useTranslation();
  const reducedMotion = useReducedMotion();

  const runningItems = useMemo(() => job.items.filter((it) => it.status === "running"), [job.items]);
  const primaryItem = runningItems[0];
  const primaryFile = primaryItem ? job.files.find((f) => f.id === primaryItem.fileId) : undefined;
  const previewRaw = primaryItem ? runtime.livePreview[primaryItem.id] ?? "" : "";
  const previewLines = useMemo(() => {
    if (!previewRaw.trim()) return [];
    return previewRaw
      .split(/\r?\n/)
      .map((l) => l.trimEnd())
      .filter((l) => l.length > 0)
      .slice(-6);
  }, [previewRaw]);

  // Determine the card mode key for smooth animated swaps
  const cardMode = useMemo(() => {
    if (job.status === "done") return "done";
    if (job.status === "canceled") return "canceled";
    if (runtime.phase.kind === "waiting-quota") return "waiting-quota";
    if (job.status === "paused") return "paused";
    if (runtime.phase.kind === "resting") return "resting";
    if (runtime.phase.kind === "preparing") return "preparing";
    if (runtime.phase.kind === "finishing") return "finishing";
    if (primaryItem) return "working";
    return "preparing";
  }, [job.status, runtime.phase.kind, primaryItem]);

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card p-5 shadow-xs">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={cardMode}
          initial={reducedMotion ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
          transition={{ duration: reducedMotion ? 0 : 0.2, ease: [0.22, 1, 0.36, 1] }}
        >
          {cardMode === "working" && primaryItem && primaryFile && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary">
                    <Sparkles className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-bold text-foreground" title={primaryFile.name}>
                      <Trans
                        i18nKey="batch.job.phase.workingTitle"
                        values={{ name: primaryFile.name }}
                        components={{ file: <bdi dir={isLatinName(primaryFile.name) ? "ltr" : "auto"} /> }}
                      />
                    </h3>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
                      {primaryItem.count > 1 && (
                        <span>
                          {t("batch.job.phase.workingPart", {
                            index: fa(primaryItem.index + 1),
                            total: fa(primaryItem.count),
                          })}
                        </span>
                      )}
                      {runningItems.length > 1 && (
                        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[0.6875rem] font-medium text-primary">
                          {t("batch.job.phase.workingOtherActive", { n: fa(runningItems.length - 1) })}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <StepChecklist steps={primaryItem.steps} now={now} />

              {previewLines.length > 0 && (
                <div className="relative overflow-hidden rounded-xl border border-border/70 bg-background/75 p-3.5">
                  <div className="mb-1.5 text-[0.6875rem] font-semibold text-muted-foreground">
                    {t("batch.job.phase.livePreviewLabel")}
                  </div>
                  <div className="relative max-h-36 overflow-hidden text-xs leading-6 text-foreground/90" dir="auto">
                    {previewLines.map((line, i) => (
                      <motion.p
                        key={`${i}-${line.slice(0, 18)}`}
                        initial={reducedMotion ? false : { opacity: 0.35 }}
                        animate={{ opacity: 1 }}
                        transition={{ duration: 0.25 }}
                        className="truncate"
                      >
                        {line}
                      </motion.p>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {cardMode === "resting" && runtime.phase.kind === "resting" && (
            <RestingPhaseView
              until={runtime.phase.until}
              chores={runtime.phase.chores}
              totalDelaySec={job.options.delaySec}
            />
          )}

          {cardMode === "waiting-quota" && runtime.phase.kind === "waiting-quota" && (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-warning/15 text-warning">
                  <Clock className="size-5" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-foreground">{t("batch.job.phase.quotaTitle")}</h3>
                  <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                    {runtime.phase.until
                      ? t("batch.job.phase.quotaResumeAt", {
                          time: formatClockTime(runtime.phase.until, i18n.language),
                        })
                      : t("batch.job.phase.quotaResumeManual")}
                  </p>
                </div>
              </div>
              <Button size="sm" className="rounded-xl" onClick={onResume}>
                <Play className="size-3.5 fill-current" />
                {t("batch.job.phase.resumeNow")}
              </Button>
            </div>
          )}

          {cardMode === "preparing" && (
            <div className="flex items-center gap-3.5">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary">
                <Loader2 className="size-5 animate-spin" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-foreground">{t("batch.job.phase.preparingTitle")}</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">{t("batch.job.phase.preparingHint")}</p>
              </div>
            </div>
          )}

          {cardMode === "finishing" && (
            <div className="flex items-center gap-3.5">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-success/12 text-success">
                <Loader2 className="size-5 animate-spin" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-foreground">{t("batch.job.phase.finishingTitle")}</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">{t("batch.job.phase.finishingHint")}</p>
              </div>
            </div>
          )}

          {cardMode === "done" && (
            <DonePhaseView
              job={job}
              stats={stats}
              wordsProduced={wordsProduced}
              onOpenLibrary={onOpenLibrary}
              onExportAll={onExportAll}
            />
          )}

          {cardMode === "paused" && (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-warning/15 text-warning">
                  <Pause className="size-5" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-foreground">{t("batch.job.phase.pausedTitle")}</h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">{t("batch.job.phase.pausedHint")}</p>
                </div>
              </div>
              <Button size="sm" className="rounded-xl" onClick={onResume}>
                <Play className="size-3.5 fill-current" />
                {t("batch.job.actions.resume")}
              </Button>
            </div>
          )}

          {cardMode === "canceled" && (
            <div className="flex items-center gap-3.5">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
                <Square className="size-4" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-foreground">{t("batch.job.phase.canceledTitle")}</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">{t("batch.job.phase.canceledHint")}</p>
              </div>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </section>
  );
}
