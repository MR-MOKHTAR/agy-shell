/**
 * Microphone recording (src-tauri/src/stt/record.rs). A finished recording is an ordinary WAV
 * file that the composer attaches like an upload; any engine and model can then transcribe it.
 * With Gemini Transcribe Live picked, the recording is written while it runs instead (see
 * `startRecordingFromComposer` in agy.ts); the WAV is still saved as the source.
 *
 * `useRecorder` holds what the record bar shows: status, time, level and markers.
 */
import { Channel, invoke } from "@tauri-apps/api/core";
import { create } from "zustand";

import i18n from "@/i18n";
import { fa } from "@/lib/rtl";

export interface RecordOptions {
  device?: string;
  folder?: string;
  name: string;
  denoise: boolean;
  autoGain: boolean;
  /** Also hand the blocks to Gemini Transcribe Live as they are recorded (`geminiLive` without a path). */
  live?: boolean;
}

export interface InputDevice {
  name: string;
  isDefault: boolean;
}

export interface RecordSummary {
  path: string;
  durationSecs: number;
  size: number;
}

interface Started {
  path: string;
  device: string;
  sampleRate: number;
}

type RecEvent =
  | { type: "level"; rms: number; peak: number; speech: boolean }
  | { type: "error"; code: string; detail: string };

/**
 * The microphone or the file failed while recording (src-tauri/src/stt/record.rs `RecEvent::Error`):
 * `device_lost` (the system reported an error), `no_audio` (nothing arrived for a few seconds) or
 * `write_failed`. `detail` is Rust's own text, in English; `atSecs` is how much was recorded then.
 */
export interface RecorderError {
  code: string;
  detail: string;
  atSecs: number;
}

/** The failure in the user's language, with the time the recording was saved up to. */
export function recorderErrorText(err: RecorderError): string {
  const key = `stt.record.deviceErrors.${err.code}`;
  const args = { time: fa(clock(err.atSecs)), detail: err.detail };
  return i18n.exists(key) ? i18n.t(key as never, args) : i18n.t("stt.record.deviceErrors.unknown", args);
}

export const listInputDevices = () => invoke<InputDevice[]>("record_devices");
export const defaultRecordingsFolder = () => invoke<string | null>("record_default_folder");

/** What the recordings folder holds after a clean-up. */
export interface RecordingsUsage {
  count: number;
  bytes: number;
  deleted: number;
  freed: number;
}

/**
 * Deletes the app's own recordings (`Recording … .wav`) last written more than `keepDays` days
 * ago from the recordings folder (0 keeps them all) and says what is left.
 */
export const cleanRecordings = (folder: string, keepDays: number) =>
  invoke<RecordingsUsage>("record_cleanup", { folder: folder || null, keepDays });

/** `05:32` or `1:05:32`. */
export function clock(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

export type RecStatus = "idle" | "starting" | "recording" | "paused" | "stopping";

interface RecorderState {
  status: RecStatus;
  path: string | null;
  device: string;
  /** When the current unpaused stretch began. */
  runStartedAt: number | null;
  /** Time recorded before that stretch. */
  elapsedBefore: number;
  level: number;
  speech: boolean;
  lastSpeechAt: number;
  markers: number[];
  error: RecorderError | null;
  /** What Stop does (finish the file and attach it). */
  onStop: (() => void) | null;
}

const IDLE: RecorderState = {
  status: "idle",
  path: null,
  device: "",
  runStartedAt: null,
  elapsedBefore: 0,
  level: 0,
  speech: false,
  lastSpeechAt: 0,
  markers: [],
  error: null,
  onStop: null,
};

export const useRecorder = create<RecorderState>()(() => ({ ...IDLE }));

export function recordedMs(s: RecorderState = useRecorder.getState()): number {
  return s.elapsedBefore + (s.runStartedAt ? Date.now() - s.runStartedAt : 0);
}

export interface AutoStop {
  silenceMin: number;
  maxMin: number;
  /** Called once when either limit is reached. */
  onAutoStop: (why: "silence" | "max") => void;
  /** Called once when the microphone or the file fails; the caller stops and keeps the file. */
  onError?: (err: RecorderError) => void;
  /** Called when a silence stop is half a minute away, and when speech (or `keepRecording`) puts it off. */
  onSilenceSoon?: () => void;
  onSilenceCleared?: () => void;
}

/** How long before a silence stop the warning comes. */
const SILENCE_WARNING_MS = 30_000;

export async function startRecording(
  opts: RecordOptions,
  onStop: () => void,
  autoStop: AutoStop,
): Promise<{ path: string }> {
  if (useRecorder.getState().status !== "idle") throw new Error("busy");
  useRecorder.setState({ ...IDLE, status: "starting", onStop });
  let autoFired = false;
  let silenceWarned = false;

  const channel = new Channel<RecEvent>();
  channel.onmessage = (ev) => {
    if (ev.type === "level") {
      const s = useRecorder.getState();
      if (s.status !== "recording") return;
      const now = Date.now();
      const lastSpeechAt = ev.speech ? now : s.lastSpeechAt;
      useRecorder.setState({ level: ev.rms, speech: ev.speech, lastSpeechAt });
      if (autoFired) return;
      const quietMs = now - lastSpeechAt;
      const silenceMs = autoStop.silenceMin * 60_000;
      if (autoStop.silenceMin > 0) {
        const soon = quietMs >= Math.max(0, silenceMs - SILENCE_WARNING_MS);
        if (soon !== silenceWarned) {
          silenceWarned = soon;
          if (soon && quietMs < silenceMs) autoStop.onSilenceSoon?.();
          else if (!soon) autoStop.onSilenceCleared?.();
        }
      }
      const silent = autoStop.silenceMin > 0 && quietMs >= silenceMs;
      const long = autoStop.maxMin > 0 && recordedMs(s) >= autoStop.maxMin * 60_000;
      if (silent || long) {
        autoFired = true;
        autoStop.onAutoStop(silent ? "silence" : "max");
      }
      return;
    }
    if (ev.type === "error") {
      const s = useRecorder.getState();
      // The first failure is the one to report; a stop follows it.
      if (s.error || (s.status !== "recording" && s.status !== "paused")) return;
      const error: RecorderError = { code: ev.code, detail: ev.detail, atSecs: recordedMs(s) / 1000 };
      useRecorder.setState({ error });
      autoStop.onError?.(error);
    }
  };

  try {
    const started = await invoke<Started>("record_start", { options: opts, onEvent: channel });
    const now = Date.now();
    useRecorder.setState({
      status: "recording",
      path: started.path,
      device: started.device,
      runStartedAt: now,
      lastSpeechAt: now,
    });
    return { path: started.path };
  } catch (e) {
    useRecorder.setState({ ...IDLE });
    throw e;
  }
}

export async function setRecordingPaused(paused: boolean) {
  const s = useRecorder.getState();
  if (paused ? s.status !== "recording" : s.status !== "paused") return;
  await invoke("record_pause", { paused });
  const now = Date.now();
  if (paused) {
    useRecorder.setState({
      status: "paused",
      elapsedBefore: recordedMs(s),
      runStartedAt: null,
      level: 0,
      speech: false,
    });
  } else {
    useRecorder.setState({ status: "recording", runStartedAt: now, lastSpeechAt: now });
  }
}

/** Puts off a silence stop, as if speech had just been heard. */
export function keepRecording() {
  if (useRecorder.getState().status === "recording") useRecorder.setState({ lastSpeechAt: Date.now() });
}

export function addMarker() {
  const s = useRecorder.getState();
  if (s.status !== "recording" && s.status !== "paused") return;
  const secs = recordedMs(s) / 1000;
  useRecorder.setState({ markers: [...s.markers, secs] });
}

/** Stops the microphone and returns the finished file. */
export async function stopRecording(): Promise<{ summary: RecordSummary; markers: number[] }> {
  const s = useRecorder.getState();
  if (s.status !== "recording" && s.status !== "paused") throw new Error("not_recording");
  useRecorder.setState({ status: "stopping", elapsedBefore: recordedMs(s), runStartedAt: null });
  try {
    const summary = await invoke<RecordSummary>("record_stop");
    return { summary, markers: s.markers };
  } finally {
    useRecorder.setState({ ...IDLE });
  }
}

export async function discardRecording() {
  const s = useRecorder.getState();
  if (s.status === "idle") return;
  try {
    await invoke("record_discard");
  } finally {
    useRecorder.setState({ ...IDLE });
  }
}

/** `Recording 2026-12-11 21-40-05.wav`, in local time. */
export function recordingFileName(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `Recording ${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())} ${p(now.getHours())}-${p(
    now.getMinutes(),
  )}-${p(now.getSeconds())}.wav`;
}
