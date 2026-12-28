/**
 * The speech-to-text engines the app can use besides agy, and their models.
 *
 * The user picks one Gemini model and the run stays on it: keys take turns and
 * busy moments are retried, but another model never takes over on its own.
 */
import type { SttPromptStyle } from "./prompts";

export type SttEngine = "agy" | "gemini" | "groq" | "cohere" | "local";

/**
 * Engines in the order the menus show them: Gemini writes Persian and Arabic best, the local
 * engine works offline, Groq is quick, Cohere has no Persian, and agy is the older route.
 */
export const STT_ENGINES: SttEngine[] = ["gemini", "local", "groq", "cohere", "agy"];

export type GeminiGroup = "primary" | "transcribe" | "live" | "lite";

export interface GeminiModelDef {
  id: string;
  label: string;
  group: GeminiGroup;
  /** Free requests per key (project) per day, reset at midnight Pacific time. */
  dailyLimit: number;
  /** Requests per key per minute the app keeps under, below Google's own limit. */
  perMinute: number;
  /**
   * `generate` = generateContent with a prompt; `interactions` = the transcription model's API;
   * `live` = the Live API, fed the file (or the recording while it runs) over a WebSocket
   *   (src-tauri/src/stt/live.rs and live_core.rs).
   */
  api: "generate" | "interactions" | "live";
}

export const GEMINI_MODELS: GeminiModelDef[] = [
  { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen", group: "primary", dailyLimit: 20, perMinute: 4, api: "generate" },
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", group: "primary", dailyLimit: 20, perMinute: 4, api: "generate" },
  { id: "gemini-3.6-flash", label: "Gemini 3.6 Flash", group: "primary", dailyLimit: 20, perMinute: 4, api: "generate" },
  {
    id: "gemini-3-flash-preview",
    label: "Gemini 3 Flash Preview",
    group: "primary",
    dailyLimit: 20,
    perMinute: 4,
    api: "generate",
  },
  {
    id: "gemini-transcribe-1",
    label: "Gemini Transcribe 1",
    group: "transcribe",
    dailyLimit: 300,
    perMinute: 10,
    api: "interactions",
  },
  {
    // Google publishes no daily limit for the Live API; this cap only keeps the counter useful.
    id: "gemini-transcribe-live-1",
    label: "Gemini Transcribe Live 1",
    group: "live",
    dailyLimit: 1000,
    perMinute: 10,
    api: "live",
  },
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite", group: "lite", dailyLimit: 500, perMinute: 10, api: "generate" },
];

export function geminiModel(id: string): GeminiModelDef | undefined {
  return GEMINI_MODELS.find((m) => m.id === id);
}

export interface GroqModelDef {
  id: string;
  label: string;
}

export const GROQ_MODELS: GroqModelDef[] = [
  { id: "whisper-large-v3-turbo", label: "Whisper Large v3 Turbo" },
  { id: "whisper-large-v3", label: "Whisper Large v3" },
];

/** Cohere Transcribe on Cohere's API (https://docs.cohere.com/docs/transcribe). It does not know Persian. */
export const COHERE_MODELS: GroqModelDef[] = [
  { id: "cohere-transcribe-2.0", label: "Cohere Transcribe 2" },
  { id: "cohere-transcribe-2.0-nano", label: "Cohere Transcribe 2 Nano" },
];

/** Cohere trial keys allow 20 transcriptions a minute (and 1,000 calls a month). */
export const COHERE_PER_MINUTE = 20;

/** Audio languages offered for Cohere; "auto" lets the model detect it. */
export type CohereLanguage = "auto" | "ar" | "en";
export const COHERE_LANGUAGE_CHOICES: CohereLanguage[] = ["auto", "ar", "en"];

/** Labels for the downloadable local models (ids come from the Rust catalog). */
export const LOCAL_MODEL_LABELS: Record<string, string> = {
  "cohere2-nano-q8": "Cohere Transcribe 2 Nano (Q8)",
  "cohere2-nano-q4": "Cohere Transcribe 2 Nano (Q4)",
  "cohere2-q4": "Cohere Transcribe 2 (Q4)",
  "cohere2-q8": "Cohere Transcribe 2 (Q8)",
  "whisper-turbo-q5": "Whisper Large v3 Turbo (Q5)",
  "whisper-large-v3-q5": "Whisper Large v3 (Q5)",
  "whisper-turbo-fa": "Whisper Large v3 Turbo Persian (givia)",
  "tinyasr-fa": "TinyASR Persian",
  "tinyasr-ar": "TinyASR Arabic",
  "tinyasr-en-fa": "TinyASR English + Persian",
};

export const LOCAL_ENGINE_LABELS: Record<string, string> = {
  cpu: "CPU",
  vulkan: "GPU · Vulkan",
  cuda: "GPU · NVIDIA CUDA",
  metal: "GPU · Apple Metal",
};

export type GroqLanguage = "auto" | "fa" | "ar";
export type LocalDevice = "auto" | "cpu" | "gpu";
export type TranscribeMode = "verbatim" | "smart";
export type LiveLanguage = "auto" | "fa" | "ar" | "fa_ar" | "en";
export const LIVE_LANGUAGES: LiveLanguage[] = ["auto", "fa", "ar", "fa_ar", "en"];
/** BCP-47 codes the Live API takes for each choice (it lists only Egyptian Arabic). */
export const LIVE_LANGUAGE_CODES: Record<LiveLanguage, string[]> = {
  auto: [],
  fa: ["fa-IR"],
  ar: ["ar-EG"],
  // Both hints, for lessons that move between Persian and Arabic.
  fa_ar: ["fa-IR", "ar-EG"],
  en: ["en-US"],
};

/** Google takes up to 1,000 custom vocabulary terms (works best with about 100). */
export const LIVE_VOCABULARY_MAX = 1_000;

/** Words to recognise from lines of text: trimmed, without empties or repeats (case aside), at most 1,000. */
export function cleanVocabulary(lines: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of lines) {
    if (typeof line !== "string") continue;
    const word = line.trim();
    const key = word.toLowerCase();
    if (!word || seen.has(key)) continue;
    seen.add(key);
    out.push(word);
    if (out.length === LIVE_VOCABULARY_MAX) break;
  }
  return out;
}
/** How fast a file is fed to the Live model: 1 = as fast as it was spoken. */
export const LIVE_PACES = [1, 2, 4] as const;
export type LivePace = (typeof LIVE_PACES)[number];

export interface SttSettings {
  engine: SttEngine;
  /** The Gemini model that transcribes; the run never switches to another one. */
  geminiModel: string;
  /** Long-audio prompt of the strong Gemini models, as in the speech bot: tidy, or the classic correction prompt. */
  geminiStyle: SttPromptStyle;
  transcribeMode: TranscribeMode;
  groqModel: string;
  groqLanguage: GroqLanguage;
  cohereModel: string;
  cohereLanguage: CohereLanguage;
  localEngine: string;
  localModel: string;
  /** Explicit choices can include models awaiting download. Older settings preferred the first installed model. */
  localModelPinned?: boolean;
  localDevice: LocalDevice;
  localLanguage: string;
  /** 0 = let the engine decide. */
  localThreads: number;
  /** Language for Gemini Transcribe Live. */
  liveLanguage: LiveLanguage;
  /** Feeding speed for Gemini Transcribe Live. */
  livePace: LivePace;
  /** Words Gemini Transcribe Live should recognise (names, terms), one per entry. */
  liveVocabulary: string[];
  /** Microphone name; "" = the system default. */
  recordDevice: string;
  /** Folder for recordings; "" = the app's default folder. */
  recordFolder: string;
  recordDenoise: boolean;
  recordAutoGain: boolean;
  /** Recordings older than this many days are deleted; 0 = keep them all. */
  recordKeepDays: number;
  /** Stop after this many minutes without speech; 0 = never. */
  autoStopSilenceMin: number;
  /** Stop after this many minutes of recording; 0 = never. */
  autoStopMaxMin: number;
}

/** Choices for how long recordings are kept, in days; 0 = always. */
export const RECORD_KEEP_DAYS = [1, 7, 30, 0];

export const DEFAULT_STT_SETTINGS: SttSettings = {
  engine: "agy",
  geminiModel: "gemini-transcribe-1",
  geminiStyle: "tidy",
  transcribeMode: "verbatim",
  groqModel: "whisper-large-v3-turbo",
  groqLanguage: "auto",
  cohereModel: "cohere-transcribe-2.0",
  cohereLanguage: "auto",
  localEngine: "",
  localModel: "cohere2-nano-q8",
  localDevice: "auto",
  localLanguage: "auto",
  localThreads: 0,
  liveLanguage: "auto",
  livePace: 1,
  liveVocabulary: [],
  recordDevice: "",
  recordFolder: "",
  recordDenoise: true,
  recordAutoGain: true,
  recordKeepDays: 7,
  autoStopSilenceMin: 10,
  autoStopMaxMin: 0,
};

/** Fills gaps in stored settings, keeps the user's model order and adds models new to this version. */
export function normalizeSttSettings(raw: Partial<SttSettings> | undefined): SttSettings {
  const merged: SttSettings = { ...DEFAULT_STT_SETTINGS, ...(raw ?? {}) };
  if (!STT_ENGINES.includes(merged.engine)) merged.engine = "agy";
  // Older settings kept an ordered list; its first model that was on becomes the choice.
  const old = (raw as { geminiModels?: { id: string; enabled?: boolean }[] } | undefined)?.geminiModels;
  if (!raw?.geminiModel && Array.isArray(old)) {
    const first = old.find((p) => p && p.enabled !== false && geminiModel(p.id));
    if (first) merged.geminiModel = first.id;
  }
  if (!geminiModel(merged.geminiModel)) merged.geminiModel = DEFAULT_STT_SETTINGS.geminiModel;
  delete (merged as { geminiModels?: unknown }).geminiModels;
  if (!GROQ_MODELS.some((m) => m.id === merged.groqModel)) merged.groqModel = DEFAULT_STT_SETTINGS.groqModel;
  if (!["auto", "fa", "ar"].includes(merged.groqLanguage)) merged.groqLanguage = "auto";
  if (!COHERE_MODELS.some((m) => m.id === merged.cohereModel)) merged.cohereModel = DEFAULT_STT_SETTINGS.cohereModel;
  if (!COHERE_LANGUAGE_CHOICES.includes(merged.cohereLanguage)) merged.cohereLanguage = "auto";
  if (!["auto", "cpu", "gpu"].includes(merged.localDevice)) merged.localDevice = "auto";
  if (merged.transcribeMode !== "smart") merged.transcribeMode = "verbatim";
  if (!Number.isFinite(merged.localThreads) || merged.localThreads < 0) merged.localThreads = 0;
  if (merged.geminiStyle !== "classic") merged.geminiStyle = "tidy";
  if (!LIVE_LANGUAGES.includes(merged.liveLanguage)) merged.liveLanguage = "auto";
  if (!LIVE_PACES.includes(merged.livePace)) merged.livePace = 1;
  merged.liveVocabulary = Array.isArray(merged.liveVocabulary) ? cleanVocabulary(merged.liveVocabulary) : [];
  delete (merged as { liveRecording?: unknown }).liveRecording;
  if (typeof merged.recordDevice !== "string") merged.recordDevice = "";
  if (typeof merged.recordFolder !== "string") merged.recordFolder = "";
  merged.recordDenoise = merged.recordDenoise !== false;
  merged.recordAutoGain = merged.recordAutoGain !== false;
  if (!RECORD_KEEP_DAYS.includes(merged.recordKeepDays)) merged.recordKeepDays = DEFAULT_STT_SETTINGS.recordKeepDays;
  for (const k of ["autoStopSilenceMin", "autoStopMaxMin"] as const) {
    const v = Number(merged[k]);
    merged[k] = Number.isFinite(v) && v >= 0 ? Math.min(600, Math.round(v)) : DEFAULT_STT_SETTINGS[k];
  }
  delete (merged as { geminiPrompt?: unknown }).geminiPrompt;
  return merged;
}

/** Languages the Cohere model writes; any other choice runs it on auto-detect. */
export const COHERE_LANGUAGES = ["ar", "de", "el", "en", "es", "fr", "it", "ja", "ko", "nl", "pl", "pt", "vi", "zh"];
