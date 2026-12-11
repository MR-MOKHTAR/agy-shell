/**
 * Microphone recording (src-tauri/src/stt/record.rs) and, with Gemini, its live transcript
 * (src-tauri/src/stt/live.rs).
 *
 * `useRecorder` holds what the record bar shows: status, time, level and markers. The live
 * transcript is a `LiveTranscript`, which the chat turn of a live recording subscribes to; it
 * finishes when Rust reports that the live session has sent its last words.
 */
import { Channel, invoke } from "@tauri-apps/api/core";
import { create } from "zustand";

import { GEMINI_LIVE_MODEL } from "./catalog";
import type { LiveStage, SttProgress } from "./types";
import { coolDown, markInvalid, recordRequest } from "./usage";

export interface LiveRequest {
  keyIds: string[];
  model: string;
  languageCodes: string[];
  mode: string;
}

export interface RecordOptions {
  device?: string;
  folder?: string;
  name: string;
  denoise: boolean;
  autoGain: boolean;
  live?: LiveRequest | null;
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
  | { type: "interim"; text: string }
  | { type: "final"; text: string }
  | { type: "live"; state: string; keyId?: string | null; attempt?: number | null; detail?: string | null }
  | { type: "keyProblem"; keyId: string; kind: string; detail: string }
  | { type: "error"; message: string }
  | { type: "liveEnded" };

export const listInputDevices = () => invoke<InputDevice[]>("record_devices");
export const defaultRecordingsFolder = () => invoke<string | null>("record_default_folder");

/** `05:32` or `1:05:32`. */
export function clock(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

type Piece = { kind: "text"; text: string } | { kind: "break" } | { kind: "marker"; secs: number };

/** The text of a live recording as it arrives, with the connection's state. */
export class LiveTranscript {
  private pieces: Piece[] = [];
  private interim = "";
  stage: LiveStage = "connecting";
  attempt?: number;
  /** Why live transcription stopped, when it did. */
  failure: string | null = null;
  summary: RecordSummary | null = null;
  ended = false;
  readonly done: Promise<void>;
  private resolve!: () => void;
  private listeners = new Set<() => void>();

  constructor() {
    this.done = new Promise((r) => (this.resolve = r));
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private changed() {
    for (const fn of this.listeners) fn();
  }

  /** The transcript; finished turns are joined with spaces, a new session starts a paragraph. */
  text(withInterim = true): string {
    let out = "";
    const add = (t: string) => {
      const clean = t.trim();
      if (!clean) return;
      if (out && !out.endsWith("\n")) out += " ";
      out += clean;
    };
    for (const p of this.pieces) {
      if (p.kind === "text") add(p.text);
      else if (p.kind === "break") {
        if (out && !out.endsWith("\n\n")) out += "\n\n";
      } else {
        out = out.replace(/\s+$/, "");
        out += `${out ? "\n\n" : ""}[${clock(p.secs)}]\n\n`;
      }
    }
    if (withInterim) add(this.interim);
    return out.trim();
  }

  progress(): SttProgress {
    return { stage: "live", state: this.stage, ...(this.attempt ? { attempt: this.attempt } : {}) };
  }

  addMarker(secs: number) {
    this.pieces.push({ kind: "marker", secs });
    this.changed();
  }

  setPaused(paused: boolean) {
    if (this.failure || this.ended) return;
    this.stage = paused ? "paused" : "listening";
    this.changed();
  }

  finishing() {
    if (this.failure || this.ended) return;
    this.stage = "finishing";
    this.changed();
  }

  end() {
    if (this.ended) return;
    this.ended = true;
    this.interim = "";
    this.changed();
    this.resolve();
  }

  handle(ev: RecEvent) {
    switch (ev.type) {
      case "interim":
        this.interim = ev.text;
        break;
      case "final":
        this.pieces.push({ kind: "text", text: ev.text });
        this.interim = "";
        break;
      case "live":
        if (this.stage === "paused" || this.stage === "finishing") {
          if (ev.state === "rotated") this.pieces.push({ kind: "break" });
          if (ev.state !== "failed") break;
        }
        this.attempt = undefined;
        switch (ev.state) {
          case "open":
            if (ev.keyId) recordRequest(ev.keyId, GEMINI_LIVE_MODEL.id);
            this.stage = "listening";
            break;
          case "rotated":
            this.pieces.push({ kind: "break" });
            this.stage = "listening";
            break;
          case "idle":
            this.stage = "idle";
            break;
          case "connecting":
          case "rotating":
            this.stage = ev.state;
            break;
          case "retrying":
            this.stage = "retrying";
            this.attempt = ev.attempt ?? undefined;
            break;
          case "failed":
            this.stage = "failed";
            this.failure = ev.detail || "failed";
            break;
        }
        break;
      case "keyProblem":
        if (ev.kind === "invalid") markInvalid(ev.keyId, ev.detail);
        else coolDown(ev.keyId, GEMINI_LIVE_MODEL.id, 10 * 60_000);
        break;
      case "liveEnded":
        this.end();
        return;
      default:
        return;
    }
    this.changed();
  }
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
  live: LiveTranscript | null;
  error: string | null;
  /** What Stop does (attach and transcribe, or end the live turn). */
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
  live: null,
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
}

export async function startRecording(
  opts: RecordOptions,
  onStop: () => void,
  autoStop: AutoStop,
): Promise<{ path: string; live: LiveTranscript | null }> {
  if (useRecorder.getState().status !== "idle") throw new Error("busy");
  const live = opts.live ? new LiveTranscript() : null;
  useRecorder.setState({ ...IDLE, status: "starting", live, onStop });
  let autoFired = false;

  const channel = new Channel<RecEvent>();
  channel.onmessage = (ev) => {
    if (ev.type === "level") {
      const s = useRecorder.getState();
      if (s.status !== "recording") return;
      const now = Date.now();
      const lastSpeechAt = ev.speech ? now : s.lastSpeechAt;
      useRecorder.setState({ level: ev.rms, speech: ev.speech, lastSpeechAt });
      if (autoFired) return;
      const silent = autoStop.silenceMin > 0 && now - lastSpeechAt >= autoStop.silenceMin * 60_000;
      const long = autoStop.maxMin > 0 && recordedMs(s) >= autoStop.maxMin * 60_000;
      if (silent || long) {
        autoFired = true;
        autoStop.onAutoStop(silent ? "silence" : "max");
      }
      return;
    }
    if (ev.type === "error") {
      useRecorder.setState({ error: ev.message });
      return;
    }
    live?.handle(ev);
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
    return { path: started.path, live };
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
  s.live?.setPaused(paused);
}

export function addMarker() {
  const s = useRecorder.getState();
  if (s.status !== "recording" && s.status !== "paused") return;
  const secs = recordedMs(s) / 1000;
  useRecorder.setState({ markers: [...s.markers, secs] });
  s.live?.addMarker(secs);
}

/** Stops the microphone and returns the file. A live transcript goes on until its last words arrive. */
export async function stopRecording(): Promise<{ summary: RecordSummary; markers: number[]; live: LiveTranscript | null }> {
  const s = useRecorder.getState();
  if (s.status !== "recording" && s.status !== "paused") throw new Error("not_recording");
  useRecorder.setState({ status: "stopping", elapsedBefore: recordedMs(s), runStartedAt: null });
  const live = s.live;
  live?.finishing();
  try {
    const summary = await invoke<RecordSummary>("record_stop");
    if (live) {
      live.summary = summary;
      // Rust always reports the end; this only guards against a lost event.
      window.setTimeout(() => live.end(), 120_000);
    }
    return { summary, markers: s.markers, live };
  } catch (e) {
    live?.end();
    throw e;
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
    s.live?.end();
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
