// Ported from the speech bot (src/services/geminiSttPolicy.ts) so the app and
// the bot judge a Gemini transcript the same way. Keep the two in step.
import {
  assessRepetition,
  isRestartRepetition,
  type RepetitionLoop,
} from "./repetition";

/**
 * Generation settings used only for speech-to-text calls.
 *
 * Gemini 3 models cannot disable thinking completely. Google recommends the
 * level-based API for these models, so STT uses MINIMAL instead of falling back
 * to the model default (medium on 3.5 Flash and high on 3 Flash Preview).
 * Gemini 2.5 Flash still supports the legacy zero-token thinking budget.
 */
export interface SttGenerationPolicy {
  temperature?: number;
  thinkingConfig?: {
    includeThoughts: false;
    thinkingBudget?: number;
    thinkingLevel?: "LOW" | "MINIMAL";
  };
}

export function isGemini3Model(model: string): boolean {
  return /^gemini-3(?:[.-]|$)/i.test(model);
}

/** Gemini 4 (Hydrogen, 2026-11-12): MINIMAL is refused ("not supported for this model"). */
export function isGemini4Model(model: string): boolean {
  return /^gemini-4(?:[.-]|$)/i.test(model);
}

export function getSttGenerationPolicy(model: string): SttGenerationPolicy {
  if (isGemini4Model(model)) {
    // Its lowest level is LOW: asked for MINIMAL it answers 400, and a 400
    // still counts against the key's day, so it is never sent MINIMAL first.
    return {
      thinkingConfig: {
        includeThoughts: false,
        thinkingLevel: "LOW",
      },
    };
  }
  if (isGemini3Model(model)) {
    // Gemini 3.x is tuned for its default sampling parameters. In particular,
    // Google recommends not overriding temperature on this model family.
    return {
      thinkingConfig: {
        includeThoughts: false,
        thinkingLevel: "MINIMAL",
      },
    };
  }

  if (/^gemini-2\.5(?:[.-]|$)/i.test(model)) {
    return {
      temperature: 0.1,
      thinkingConfig: {
        includeThoughts: false,
        thinkingBudget: 0,
      },
    };
  }

  // Preserve the previous deterministic STT sampling for unknown/non-thinking
  // models, but do not send them an unsupported thinkingConfig field.
  return { temperature: 0.1 };
}

/**
 * A controlled fallback for older Gemini 3 endpoints that reject MINIMAL.
 * LOW still prevents an accidental return to the expensive default effort.
 */
export function getSttThinkingFallbackPolicy(
  model: string,
): SttGenerationPolicy | undefined {
  if (!isGemini3Model(model)) return undefined;
  return {
    thinkingConfig: {
      includeThoughts: false,
      thinkingLevel: "LOW",
    },
  };
}

export function createSttCompletionMarker(): string {
  const nonce = crypto.randomUUID().split("-").join("").slice(0, 16).toUpperCase();
  return `[[STT_COMPLETE_${nonce}]]`;
}

/**
 * A normal STOP can still happen after the model transcribes only part of a
 * long recording. The marker is a positive end-of-audio signal: when the model
 * echoes it, the caller can trust the transcript without further checks. When
 * it is absent, completeness is judged by transcript density instead (see
 * assessSttCompletion).
 */
export function addSttCompletionInstruction(
  prompt: string,
  marker: string,
): string {
  return `${prompt.trimEnd()}

**END OF AUDIO MARKER — REQUIRED**:
- Continue listening and transcribing through the final audible moment of the recording.
- Do not stop after a section, pause, topic boundary, or apparent conclusion.
- Only after ALL speech through the actual end of the audio has been transcribed, append this exact control marker on its own final line: ${marker}
- Never output that marker before reaching the actual end, and never mention it anywhere else. Do not wrap it in backticks or add text after it.`;
}

/**
 * The few lines sent AFTER the audio (2026-11-11).
 *
 * The rules go out before the audio, and an hour-long lesson then puts some
 * 100,000 audio tokens between them and the first word the model writes.
 * Google's guidance for Gemini 3 is to give a long context first and the
 * instruction at the very end, with the essential constraints at the very
 * beginning; the request now does both. This repeats, in one breath, the three
 * rules whose failures reach users: the language of each passage, the whole
 * recording, and an answer that starts with the transcript.
 *
 * It names no language on purpose — a reminder that said "Persian" would push
 * an Arabic lesson towards Persian — and it does not mention the end marker:
 * the marker is trusted over the density check, so nothing should make a model
 * quicker to write it.
 *
 */
export const STT_CLOSING_REMINDER =
  "The recording is above. Write its transcript now, by the rules given before it: every passage in the language it was actually spoken in, never translated, and complete — nothing summarized, shortened or left out. Begin directly with the transcript: no introduction, no plan, no notes.";

export function sttClosingReminder(): string | null {
  return STT_CLOSING_REMINDER;
}

// ─── What a model wrote around the transcript ────────────────────────────────

/**
 * The reason an answer is rejected with when it opens with the model's own
 * notes and the place where the transcript starts cannot be told for certain.
 */
export const STT_MODEL_NOTES_REASON = "MODEL_NOTES";

const LATIN_LETTER = /[A-Za-z]/g;
const ANY_LETTER = /\p{L}/gu;

/** Share of the letters of `text` that are Latin; 0 for text without letters. */
function latinShare(text: string): number {
  const letters = text.match(ANY_LETTER)?.length ?? 0;
  if (letters === 0) return 0;
  return (text.match(LATIN_LETTER)?.length ?? 0) / letters;
}

/** "Sure, here is the transcript of the audio:" — one line, then the transcript. */
const PREFACE_LINE =
  /^\s*(?:(?:sure|certainly|okay|ok|of course)[,.!]?\s+)?(?:here(?:'s| is)\b[^\n]{0,200}|[^\n]{0,200}\btranscri(?:pt|ption)\b[^\n]{0,200}):[ \t]*\n+/i;

/** Words a model uses about its task and a speaker does not open a lesson with. */
const NOTES_VOCABULARY =
  /\b(?:the user wants|the audio is|transcri(?:be|bed|pt|ption)|language:|speaker:|control marker|completion marker|task performance|audio framing)\b/i;

/** How much of the answer's head is looked at for notes. */
const NOTES_HEAD_CHARS = 100;
/** A transcript this Latin at its end is an English (or mixed) recording: not judged. */
const NOTES_MAX_TAIL_LATIN = 0.15;
const NOTES_TAIL_CHARS = 3_000;
/** Notes that run past this share of the answer leave too little to trust. */
const NOTES_MAX_SHARE = 0.6;
/** The longest stretch of quoted lesson text between two lines of the notes. */
const NOTES_MAX_GAP_CHARS = 600;

export type ModelNotesFinding =
  | { kind: "none" }
  | { kind: "stripped"; text: string; removedChars: number }
  | { kind: "unclear" };

/**
 * Finds what a model wrote before the transcript, and removes it when the
 * place the transcript starts is certain.
 *
 * Seen Nov 9-11 2026: 3.8 Flash opened 21 of 199 whole-file transcripts with
 * planning notes in English — "The user wants a clean, punctuated transcript
 * of the Arabic audio lesson. Speaker: … Rules: … End marker required:
 * [[STT_COMPLETE_…]]" — from 300 characters to half the answer, with the
 * transcript following on the same line. 3.6 Flash and 3 Flash Preview wrote
 * "Certainly, here is the transcript…:". All of it was delivered.
 *
 * Only an answer in another script is judged: notes are English, so on a
 * recording whose transcript is itself Latin-script nothing here can tell
 * them from speech, and such an answer is left alone.
 *
 * The transcript starts after the LAST line of the notes, and that line is
 * recognised in one of two ways: it quotes the request's own end marker (the
 * notes end on "…append [[STT_COMPLETE_…]]" in half the cases, and the marker
 * is a nonce no speaker can say), or it is the last mostly-Latin line of the
 * block the notes form at the top. Anything less certain — notes that never
 * end, that leave less than 40% of the answer, or that are followed by more of
 * the same — is "unclear", and the caller rejects the answer rather than
 * deliver a guess. Measured on the 3,084 answers of Nov 9-11: 27 cut at the
 * right place, 1 unclear (10,000 characters of notes), none touched that had
 * no notes.
 */
export function findModelNotes(text: string, marker: string): ModelNotesFinding {
  const preface = PREFACE_LINE.exec(text);
  if (preface && latinShare(preface[0]) > 0.7 && latinShare(text.slice(-NOTES_TAIL_CHARS)) <= 0.5) {
    const rest = text.slice(preface[0].length);
    if (rest.trim() && !NOTES_VOCABULARY.test(rest.slice(0, NOTES_HEAD_CHARS))) {
      return { kind: "stripped", text: rest, removedChars: preface[0].length };
    }
  }

  const head = text.trimStart().slice(0, NOTES_HEAD_CHARS);
  if (latinShare(head) < 0.7) return { kind: "none" };
  if (!NOTES_VOCABULARY.test(text.slice(0, 600))) return { kind: "none" };
  if (latinShare(text.slice(-NOTES_TAIL_CHARS)) > NOTES_MAX_TAIL_LATIN) return { kind: "none" };

  const limit = Math.floor(text.length * NOTES_MAX_SHARE);
  let cut = -1;

  // 1. The notes quote the end marker; the transcript starts right after it.
  const core = markerCore(marker);
  if (core) {
    const quoted = text.lastIndexOf(core, limit);
    if (quoted >= 0) {
      const after = /^[\]`'".:)\s]*/.exec(text.slice(quoted + core.length));
      cut = quoted + core.length + (after?.[0].length ?? 0);
    }
  }

  // 2. The notes are one block from the top, in English with the odd quoted
  //    line of the lesson: they go on for as long as mostly-Latin lines keep
  //    coming with no more than NOTES_MAX_GAP_CHARS of anything else between
  //    them. A Latin line further on — an English term on a line of its own —
  //    is the transcript's, and is never taken for the notes' end.
  let offset = 0;
  for (const line of text.split("\n")) {
    if (offset > limit) break;
    // The notes' last line often runs straight into the transcript:
    // "…follow the speaker's exact words.أعوذ بالله من الشيطان الرجيم."
    const latinPart = /^.*[A-Za-z][^\p{L}\n]*/u.exec(line)?.[0] ?? "";
    const end = offset + latinPart.length;
    if (
      latinPart.trim().length >= 4 &&
      latinShare(latinPart) >= 0.5 &&
      end > cut &&
      offset - Math.max(cut, 0) <= NOTES_MAX_GAP_CHARS
    ) {
      cut = end;
    }
    offset += line.length + 1;
  }

  if (cut < 0 || cut > limit) return { kind: "unclear" };
  // A quote the notes opened around the lesson's first words is theirs.
  const rest = text.slice(cut).replace(/^[\s"'`]+/, "");
  const restHead = rest.slice(0, 400);
  if (!rest.trim() || latinShare(restHead) > 0.3 || NOTES_VOCABULARY.test(restHead)) {
    return { kind: "unclear" };
  }
  // More English further down means the block did not end where it seemed to:
  // the notes had gone on to quote the lesson at length and then resumed.
  const later = text.slice(cut, Math.max(cut, limit)).split("\n");
  if (later.some((line) => line.trim().length >= 40 && latinShare(line) >= 0.5)) {
    return { kind: "unclear" };
  }
  return { kind: "stripped", text: rest, removedChars: text.length - rest.length };
}

/** `[[STT_COMPLETE_AB12…]]` → `STT_COMPLETE_AB12…`: what survives a model's rewriting of the brackets. */
function markerCore(marker: string): string {
  return marker.replace(/^\[+/, "").replace(/\]+$/, "");
}

/**
 * The answer without its end marker, and whether the marker closed it.
 *
 * The marker is asked for as `[[STT_COMPLETE_…]]`, and the Lite models write
 * it back with one bracket, in backticks, or with a full stop after it — 42
 * answers of Nov 9-11 2026 were filed as "no marker" for that and delivered
 * with the marker in their text, mid-lesson where two parts were joined. The
 * nonce is what identifies it; the dressing is ignored.
 */
export function stripEndMarker(
  rawText: string,
  marker: string,
): { text: string; markerAtEnd: boolean } {
  const trimmed = rawText.trimEnd();
  const core = markerCore(marker);
  if (!core) return { text: trimmed, markerAtEnd: false };
  const at = trimmed.lastIndexOf(core);
  if (at < 0) return { text: trimmed, markerAtEnd: false };
  if (!/^[\]`'".\s]*$/.test(trimmed.slice(at + core.length))) {
    return { text: trimmed, markerAtEnd: false };
  }
  const before = trimmed.slice(0, at).replace(/[\[`'"]*$/, "");
  return { text: before.trimEnd(), markerAtEnd: true };
}

/**
 * What the repetition check found in one answer, for the attempt log. Absent
 * when the answer had no loop and no restart.
 */
export interface SttRepetitionFinding {
  loops: RepetitionLoop[];
  /** The answer ended inside a loop. */
  endsInLoop: boolean;
  /** The answer went back and wrote long stretches of the audio again. */
  restart: boolean;
  /** Length before anything was collapsed. */
  rawChars: number;
}

export type SttCompletionAssessment =
  | {
      complete: true;
      transcript: string;
      repetition?: SttRepetitionFinding;
      /** Characters of the model's own notes cut from before the transcript. */
      notesRemovedChars?: number;
    }
  | {
      complete: false;
      partialText: string;
      /** The answer opened with notes whose end could not be told (MODEL_NOTES). */
      modelNotes?: "unclear";
      notesRemovedChars?: number;
      reason: string;
      repetition?: SttRepetitionFinding;
    };

/**
 * The reason an answer that fell into a repetition loop is rejected with.
 * Deliberately not MAX_TOKENS even when the loop ran into the ceiling: a bigger
 * output budget would only let the same loop run longer (withTokenBudgetBump).
 */
export const STT_REPETITION_LOOP_REASON = "REPETITION_LOOP";

/**
 * The reason an answer is rejected with when its request carried no audio the
 * model could read. Its text is never kept as a partial: it is not a cut-off
 * transcript but one the model made up.
 */
export const STT_AUDIO_NOT_HEARD_REASON = "AUDIO_NOT_HEARD";

/**
 * Audio tokens per second below which the model cannot have heard the audio.
 * Heard audio costs ~25 tokens a second on Gemini 3 and ~32 on 2.5 (this bot's
 * attempts, 2026-10-09). An answer billed for the prompt alone, with ~0 audio
 * tokens, was a transcript the model invented — on a half-hour WMA, a
 * different "lesson" each time it was sent, in Persian or in Arabic.
 */
export const STT_MIN_AUDIO_TOKENS_PER_SEC = 5;

/** Shorter audio is not judged: its expected token count is within the estimate's error. */
export const STT_AUDIO_CHECK_MIN_SECONDS = 30;

/**
 * A deliberately LOW estimate of what the prompt's own text costs in tokens,
 * for a reply without a per-modality breakdown. The transcription prompt plus
 * its completion block — 9,837 characters, nearly all English — was billed
 * 2,334 tokens (4.2 per token); Arabic-script text packs fewer per token. Low,
 * so that what is left over for the audio is never under-counted into a false
 * "not heard".
 */
export function estimatePromptTextTokens(text: string): number {
  let ascii = 0;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) < 128) ascii++;
  return Math.floor(ascii / 4.6 + (text.length - ascii) / 2.5);
}

/**
 * The audio tokens a request was billed for: the AUDIO (or VIDEO) entry of the
 * per-modality breakdown when Gemini sends one, otherwise the total minus the
 * prompt's text. Undefined when the reply carries no usage at all.
 */
export function measureAudioTokens(
  usage:
    | {
        promptTokenCount?: number;
        promptTokensDetails?: { modality?: string; tokenCount?: number }[];
      }
    | undefined,
  promptText: string,
): number | undefined {
  const total = Number(usage?.promptTokenCount);
  if (!Number.isFinite(total) || total <= 0) return undefined;
  const details = Array.isArray(usage?.promptTokensDetails)
    ? usage.promptTokensDetails
    : [];
  let media = 0;
  let text = 0;
  for (const d of details) {
    const n = Number(d?.tokenCount) || 0;
    if (d?.modality === "AUDIO" || d?.modality === "VIDEO") media += n;
    else if (d?.modality === "TEXT") text += n;
  }
  if (media > 0) return media;
  if (text > 0) return Math.max(0, total - text);
  return Math.max(0, total - estimatePromptTextTokens(promptText));
}

/** True when the request plainly carried no audio the model could read. */
export function isAudioNotHeard(
  audioTokens: number | undefined,
  audioDurationSeconds: number | undefined,
): boolean {
  if (audioTokens === undefined) return false;
  if (
    typeof audioDurationSeconds !== "number" ||
    !Number.isFinite(audioDurationSeconds) ||
    audioDurationSeconds < STT_AUDIO_CHECK_MIN_SECONDS
  ) {
    return false;
  }
  return audioTokens < STT_MIN_AUDIO_TOKENS_PER_SEC * audioDurationSeconds;
}

/**
 * The density check only applies above this duration. Short clips never
 * exhibited the premature-STOP bug and legitimately produce few characters.
 */
export const SUSPECTED_TRUNCATION_MIN_DURATION_S = 180;

/**
 * Floor on effective transcript chars per audio second below which a
 * marker-less STOP is treated as a suspected truncation. Normal speech runs
 * ~10-14 chars/sec in Persian/Arabic script and rarely drops below ~5-8 even
 * for slow, pause-heavy recordings; only music or mostly-silent audio sits
 * under 4.
 */
export const SUSPECTED_TRUNCATION_MIN_CHARS_PER_SEC = 4;

function resolveMinCharsPerSecond(): number {
  return SUSPECTED_TRUNCATION_MIN_CHARS_PER_SEC;
}

// CJK ideographs and syllabic scripts pack a full syllable/word into one
// codepoint, so a complete Chinese transcript can run as low as ~3-5 raw
// chars/sec — right at the truncation floor. Weighting those codepoints keeps
// the density check calibrated to alphabetic scripts.
const CJK_CODEPOINT =
  /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]|[\ud840-\ud87f][\udc00-\udfff]/g;
const CJK_WEIGHT = 3;

function effectiveTranscriptLength(text: string): number {
  const cjkCount = text.match(CJK_CODEPOINT)?.length ?? 0;
  return text.length + cjkCount * (CJK_WEIGHT - 1);
}

/** Script-weighted transcript density, for logging and the truncation check. */
export function computeSttCharsPerSecond(
  text: string,
  durationSeconds: number,
): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return 0;
  return effectiveTranscriptLength(text) / durationSeconds;
}

/**
 * Accept a transcript when the API reports a natural STOP and a real transcript
 * was produced. The end-of-audio marker is a positive signal that always wins
 * (and is stripped) — but it is not a hard requirement: several models, most
 * notably gemini-3.6-flash, reliably transcribe the whole recording and finish
 * at STOP without echoing the secret marker, and rejecting that output threw
 * away complete transcripts and rotated the model mid-job.
 *
 * The same models also sometimes STOP halfway through long audio, so a
 * marker-less STOP is only trusted when the transcript density is plausible
 * for the known audio duration; grossly sparse output is flagged as
 * SUSPECTED_TRUNCATION and routed into the existing truncation/rotation path.
 * Every genuine non-STOP terminal reason (MAX_TOKENS, SAFETY, RECITATION, …)
 * and a missing finish reason are still treated as incomplete.
 *
 * Before any of that, the text is read for repetition (sttRepetition.ts). Loops
 * the model came back from are collapsed to one occurrence and the answer is
 * judged on what remains, so the density check sees the real length. An answer
 * that ENDS in a loop, or that wrote long stretches of the audio twice over, is
 * rejected as REPETITION_LOOP whatever the finish reason, the end marker
 * included: the model lost its place, the audio after that point was never
 * transcribed, and a model that has started going round is no witness to where
 * it stopped. A loop that really was only a closing formula costs a retry, and
 * the collapsed text is still there as the partial if nothing does better.
 *
 * First of all, an answer to a request that carried no audio the model could
 * read (`audioTokens`, see isAudioNotHeard) is rejected as AUDIO_NOT_HEARD with
 * an empty partial, end marker or not: there was nothing to transcribe, so the
 * text can only have been invented, and it must never reach the user.
 */
export function assessSttCompletion(
  rawText: string,
  finishReason: string | undefined,
  marker: string,
  audioDurationSeconds?: number,
  audioTokens?: number,
): SttCompletionAssessment {
  if (isAudioNotHeard(audioTokens, audioDurationSeconds)) {
    return {
      complete: false,
      partialText: "",
      reason: STT_AUDIO_NOT_HEARD_REASON,
    };
  }

  const { text: textWithoutMarker, markerAtEnd } = stripEndMarker(rawText, marker);
  const normalizedReason = finishReason?.toUpperCase();

  // The model's own notes before the transcript: cut where the transcript's
  // start is certain, otherwise the answer is not one to deliver.
  const notes = findModelNotes(textWithoutMarker, marker);
  if (notes.kind === "unclear") {
    return {
      complete: false,
      partialText: textWithoutMarker,
      reason: STT_MODEL_NOTES_REASON,
      modelNotes: "unclear",
    };
  }
  const uncollapsedText = notes.kind === "stripped" ? notes.text : textWithoutMarker;

  const loopCheck = assessRepetition(uncollapsedText);
  const partialText = loopCheck.collapsed;
  const knownDuration =
    typeof audioDurationSeconds === "number" &&
    Number.isFinite(audioDurationSeconds) &&
    audioDurationSeconds > SUSPECTED_TRUNCATION_MIN_DURATION_S;
  const charsPerSecond = knownDuration
    ? computeSttCharsPerSecond(partialText, audioDurationSeconds)
    : 0;
  const restart = knownDuration && isRestartRepetition(partialText, charsPerSecond);
  const repetition: SttRepetitionFinding | undefined =
    loopCheck.loops.length > 0 || restart
      ? {
          loops: loopCheck.loops,
          endsInLoop: loopCheck.endsInLoop,
          restart,
          rawChars: uncollapsedText.length,
        }
      : undefined;
  const withFinding = (
    verdict: SttCompletionAssessment,
  ): SttCompletionAssessment => ({
    ...verdict,
    ...(repetition ? { repetition } : {}),
    ...(notes.kind === "stripped" ? { notesRemovedChars: notes.removedChars } : {}),
  });

  if (restart || loopCheck.endsInLoop) {
    return withFinding({
      complete: false,
      partialText,
      reason: STT_REPETITION_LOOP_REASON,
    });
  }

  if (normalizedReason !== "STOP") {
    return withFinding({
      complete: false,
      partialText,
      reason: normalizedReason || "MISSING_FINISH_REASON",
    });
  }

  if (!partialText.trim()) {
    return withFinding({
      complete: false,
      partialText: "",
      reason: "EMPTY_TRANSCRIPT",
    });
  }

  if (
    !markerAtEnd &&
    knownDuration &&
    charsPerSecond < resolveMinCharsPerSecond()
  ) {
    return withFinding({
      complete: false,
      partialText,
      reason: "SUSPECTED_TRUNCATION",
    });
  }

  return withFinding({ complete: true, transcript: partialText });
}
