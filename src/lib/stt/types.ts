import type { SttEngine } from "./catalog";

/** Shared by every engine's run: the runner checks `cancelled` between steps. */
export interface SttRunControl {
  cancelled: boolean;
  /** Stops work that runs outside this process (the local engine, an upload, a stream). */
  onCancel?: () => void;
  /** Set by the turn that owns the run: ends the turn at once, without waiting for the work. */
  onAbort?: () => void;
}

export type SttProgress =
  | { stage: "prepare" }
  /** The audio is on its way to the service; `percent` is what was sent of this file or part. */
  | { stage: "upload"; model: string; key: string; percent: number; part?: number; parts?: number }
  /** The audio this key uploaded earlier is used again, without a new upload. */
  | { stage: "reuse"; model: string; key: string }
  /** The service has the audio: the model works on it, and may already write (see the text). */
  | { stage: "transcribe"; model: string; key?: string; attempt?: number; part?: number; parts?: number }
  | { stage: "retry"; model: string; key: string; attempt: number }
  /** Every key is busy or resting; the next try starts at `until` (a `Date.now()` time). */
  | { stage: "wait"; model: string; until: number }
  | { stage: "local"; model: string; percent: number }
  | {
      stage: "live";
      model: string;
      state: LiveStage;
      percent: number;
      attempt?: number;
      mic?: boolean;
      /** Seconds of audio waiting to be sent, while there is more than a second. */
      waitingSecs?: number;
      /**
       * Words Google may still change. They are kept apart from the message text, which holds
       * only finished words, and drawn muted after it.
       */
      interim?: string;
    };

/**
 * Where a Gemini Transcribe Live run stands, as the chat shows it. `mic` runs (written while
 * recording) have no percent; `stopped` is a recording whose live run gave up while the
 * recording goes on.
 */
export type LiveStage = "connecting" | "listening" | "rotating" | "retrying" | "finishing" | "stopped";

export interface SttResult {
  text: string;
  engine: Exclude<SttEngine, "agy">;
  model: string;
  modelLabel: string;
  keyLabel?: string;
  /** Set when no model gave a complete transcript and the best partial one is delivered: the reason it was judged incomplete. */
  incomplete?: string;
}

/**
 * A failure the chat shows in words. `code` picks the message (stt.errors.<code>);
 * `detail` is extra text from the service, shown under it.
 */
export class SttError extends Error {
  constructor(
    public code: string,
    public detail?: string,
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "SttError";
  }
}
