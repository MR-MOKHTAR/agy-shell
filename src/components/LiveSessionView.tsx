import { Flag, Mic, Pause, Play, Square, Trash2 } from "lucide-react";
import { useEffect, useLayoutEffect, useReducer, useRef } from "react";
import { useTranslation } from "react-i18next";

import { sttProgressText } from "@/components/chat/AssistantMessage";
import { meter } from "@/components/RecordBar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { discardRecordingFromComposer, stopRecordingFromComposer } from "@/lib/agy";
import { countWords, fa } from "@/lib/rtl";
import type { ChatMessage } from "@/lib/store";
import { addMarker, clock, recordedMs, setRecordingPaused, useRecorder } from "@/lib/stt/recorder";
import { cn } from "@/lib/utils";

function ControlButton({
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
            "relative grid size-11 shrink-0 place-items-center rounded-full border border-border/60 text-muted-foreground transition-colors outline-none hover:bg-foreground/6 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40",
            className,
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{label}</TooltipContent>
    </Tooltip>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col items-center gap-0.5">
      <span className="text-sm font-medium text-foreground tabular-nums">{value}</span>
      <span className="text-[0.6875rem] text-muted-foreground">{label}</span>
    </div>
  );
}

/**
 * The whole chat area while a recording is written live by Gemini Transcribe Live: only the
 * words being written, how far it has gone and the controls of this recording. Earlier messages
 * and the composer come back once the last words are in, with the result as a normal answer.
 */
export function LiveSessionView({ msg }: { msg: ChatMessage }) {
  const { t } = useTranslation();
  const status = useRecorder((s) => s.status);
  const level = useRecorder((s) => s.level);
  const speech = useRecorder((s) => s.speech);
  const markers = useRecorder((s) => s.markers.length);
  const error = useRecorder((s) => s.error);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);

  const recording = status === "recording" || status === "paused";
  const paused = status === "paused";
  const finishing = status === "stopping" || status === "idle";

  useEffect(() => {
    if (!recording) return;
    const id = window.setInterval(rerender, 250);
    return () => window.clearInterval(id);
  }, [recording]);

  // Keep the newest words in view unless the reader has scrolled up to read.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && followRef.current) el.scrollTop = el.scrollHeight;
  }, [msg.text]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) followRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  };

  const p = msg.sttProgress;
  const sessionText = p && !finishing ? sttProgressText(t, p) : "";
  const stateText = error
    ? error
    : finishing
      ? t("stt.liveView.ended")
      : paused
        ? t("stt.record.paused")
        : t("stt.record.recording");
  const words = countWords(msg.text);

  return (
    <main className="flex min-h-0 flex-1 flex-col" aria-label={t("stt.liveView.aria")}>
      <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col gap-4 px-4 pt-6 pb-4">
        <header className="flex flex-col items-center gap-3 text-center">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span
              className={cn(
                "size-2 shrink-0 rounded-full",
                recording && !paused ? "animate-pulse bg-destructive" : "bg-muted-foreground/50",
              )}
              aria-hidden
            />
            <span className={cn(error && "text-destructive")}>{stateText}</span>
            {p && "model" in p && (
              <>
                <span className="size-1 rounded-full bg-muted-foreground/40" aria-hidden />
                <bdi dir="ltr">{p.model}</bdi>
              </>
            )}
          </div>

          <span dir="ltr" className="font-mono text-4xl font-light tracking-tight tabular-nums text-foreground">
            {clock(recordedMs() / 1000)}
          </span>

          <div className="h-1 w-40 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div
              className={cn(
                "h-full rounded-full transition-[width] duration-100",
                speech && !paused ? "bg-primary" : "bg-muted-foreground/45",
              )}
              style={{ width: `${Math.round(meter(recording && !paused ? level : 0) * 100)}%` }}
            />
          </div>

          <div className="flex items-center gap-8">
            <Stat label={t("stt.liveView.words")} value={fa(words)} />
            <Stat label={t("stt.liveView.markers")} value={fa(markers)} />
          </div>

          {sessionText && (
            <p role="status" className="min-h-4 text-[0.6875rem] text-muted-foreground/80">
              <bdi>{sessionText}</bdi>
            </p>
          )}
        </header>

        <div
          ref={scrollRef}
          onScroll={onScroll}
          className="answer-card min-h-0 flex-1 overflow-y-auto"
        >
          {msg.text.trim() ? (
            <p dir="auto" className="text-lg leading-9 break-words whitespace-pre-wrap select-text">
              {msg.text}
            </p>
          ) : (
            <div className="flex h-full min-h-32 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
              <Mic className="size-5 opacity-60" />
              <span>{t("stt.liveView.empty")}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-center gap-3">
          <ControlButton label={t("stt.record.marker")} onClick={addMarker} disabled={!recording}>
            <Flag className="size-4" />
          </ControlButton>
          <ControlButton
            label={paused ? t("stt.record.resume") : t("stt.record.pause")}
            onClick={() => void setRecordingPaused(!paused)}
            disabled={!recording}
          >
            {paused ? <Play className="size-4" /> : <Pause className="size-4" />}
          </ControlButton>
          <button
            type="button"
            onClick={() => void stopRecordingFromComposer()}
            disabled={!recording}
            className="flex h-11 items-center gap-2 rounded-full bg-foreground px-6 text-sm font-medium text-background transition-opacity outline-none hover:opacity-85 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
          >
            {finishing ? (
              <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
            ) : (
              <Square className="size-3 fill-current" />
            )}
            {finishing ? t("stt.liveView.finishing") : t("stt.record.stop")}
          </button>
          <ControlButton
            label={t("stt.record.discard")}
            onClick={() => void discardRecordingFromComposer()}
            disabled={!recording}
            className="hover:text-destructive"
          >
            <Trash2 className="size-4" />
          </ControlButton>
        </div>
      </div>
    </main>
  );
}
