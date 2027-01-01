import { AudioLines, CircleCheck, Hourglass, PenLine, RefreshCw, Timer, Upload, Wrench, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { SttProgressText } from "@/components/chat/SttProgressText";
import { Progress } from "@/components/ui/progress";
import { fa, formatSeconds } from "@/lib/rtl";
import type { SttProgress } from "@/lib/stt/types";
import { cn } from "@/lib/utils";

/** Seconds since `since`, or left until `until`, kept up to date. */
function Clock({ since, until }: { since?: number; until?: number }) {
  useTranslation();
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const ms = until !== undefined ? until - Date.now() : Date.now() - (since ?? Date.now());
  return <>{formatSeconds(Math.max(0, until !== undefined ? Math.ceil(ms / 1000) : Math.floor(ms / 1000)))}</>;
}

/** The icon of a stage, and its known amount when it has one. */
function stageOf(p: SttProgress, writing: boolean): { icon: LucideIcon; percent?: number } {
  switch (p.stage) {
    case "prepare":
      return { icon: AudioLines };
    case "upload":
      return { icon: Upload, percent: p.percent };
    case "reuse":
      return { icon: Upload };
    case "transcribe":
      return { icon: writing ? PenLine : Hourglass };
    case "retry":
      return { icon: RefreshCw };
    case "wait":
      return { icon: Timer };
    case "local":
      return { icon: PenLine, percent: p.percent };
    case "live":
      if (p.state === "retrying" || p.state === "rotating") return { icon: RefreshCw };
      if (p.state === "connecting") return { icon: Hourglass };
      return { icon: PenLine, percent: p.mic || p.state !== "listening" ? undefined : p.percent };
  }
}

/**
 * What a running answer is doing, as one plain line outside the answer card: an icon, a short
 * sentence and a single detail (a bar for a known amount, a countdown while it waits, the
 * elapsed time otherwise). The line changes with each step and goes away with the run.
 */
export function RunStatus({
  startedAt,
  writing,
  progress,
  tool,
  className,
}: {
  startedAt: number;
  /** The answer's text has begun to arrive. */
  writing: boolean;
  /** Speech-to-text runs only; without it the line is about agy. */
  progress?: SttProgress;
  /** The tool agy is using. */
  tool?: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const usesTool = !progress && !writing && !!tool;
  const { icon: Icon, percent } = progress
    ? stageOf(progress, writing)
    : { icon: writing ? PenLine : usesTool ? Wrench : Hourglass, percent: undefined };
  // A new step fades in; a change inside a step (percent, seconds) does not.
  const step = progress ? `${progress.stage}-${writing}` : usesTool ? `tool-${tool}` : `agy-${writing}`;

  return (
    <div className={cn("flex min-h-8 items-center gap-2 text-sm", className)}>
      <div key={step} className="msg-in flex min-w-0 items-center gap-2">
        <Icon className="size-4 shrink-0 text-primary motion-safe:animate-pulse" aria-hidden />
        {/* Only the sentence is announced: the clock and the percent would speak every second. */}
        <span role="status" className="shimmer-text min-w-0">
          {progress ? (
            <bdi>
              <SttProgressText p={progress} writing={writing} />
            </bdi>
          ) : writing ? (
            t("chat.assistant.writingResponse")
          ) : usesTool ? (
            <>
              {t("chat.assistant.usingToolPrefix")} <bdi dir="ltr">{tool}</bdi>…
            </>
          ) : (
            t("chat.assistant.agyProcessing")
          )}
        </span>
      </div>
      {percent !== undefined && (
        <Progress
          value={percent}
          aria-label={t(progress?.stage === "upload" ? "stt.progress.uploadAria" : "stt.progress.transcribeAria")}
          className="h-1 w-24 shrink-0 sm:w-32"
        />
      )}
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
        {percent !== undefined ? (
          t("common.percent", { value: fa(percent) })
        ) : progress?.stage === "wait" ? (
          <Clock until={progress.until} />
        ) : (
          <Clock since={startedAt} />
        )}
      </span>
    </div>
  );
}

/** How long the tick of a finished answer stays. */
const DONE_MS = 2500;

/** True for a moment after a run that was seen running ends well; not for answers that were already there. */
export function useJustDone(live: boolean, ok: boolean): boolean {
  const wasLive = useRef(live);
  const [done, setDone] = useState(false);
  useEffect(() => {
    const ended = wasLive.current && !live;
    wasLive.current = live;
    setDone(ended && ok);
  }, [live, ok]);
  useEffect(() => {
    if (!done) return;
    const id = setTimeout(() => setDone(false), DONE_MS);
    return () => clearTimeout(id);
  }, [done]);
  return done;
}

/** The tick a finished answer shows for a moment in place of its status line. */
export function RunDone({ className }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <span role="status" className={cn("msg-in flex items-center gap-1 text-xs text-success", className)}>
      <CircleCheck className="size-4" aria-hidden />
      {t("chat.assistant.done")}
    </span>
  );
}

const NOTE_TONES = {
  muted: { icon: "text-muted-foreground", title: "text-muted-foreground" },
  warning: { icon: "text-warning", title: "text-foreground" },
  destructive: { icon: "text-destructive", title: "font-medium text-destructive" },
};

/**
 * How a run ended when it did not simply finish (an error, a stop, missing text, no speech):
 * plain text where the status line was. `title` is one short sentence with the buttons after
 * it; with `children`, which explain it, the buttons come under them.
 */
export function RunNote({
  icon,
  tone = "muted",
  title,
  children,
  actions,
  className,
}: {
  icon: ReactNode;
  tone?: keyof typeof NOTE_TONES;
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  const buttons = actions && <div className="flex flex-wrap items-center gap-1">{actions}</div>;
  return (
    <div className={cn("flex gap-2 text-sm leading-6", className)}>
      <span aria-hidden className={cn("flex h-8 shrink-0 items-center [&_svg]:size-4", NOTE_TONES[tone].icon)}>
        {icon}
      </span>
      <div className={cn("flex min-w-0 flex-1", children ? "flex-col items-start gap-1" : "flex-wrap items-center gap-x-3")}>
        <p className={cn("min-w-0 py-1 break-words", NOTE_TONES[tone].title)}>
          <bdi>{title}</bdi>
        </p>
        {children}
        {buttons}
      </div>
    </div>
  );
}
