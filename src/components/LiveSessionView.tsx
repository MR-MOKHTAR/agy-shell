import { ArrowDown, Flag, Mic, Pause, Play, Square, Trash2, TriangleAlert } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { DiscardRecordingDialog } from "@/components/DiscardRecordingDialog";
import { meter } from "@/components/RecordBar";
import { type CaughtError, MessageErrorCard } from "@/components/app/ErrorBoundary";
import { IconButton } from "@/components/app/IconButton";
import { SttProgressText } from "@/components/chat/SttProgressText";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { discardRecordingFromComposer, stopRecordingFromComposer } from "@/lib/agy";
import { countWords, fa } from "@/lib/rtl";
import type { ChatMessage } from "@/lib/store";
import { addMarker, clock, recordedMs, recorderErrorText, setRecordingPaused, useRecorder } from "@/lib/stt/recorder";
import { cn } from "@/lib/utils";

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex items-baseline gap-2">
      <span className="text-sm font-medium text-foreground tabular-nums">{value}</span>
      <span>{label}</span>
    </span>
  );
}

/**
 * The clock and the level meter. They change several times a second, so they live in their own
 * component and only they re-render; the transcript beside them does not.
 */
export function LiveClockMeter() {
  const status = useRecorder((s) => s.status);
  const level = useRecorder((s) => s.level);
  const speech = useRecorder((s) => s.speech);
  const [, tick] = useReducer((n: number) => n + 1, 0);
  const recording = status === "recording" || status === "paused";
  const paused = status === "paused";

  useEffect(() => {
    if (!recording) return;
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [recording]);

  return (
    <div className="flex items-center gap-3">
      {/* Same digits as the counts beside it; left-to-right so minutes stay before seconds. */}
      <span dir="ltr" className="font-mono text-lg font-normal tabular-nums text-foreground">
        {fa(clock(recordedMs() / 1000))}
      </span>
      <Progress
        value={Math.round(meter(recording && !paused ? level : 0) * 100)}
        tone={speech && !paused ? "primary" : "muted"}
        aria-hidden
        className="w-24"
      />
    </div>
  );
}

/** True when a key press is meant for a field, a button or an open dialog, not for the recording. */
export function keyBelongsElsewhere(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return true;
  const target = e.target instanceof Element ? e.target : null;
  if (
    target?.closest(
      'input, textarea, select, button, a[href], [contenteditable=""], [contenteditable="true"], [role="button"], [role="menuitem"], [role="option"], [role="slider"], [role="switch"], [role="tab"]',
    )
  )
    return true;
  return !!document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]');
}

/**
 * The whole chat area while a recording is written live by Gemini Transcribe Live: only the
 * words being written, how far it has gone and the controls of this recording. Earlier messages
 * and the composer come back once the last words are in, with the result as a normal answer.
 *
 * Space pauses and resumes, and M adds a marker. Discard has no shortcut on purpose.
 */
export function LiveSessionView({ msg }: { msg: ChatMessage }) {
  const { t } = useTranslation();
  const status = useRecorder((s) => s.status);
  const markers = useRecorder((s) => s.markers.length);
  const error = useRecorder((s) => s.error);
  const scrollRef = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);
  const [following, setFollowing] = useState(true);
  const [discardSecs, setDiscardSecs] = useState<number | null>(null);

  const recording = status === "recording" || status === "paused";
  const paused = status === "paused";
  const finishing = status === "stopping" || status === "idle";

  // Keep the newest words in view unless the reader has scrolled up to read.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && followRef.current) el.scrollTop = el.scrollHeight;
  }, [msg.text, msg.sttProgress]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    followRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    setFollowing(followRef.current);
  };

  const jumpToLatest = () => {
    const el = scrollRef.current;
    if (!el) return;
    followRef.current = true;
    setFollowing(true);
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };

  // Keyboard during the recording: Space pauses or resumes, M adds a marker.
  useEffect(() => {
    if (!recording || discardSecs !== null) return;
    const onKey = (e: KeyboardEvent) => {
      if (keyBelongsElsewhere(e)) return;
      if (e.code === "Space" || e.key === " ") {
        e.preventDefault();
        void setRecordingPaused(useRecorder.getState().status !== "paused");
      } else if (e.code === "KeyM") {
        e.preventDefault();
        addMarker();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [recording, discardSecs]);

  const p = msg.sttProgress?.stage === "live" ? msg.sttProgress : undefined;
  // While paused nothing is written, so the line says how to go on instead of "writing as you speak".
  const sessionText = finishing ? null : paused ? t("stt.liveView.paused") : p ? <SttProgressText p={p} /> : null;
  const retrying = !paused && p?.state === "retrying";
  const stopped = !finishing && p?.state === "stopped";
  const interim = p?.interim ?? "";
  const stateText = error
    ? recorderErrorText(error)
    : finishing
      ? t("stt.liveView.ended")
      : paused
        ? t("stt.record.paused")
        : t("stt.record.recording");
  const words = useMemo(() => countWords(msg.text), [msg.text]);
  const hasText = !!(msg.text.trim() || interim);

  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label={t("stt.liveView.aria")}>
      <div className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col gap-4 p-page">
        {/* One compact row: state and model, clock and level, counts. */}
        <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            <span
              className={cn(
                "size-2 shrink-0 rounded-full",
                recording && !paused ? "animate-pulse bg-destructive motion-reduce:animate-none" : "bg-muted-foreground/50",
              )}
              aria-hidden
            />
            <span className={cn("truncate", error && "text-destructive")}>{stateText}</span>
            {p && "model" in p && (
              <>
                <span className="size-1 shrink-0 rounded-full bg-muted-foreground/40" aria-hidden />
                <bdi dir="ltr" className="truncate">
                  {p.model}
                </bdi>
              </>
            )}
          </div>

          <LiveClockMeter />

          <div className="flex items-center gap-4 text-xs text-muted-foreground">
            <Stat label={t("stt.liveView.words")} value={fa(words)} />
            <Stat label={t("stt.liveView.markers")} value={fa(markers)} />
          </div>
        </header>

        <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            ref={scrollRef}
            onScroll={onScroll}
            className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-border bg-card p-card"
          >
            {hasText ? (
              <p dir="auto" className="text-base leading-7 break-words whitespace-pre-wrap select-text">
                {msg.text}
                {interim && (
                  <span className="text-muted-foreground">
                    {msg.text.trim() ? " " : ""}
                    {interim}
                  </span>
                )}
              </p>
            ) : (
              <div className="flex h-full min-h-32 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
                {paused ? <Pause className="size-5 opacity-60" /> : <Mic className="size-5 opacity-60" />}
                <span>{paused ? t("stt.liveView.paused") : t("stt.liveView.empty")}</span>
              </div>
            )}
          </div>
          {hasText && !following && (
            <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
              <Button size="sm" variant="secondary" onClick={jumpToLatest} className="pointer-events-auto shadow-overlay">
                <ArrowDown />
                {t("stt.liveView.jumpToLatest")}
              </Button>
            </div>
          )}
        </div>

        {stopped ? (
          <Alert variant="warning">
            <TriangleAlert />
            <AlertDescription>
              <bdi>{sessionText}</bdi>
            </AlertDescription>
          </Alert>
        ) : (
          sessionText && (
            <p
              role="status"
              className={cn("truncate text-center text-xs", retrying ? "text-warning" : "text-muted-foreground")}
            >
              <bdi>{sessionText}</bdi>
            </p>
          )
        )}

        <div className="flex items-center justify-center gap-2">
          <IconButton
            label={t("stt.record.marker")}
            shortcut="M"
            aria-keyshortcuts="M"
            side="top"
            variant="outline"
            onClick={addMarker}
            disabled={!recording}
          >
            <Flag />
          </IconButton>
          <IconButton
            label={paused ? t("stt.record.resume") : t("stt.record.pause")}
            shortcut="Space"
            aria-keyshortcuts="Space"
            side="top"
            variant="outline"
            onClick={() => void setRecordingPaused(!paused)}
            disabled={!recording}
          >
            {paused ? <Play /> : <Pause />}
          </IconButton>
          <Button onClick={() => void stopRecordingFromComposer()} disabled={!recording} loading={finishing}>
            {!finishing && <Square className="size-3 fill-current" />}
            {finishing ? t("stt.liveView.finishing") : t("stt.record.stop")}
          </Button>
          <IconButton
            label={t("stt.record.discard")}
            side="top"
            variant="outline"
            onClick={() => setDiscardSecs(recordedMs() / 1000)}
            disabled={!recording}
            className="hover:text-destructive"
          >
            <Trash2 />
          </IconButton>
        </div>
      </div>
      <DiscardRecordingDialog
        open={discardSecs !== null}
        onOpenChange={(open) => !open && setDiscardSecs(null)}
        seconds={discardSecs ?? 0}
        onConfirm={discardRecordingFromComposer}
      />
    </section>
  );
}

/**
 * Shown in place of the live view when it fails to render. The recording itself goes on, so
 * stopping it, which keeps the file and its text, is still offered.
 */
export function LiveSessionErrorFallback(caught: CaughtError) {
  const { t } = useTranslation();
  const status = useRecorder((s) => s.status);
  const recording = status === "recording" || status === "paused";
  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label={t("stt.liveView.aria")}>
      <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-4 p-page">
        <MessageErrorCard {...caught} className="w-full" />
        <p className="text-sm text-muted-foreground">{t("stt.liveView.failed")}</p>
        <Button onClick={() => void stopRecordingFromComposer()} disabled={!recording}>
          <Square className="size-3 fill-current" />
          {t("stt.record.stop")}
        </Button>
      </div>
    </section>
  );
}
