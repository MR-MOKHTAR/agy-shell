import {
  CheckCircle2,
  Clock,
  Coins,
  FileText,
  Hourglass,
  Timer,
  TriangleAlert,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Job, JobStats } from "@/lib/jobs/types";
import { fa } from "@/lib/rtl";
import { cn } from "@/lib/utils";
import { AnimatedNumber } from "./AnimatedNumber";
import { formatCount, formatElapsedCompactMs, formatElapsedMs } from "./batch-format";

const RING_SIZE = 132;
const RING_STROKE = 9;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function HeroStatTile({
  icon: Icon,
  label,
  value,
  tooltip,
  tone,
}: {
  icon: typeof CheckCircle2;
  label: string;
  value: React.ReactNode;
  tooltip?: string;
  tone?: "default" | "success" | "warning" | "destructive";
}) {
  const valueNode = (
    <div className="line-clamp-2 text-sm leading-snug font-bold text-foreground tabular-nums break-words">
      {value}
    </div>
  );

  return (
    <div className="flex min-w-0 flex-col justify-between gap-1 rounded-xl border border-border/85 bg-background px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-[0.6875rem] leading-4 text-muted-foreground">
        <Icon
          className={cn(
            "size-3.5 shrink-0",
            tone === "success"
              ? "text-success"
              : tone === "destructive"
                ? "text-destructive"
                : tone === "warning"
                  ? "text-warning"
                  : "text-primary/80",
          )}
        />
        <span className="min-w-0 break-words">{label}</span>
      </div>
      {tooltip ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <div className="inline-flex max-w-full cursor-default">{valueNode}</div>
          </TooltipTrigger>
          <TooltipContent>{tooltip}</TooltipContent>
        </Tooltip>
      ) : (
        valueNode
      )}
    </div>
  );
}

export function JobProgressHero({
  job,
  stats,
  wordsProduced,
}: {
  job: Job;
  stats: JobStats;
  wordsProduced: number;
}) {
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();

  const pct = Math.max(0, Math.min(100, stats.percent));
  const dashOffset = RING_CIRCUMFERENCE * (1 - pct / 100);
  const activeTotal = Math.max(0, stats.files.total - stats.files.skipped);
  const remaining = stats.files.pending + stats.files.running;
  const isDoneClean = job.status === "done" && stats.files.error === 0;
  const ringColorClass = isDoneClean
    ? "stroke-success"
    : stats.files.error > 0 && job.status === "done"
      ? "stroke-warning"
      : "stroke-primary";

  const hasElapsed = stats.elapsedMs > 0;
  const elapsedDisplay = hasElapsed ? (
    <bdi dir="ltr">{formatElapsedCompactMs(stats.elapsedMs)}</bdi>
  ) : (
    "—"
  );
  const elapsedTooltip = hasElapsed ? formatElapsedMs(stats.elapsedMs) : undefined;

  const isTerminal = job.status === "done" || job.status === "canceled";
  const hasEta = !isTerminal && stats.etaMs !== null;
  const etaDisplay = isTerminal ? (
    "—"
  ) : stats.etaMs === null ? (
    t("batch.job.stats.etaCalculating")
  ) : (
    <bdi dir="ltr">{formatElapsedCompactMs(stats.etaMs)}</bdi>
  );
  const etaTooltip = hasEta && stats.etaMs !== null ? formatElapsedMs(stats.etaMs) : undefined;

  return (
    <section className="@container rounded-2xl border border-border bg-card p-5 shadow-xs">
      <div className="flex flex-col items-center gap-5 @[540px]:flex-row @[540px]:items-center">
        {/* Animated circular progress ring */}
        <div className="relative grid size-[132px] shrink-0 place-items-center">
          <svg
            width={RING_SIZE}
            height={RING_SIZE}
            viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
            className="-rotate-90"
            aria-hidden
          >
            <circle
              cx={RING_SIZE / 2}
              cy={RING_SIZE / 2}
              r={RING_RADIUS}
              fill="none"
              strokeWidth={RING_STROKE}
              className="stroke-border"
            />
            <motion.circle
              cx={RING_SIZE / 2}
              cy={RING_SIZE / 2}
              r={RING_RADIUS}
              fill="none"
              strokeWidth={RING_STROKE}
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              initial={false}
              animate={{ strokeDashoffset: dashOffset }}
              transition={reducedMotion ? { duration: 0 } : { duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
              className={ringColorClass}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <div className="text-2xl font-extrabold tracking-tight text-foreground tabular-nums">
              <AnimatedNumber value={Math.round(pct)} format={(n) => t("common.percent", { value: fa(Math.round(n)) })} />
            </div>
            <div className="mt-0.5 text-[0.6875rem] font-medium text-muted-foreground tabular-nums">
              {fa(stats.files.done)} / {fa(activeTotal || stats.files.total)}
            </div>
          </div>
        </div>

        {/* Stat tiles grid: 3 columns wide, 2 columns narrower */}
        <div className="grid w-full min-w-0 flex-1 grid-cols-2 gap-2.5 @[640px]:grid-cols-3">
          <HeroStatTile
            icon={CheckCircle2}
            tone="success"
            label={t("batch.job.stats.doneOfTotal")}
            value={
              <span>
                <AnimatedNumber value={stats.files.done} />
                <span className="text-xs font-normal text-muted-foreground">
                  {" "}
                  / {formatCount(activeTotal || stats.files.total)}
                </span>
              </span>
            }
          />
          <HeroStatTile
            icon={TriangleAlert}
            tone={stats.files.error > 0 ? "destructive" : "default"}
            label={t("batch.job.stats.failed")}
            value={<AnimatedNumber value={stats.files.error} />}
          />
          <HeroStatTile
            icon={Hourglass}
            label={t("batch.job.stats.remaining")}
            value={<AnimatedNumber value={remaining} />}
          />
          <HeroStatTile
            icon={Timer}
            label={t("batch.job.stats.elapsed")}
            value={elapsedDisplay}
            tooltip={elapsedTooltip}
          />
          <HeroStatTile
            icon={Clock}
            label={t("batch.job.stats.eta")}
            value={etaDisplay}
            tooltip={etaTooltip}
          />
          <HeroStatTile
            icon={FileText}
            label={t("batch.job.stats.wordsProduced")}
            value={<AnimatedNumber value={wordsProduced} />}
          />
          <HeroStatTile
            icon={Coins}
            label={t("batch.job.stats.tokensUsed")}
            value={<AnimatedNumber value={job.totals?.usageTokens ?? 0} />}
          />
        </div>
      </div>
    </section>
  );
}
