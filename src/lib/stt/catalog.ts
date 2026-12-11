/**
 * The speech-to-text engines the app can use besides agy, and their models.
 *
 * The Gemini list and its order follow the speech bot (src/utils/models.ts):
 * the first group is tried first, the next model takes over when a model's day
 * is spent on every key, and Lite is the last resort.
 */
import type { SttPromptStyle } from "./prompts";

export type SttEngine = "agy" | "gemini" | "groq" | "local";

export const STT_ENGINES: SttEngine[] = ["agy", "gemini", "groq", "local"];

export type GeminiGroup = "primary" | "transcribe" | "lite";

export interface GeminiModelDef {
  id: string;
  label: string;
  group: GeminiGroup;
  /** Free requests per key (project) per day, reset at midnight Pacific time. */
  dailyLimit: number;
  /** Requests per key per minute the app keeps under, below Google's own limit. */
  perMinute: number;
  /** `generate` = generateContent with a prompt; `interactions` = the transcription model's API. */
  api: "generate" | "interactions";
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
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite", group: "lite", dailyLimit: 500, perMinute: 10, api: "generate" },
];

/**
 * Gemini's live transcription model, used only while recording from the microphone: it hears
 * the audio as it is spoken over a WebSocket session (see src-tauri/src/stt/live.rs) and is
 * never asked to transcribe a file, so it is not in GEMINI_MODELS.
 */
export const GEMINI_LIVE_MODEL = { id: "gemini-transcribe-live-1", label: "Gemini Transcribe Live 1" } as const;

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

/** Labels for the downloadable local models (ids come from the Rust catalog). */
export const LOCAL_MODEL_LABELS: Record<string, string> = {
  "cohere2-nano-q8": "Cohere Transcribe 2 Nano (Q8)",
  "cohere2-nano-q4": "Cohere Transcribe 2 Nano (Q4)",
  "cohere2-q4": "Cohere Transcribe 2 (Q4)",
  "cohere2-q8": "Cohere Transcribe 2 (Q8)",
  "whisper-turbo-q5": "Whisper Large v3 Turbo (Q5)",
  "whisper-large-v3-q5": "Whisper Large v3 (Q5)",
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
export type LiveLanguage = "auto" | "fa" | "ar" | "en";
export const LIVE_LANGUAGES: LiveLanguage[] = ["auto", "fa", "ar", "en"];

export interface GeminiModelPref {
  id: string;
  enabled: boolean;
}

export interface SttSettings {
  engine: SttEngine;
  /** Order and on/off of the Gemini models; the run walks them top to bottom. */
  geminiModels: GeminiModelPref[];
  /** Long-audio prompt of the strong Gemini models, as in the speech bot: tidy, or the classic correction prompt. */
  geminiStyle: SttPromptStyle;
  transcribeMode: TranscribeMode;
  groqModel: string;
  groqLanguage: GroqLanguage;
  localEngine: string;
  localModel: string;
  localDevice: LocalDevice;
  localLanguage: string;
  /** 0 = let the engine decide. */
  localThreads: number;
  /** With Gemini, a microphone recording is transcribed live by Gemini Transcribe Live. */
  liveRecording: boolean;
  liveLanguage: LiveLanguage;
  /** Microphone name; "" = the system default. */
  recordDevice: string;
  /** Folder for recordings; "" = the app's default folder. */
  recordFolder: string;
  recordDenoise: boolean;
  recordAutoGain: boolean;
  /** Stop after this many minutes without speech; 0 = never. */
  autoStopSilenceMin: number;
  /** Stop after this many minutes of recording; 0 = never. */
  autoStopMaxMin: number;
}

export const DEFAULT_STT_SETTINGS: SttSettings = {
  engine: "agy",
  geminiModels: GEMINI_MODELS.map((m) => ({ id: m.id, enabled: true })),
  geminiStyle: "tidy",
  transcribeMode: "verbatim",
  groqModel: "whisper-large-v3-turbo",
  groqLanguage: "auto",
  localEngine: "",
  localModel: "cohere2-nano-q8",
  localDevice: "auto",
  localLanguage: "auto",
  localThreads: 0,
  liveRecording: true,
  liveLanguage: "auto",
  recordDevice: "",
  recordFolder: "",
  recordDenoise: true,
  recordAutoGain: true,
  autoStopSilenceMin: 3,
  autoStopMaxMin: 0,
};

/** Fills gaps in stored settings, keeps the user's model order and adds models new to this version. */
export function normalizeSttSettings(raw: Partial<SttSettings> | undefined): SttSettings {
  const merged: SttSettings = { ...DEFAULT_STT_SETTINGS, ...(raw ?? {}) };
  if (!STT_ENGINES.includes(merged.engine)) merged.engine = "agy";
  const known = new Set(GEMINI_MODELS.map((m) => m.id));
  const seen = new Set<string>();
  const prefs: GeminiModelPref[] = [];
  for (const p of Array.isArray(merged.geminiModels) ? merged.geminiModels : []) {
    if (p && known.has(p.id) && !seen.has(p.id)) {
      seen.add(p.id);
      prefs.push({ id: p.id, enabled: p.enabled !== false });
    }
  }
  for (const m of GEMINI_MODELS) if (!seen.has(m.id)) prefs.push({ id: m.id, enabled: true });
  merged.geminiModels = prefs;
  if (!GROQ_MODELS.some((m) => m.id === merged.groqModel)) merged.groqModel = DEFAULT_STT_SETTINGS.groqModel;
  if (!["auto", "fa", "ar"].includes(merged.groqLanguage)) merged.groqLanguage = "auto";
  if (!["auto", "cpu", "gpu"].includes(merged.localDevice)) merged.localDevice = "auto";
  if (merged.transcribeMode !== "smart") merged.transcribeMode = "verbatim";
  if (!Number.isFinite(merged.localThreads) || merged.localThreads < 0) merged.localThreads = 0;
  if (merged.geminiStyle !== "classic") merged.geminiStyle = "tidy";
  merged.liveRecording = merged.liveRecording !== false;
  if (!LIVE_LANGUAGES.includes(merged.liveLanguage)) merged.liveLanguage = "auto";
  if (typeof merged.recordDevice !== "string") merged.recordDevice = "";
  if (typeof merged.recordFolder !== "string") merged.recordFolder = "";
  merged.recordDenoise = merged.recordDenoise !== false;
  merged.recordAutoGain = merged.recordAutoGain !== false;
  for (const k of ["autoStopSilenceMin", "autoStopMaxMin"] as const) {
    const v = Number(merged[k]);
    merged[k] = Number.isFinite(v) && v >= 0 ? Math.min(600, Math.round(v)) : DEFAULT_STT_SETTINGS[k];
  }
  delete (merged as { geminiPrompt?: unknown }).geminiPrompt;
  return merged;
}

/** Languages the Cohere model writes; any other choice runs it on auto-detect. */
export const COHERE_LANGUAGES = ["ar", "de", "el", "en", "es", "fr", "it", "ja", "ko", "nl", "pl", "pt", "vi", "zh"];
