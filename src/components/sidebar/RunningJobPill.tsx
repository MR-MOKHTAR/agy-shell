import { Clock } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { jobStats } from "@/lib/jobs/store";
import type { Job, JobRuntime } from "@/lib/jobs/types";
import { fa } from "@/lib/rtl";

/**
 * Slim bottom pill shown when a batch job is running/resting while the user is browsing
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
    <div className="shrink-0 border-t border-border/60 p-2">
      <button
        type="button"
        onClick={onOpen}
        aria-label={t("sidebar.jobsSection.runningTooltip", { title: job.title })}
        className="group flex w-full flex-col gap-1.5 rounded-xl border border-primary/30 bg-primary/8 px-2.5 py-2 text-start transition-colors outline-none hover:border-primary/50 hover:bg-primary/12 focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <div className="flex items-center gap-2">
          {isResting ? (
            <Clock className="size-3.5 shrink-0 text-warning" aria-hidden />
          ) : (
            <span
              className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-primary/25 border-t-primary"
              aria-hidden
            />
          )}
          <span className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground" dir="auto">
            {job.title}
          </span>
          <span className="shrink-0 text-[0.625rem] font-semibold text-primary tabular-nums">
            {t("common.percent", { value: fa(pct) })}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-primary/18">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300"
              style={{ width: `${Math.max(4, Math.min(100, pct))}%` }}
            />
          </div>
          {isResting && restSecs !== null && (
            <span className="shrink-0 text-[0.625rem] font-medium text-warning tabular-nums">
              {t("sidebar.runningPill.resting", { n: fa(restSecs) })}
            </span>
          )}
        </div>
      </button>
    </div>
  );
}
