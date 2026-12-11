/**
 * Runs a transcription with the engine chosen in settings (Gemini, Groq or the
 * local engine). agy itself is not handled here: it goes through run_agy.
 */
import { buildDirectTranscribePrompt, type TranscribeStyle } from "../tasks";
import { prepareAudio, releaseAudio, type Prepared } from "./api";
import type { SttEngine, SttSettings } from "./catalog";
import { runGemini } from "./gemini";
import { runGroq } from "./groq";
import { runLocal } from "./local";
import { SttError, type SttProgress, type SttResult, type SttRunControl } from "./types";

export * from "./types";
export * from "./catalog";

export interface TranscribeArgs {
  engine: Exclude<SttEngine, "agy">;
  path: string;
  /** The user's note about the recording (names, books, terms). */
  note?: string;
  style?: TranscribeStyle;
  settings: SttSettings;
  runId: string;
  control: SttRunControl;
  onProgress: (p: SttProgress) => void;
}

export async function transcribe(args: TranscribeArgs): Promise<SttResult> {
  const { engine, settings, control, onProgress } = args;
  let prepared: Prepared | null = null;
  try {
    onProgress({ stage: "prepare" });
    try {
      prepared = await prepareAudio(args.path, engine);
    } catch (e) {
      throw new SttError("audio_read", String(e));
    }
    if (control.cancelled) throw new SttError("cancelled");
    if (!prepared.parts.length) throw new SttError("audio_read");

    switch (engine) {
      case "gemini": {
        const custom = settings.geminiPrompt;
        return await runGemini({
          prepared,
          settings,
          control,
          onProgress,
          promptFor: (model) =>
            buildDirectTranscribePrompt(model.group === "primary" ? custom : "", args.style, args.note),
        });
      }
      case "groq":
        return await runGroq({ prepared, settings, control, onProgress });
      case "local":
        return await runLocal({ prepared, settings, control, runId: args.runId, onProgress });
    }
  } finally {
    releaseAudio(prepared);
  }
}
