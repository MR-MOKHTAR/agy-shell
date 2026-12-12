import { Flag, Mic, Pause, Play, Square, Trash2 } from "lucide-react";
import { useEffect, useReducer, useState } from "react";
import { useTranslation } from "react-i18next";

import { IconButton } from "@/components/app/IconButton";
import { DiscardRecordingDialog } from "@/components/DiscardRecordingDialog";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { discardRecordingFromComposer, startRecordingFromComposer, stopRecordingFromComposer } from "@/lib/agy";
import { fa } from "@/lib/rtl";
import {
  addMarker,
  clock,
  recordedMs,
  recorderErrorText,
  setRecordingPaused,
  useRecorder,
} from "@/lib/stt/recorder";
import { cn } from "@/lib/utils";

/** The microphone button of an audio task, beside Send. */
export function RecordButton({ disabled }: { disabled?: boolean }) {
  const { t } = useTranslation();
  const status = useRecorder((s) => s.status);
  if (status !== "idle") return null;
  return (
    <IconButton
      label={t("stt.record.start")}
      side="top"
      size="icon-sm"
      disabled={disabled}
      onClick={() => void startRecordingFromComposer()}
      className="shrink-0 text-muted-foreground"
    >
      <Mic />
    </IconButton>
  );
}

/** Level in 0..1 on a −60…0 dB scale. */
export function meter(rms: number): number {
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
  const error = useRecorder((s) => s.error);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [discardSecs, setDiscardSecs] = useState<number | null>(null);

  useEffect(() => {
    if (status === "idle") return;
    const id = window.setInterval(rerender, 250);
    return () => window.clearInterval(id);
  }, [status]);

  if (status === "idle") return null;

  const paused = status === "paused";
  const busy = status === "starting" || status === "stopping";
  const secs = recordedMs() / 1000;
  const statusText = error
    ? recorderErrorText(error)
    : status === "starting"
      ? t("stt.record.starting")
      : status === "stopping"
        ? t("stt.record.stopping")
        : paused
          ? t("stt.record.paused")
          : t("stt.record.recording");

  return (
    <div className="flex items-center gap-2 border-b border-border px-3 py-2" role="status">
      <span
        className={cn(
          "size-2 shrink-0 rounded-full",
          paused || busy ? "bg-muted-foreground/50" : "animate-pulse bg-destructive motion-reduce:animate-none",
        )}
        aria-hidden
      />
      <span dir="ltr" className="shrink-0 font-mono text-sm tabular-nums">
        {fa(clock(secs))}
      </span>
      <Progress
        value={Math.round(meter(paused ? 0 : level) * 100)}
        tone={speech ? "primary" : "muted"}
        aria-hidden
        className="w-16 shrink-0 sm:w-24"
      />
      <span className={cn("min-w-0 flex-1 truncate text-xs", error ? "text-destructive" : "text-muted-foreground")}>
        {statusText}
      </span>

      <IconButton label={t("stt.record.marker")} side="top" size="icon-sm" onClick={addMarker} disabled={busy} className="relative text-muted-foreground">
        <Flag />
        {markers > 0 && (
          <span className="absolute -top-1 -end-1 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-xs leading-none text-primary-foreground tabular-nums">
            {fa(markers)}
          </span>
        )}
      </IconButton>
      <IconButton
        label={paused ? t("stt.record.resume") : t("stt.record.pause")}
        side="top"
        size="icon-sm"
        onClick={() => void setRecordingPaused(!paused)}
        disabled={busy}
        className="text-muted-foreground"
      >
        {paused ? <Play /> : <Pause />}
      </IconButton>
      <IconButton
        label={t("stt.record.discard")}
        onClick={() => setDiscardSecs(recordedMs() / 1000)}
        side="top"
        size="icon-sm"
        disabled={busy}
        className="text-muted-foreground hover:text-destructive"
      >
        <Trash2 />
      </IconButton>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => void stopRecordingFromComposer()}
        disabled={busy}
        className="shrink-0"
      >
        <Square className="size-3 fill-current" />
        {t("stt.record.stop")}
      </Button>
      <DiscardRecordingDialog
        open={discardSecs !== null}
        onOpenChange={(open) => !open && setDiscardSecs(null)}
        seconds={discardSecs ?? 0}
        onConfirm={discardRecordingFromComposer}
      />
    </div>
  );
}
