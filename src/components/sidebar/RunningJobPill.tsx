import { Clock } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { jobStats } from "@/lib/jobs/store";
import type { Job, JobRuntime } from "@/lib/jobs/types";
import { fa } from "@/lib/rtl";
import { cn } from "@/lib/utils";

/**
 * Compact footer card shown when a batch job is running while the user is browsing
 * another sidebar section (Chats or Library). Clicking jumps straight to the running job.
 */
export function RunningJobPill({
  job,
  runtime,
  onOpen,
}: {
  job: Job;
  runtime?: JobRuntime;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();
  const isResting = runtime?.phase.kind === "resting";
  const restingUntil = runtime?.phase.kind === "resting" ? runtime.phase.until : undefined;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!isResting) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isResting]);

  const stats = jobStats(job, now);
  const pct = Math.round(stats.percent);
  const restSecs = restingUntil ? Math.max(1, Math.ceil((restingUntil - now) / 1000)) : null;

  return (
    <div className="shrink-0 border-t border-border/60 p-3">
      <button
        type="button"
        onClick={onOpen}
        aria-label={t("sidebar.jobsSection.runningTooltip", { title: job.title })}
        className="flex w-full flex-col gap-2 rounded-[0.5rem] border border-border/80 bg-muted/50 p-3 text-start transition-colors outline-none hover:border-border hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <div className="flex items-center gap-2">
          {isResting ? (
            <Clock className="size-3.5 shrink-0 text-warning" aria-hidden />
          ) : (
            <span
              className={cn(
                "size-3.5 shrink-0 rounded-full border-2 border-primary/25 border-t-primary",
                !reducedMotion && "animate-spin",
              )}
              aria-hidden
            />
          )}
          <span className="min-w-0 flex-1 truncate text-sm font-medium leading-tight text-foreground" dir="auto">
            {job.title}
          </span>
          <span className="shrink-0 text-xs font-medium text-muted-foreground tabular-nums">
            {t("common.percent", { value: fa(pct) })}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-foreground/10">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300"
              style={{ width: `${Math.max(4, Math.min(100, pct))}%` }}
            />
          </div>
          {isResting && restSecs !== null && (
            <span className="shrink-0 text-xs text-warning tabular-nums">
              {t("sidebar.runningPill.resting", { n: fa(restSecs) })}
            </span>
          )}
        </div>
      </button>
    </div>
  );
}
