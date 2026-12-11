import { Flag, Mic, Pause, Play, Square, Trash2 } from "lucide-react";
import { useEffect, useReducer } from "react";
import { useTranslation } from "react-i18next";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { startRecordingFromComposer, stopRecordingFromComposer } from "@/lib/agy";
import { fa } from "@/lib/rtl";
import { useApp } from "@/lib/store";
import {
  addMarker,
  clock,
  discardRecording,
  recordedMs,
  setRecordingPaused,
  useRecorder,
} from "@/lib/stt/recorder";
import { cn } from "@/lib/utils";

/** The microphone button of an audio task, beside Send. */
export function RecordButton({ disabled }: { disabled?: boolean }) {
  const { t } = useTranslation();
  const status = useRecorder((s) => s.status);
  const live = useApp((s) => s.settings.stt.engine === "gemini" && s.settings.stt.liveRecording);
  if (status !== "idle") return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          onClick={() => void startRecordingFromComposer()}
          aria-label={t("stt.record.start")}
          className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
        >
          <Mic className="size-4" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" align="end" collisionPadding={8}>
        {live ? t("stt.record.startLive") : t("stt.record.start")}
      </TooltipContent>
    </Tooltip>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  className,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          className={cn(
            "relative grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-foreground/6 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-40",
            className,
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" collisionPadding={8}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

/** Level in 0..1 on a −60…0 dB scale. */
function meter(rms: number): number {
  if (rms <= 0) return 0;
  const db = 20 * Math.log10(rms);
  return Math.min(1, Math.max(0, (db + 60) / 60));
}

/** Shown in the composer while a recording runs: time, level, markers and the controls. */
export function RecordBar() {
  const { t } = useTranslation();
  const status = useRecorder((s) => s.status);
  const level = useRecorder((s) => s.level);
  const speech = useRecorder((s) => s.speech);
  const markers = useRecorder((s) => s.markers.length);
  const live = useRecorder((s) => s.live);
  const error = useRecorder((s) => s.error);
  const [, rerender] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    if (status === "idle") return;
    const id = window.setInterval(rerender, 250);
    return () => window.clearInterval(id);
  }, [status]);
  useEffect(() => (live ? live.subscribe(rerender) : undefined), [live]);

  if (status === "idle") return null;

  const paused = status === "paused";
  const busy = status === "starting" || status === "stopping";
  const secs = recordedMs() / 1000;
  const stage = live?.stage;
  const statusText = error
    ? error
    : status === "starting"
      ? t("stt.record.starting")
      : status === "stopping"
        ? t("stt.record.stopping")
        : paused
          ? t("stt.record.paused")
          : stage
            ? stage === "retrying" && live?.attempt
              ? t("stt.progress.live.retryingN", { n: fa(live.attempt) })
              : t(`stt.progress.live.${stage}` as const)
            : t("stt.record.recording");

  return (
    <div className="flex items-center gap-2 border-b border-border/60 px-3 py-1.5" role="status">
      <span
        className={cn(
          "size-2.5 shrink-0 rounded-full",
          paused || busy ? "bg-muted-foreground/50" : "animate-pulse bg-destructive",
        )}
        aria-hidden
      />
      <span dir="ltr" className="shrink-0 font-mono text-sm tabular-nums">
        {clock(secs)}
      </span>
      <div className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-muted sm:w-24" aria-hidden>
        <div
          className={cn("h-full rounded-full transition-[width] duration-100", speech ? "bg-primary" : "bg-muted-foreground/45")}
          style={{ width: `${Math.round(meter(paused ? 0 : level) * 100)}%` }}
        />
      </div>
      <span className={cn("min-w-0 flex-1 truncate text-xs", error ? "text-destructive" : "text-muted-foreground")}>
        {statusText}
      </span>

      <IconButton label={t("stt.record.marker")} onClick={addMarker} disabled={busy}>
        <Flag className="size-3.5" />
        {markers > 0 && (
          <span className="absolute -top-1 -end-1 min-w-3.5 rounded-full bg-primary px-0.5 text-[0.6rem] leading-3.5 text-primary-foreground tabular-nums">
            {fa(markers)}
          </span>
        )}
      </IconButton>
      <IconButton
        label={paused ? t("stt.record.resume") : t("stt.record.pause")}
        onClick={() => void setRecordingPaused(!paused)}
        disabled={busy}
      >
        {paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
      </IconButton>
      {!live && (
        <IconButton
          label={t("stt.record.discard")}
          onClick={() => void discardRecording()}
          disabled={busy}
          className="hover:text-destructive"
        >
          <Trash2 className="size-3.5" />
        </IconButton>
      )}
      <button
        type="button"
        onClick={() => void stopRecordingFromComposer()}
        disabled={busy}
        className="flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-foreground px-2.5 text-xs font-medium text-background transition-opacity outline-none hover:opacity-85 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
      >
        <Square className="size-2.5 fill-current" />
        {live ? t("stt.record.stop") : t("stt.record.stopAndTranscribe")}
      </button>
    </div>
  );
}
