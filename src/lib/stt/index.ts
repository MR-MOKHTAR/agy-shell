/**
 * Runs a transcription with the engine chosen in settings (Gemini, Groq, Cohere or the
 * local engine). agy itself is not handled here: it goes through run_agy.
 */
import { prepareAudio, releaseAudio, type Prepared } from "./api";
import type { SttEngine, SttSettings } from "./catalog";
import { runCohere } from "./cohere";
import { runGemini } from "./gemini";
import { runGroq } from "./groq";
import { runLocal } from "./local";
import { geminiTranscriptionPrompt, recordingLabels } from "./prompts";
import { SttError, type SttProgress, type SttResult, type SttRunControl } from "./types";

export * from "./types";
export * from "./catalog";

export interface TranscribeArgs {
  engine: Exclude<SttEngine, "agy">;
  path: string;
  /** The user's note about the recording (names, books, terms). */
  note?: string;
  settings: SttSettings;
  runId: string;
  control: SttRunControl;
  onProgress: (p: SttProgress) => void;
  /** The transcript so far, for engines that can show it while they work (Gemini, Groq). */
  onText?: (text: string) => void;
}

export async function transcribe(args: TranscribeArgs): Promise<SttResult> {
  const { engine, settings, control, onProgress } = args;
  const onText = args.onText ?? (() => {});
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
        const labels = recordingLabels(args.path, args.note);
        const durationSecs = prepared.durationSecs;
        return await runGemini({
          prepared,
          settings,
          control,
          runId: args.runId,
          onProgress,
          onText,
          promptFor: (model) =>
            geminiTranscriptionPrompt({ lite: model.group === "lite", durationSecs: durationSecs ?? undefined, style: settings.geminiStyle, labels }),
        });
      }
      case "groq":
        return await runGroq({ prepared, settings, control, onProgress, onText });
      case "cohere":
        return await runCohere({ prepared, settings, control, onProgress, onText });
      case "local":
        return await runLocal({ prepared, settings, control, runId: args.runId, onProgress });
    }
  } finally {
    releaseAudio(prepared);
  }
}
