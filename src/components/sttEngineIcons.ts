import { AudioWaveform, Cpu, Sparkles, SquareTerminal, Zap, type LucideIcon } from "lucide-react";

import type { SttEngine } from "@/lib/stt/catalog";

/**
 * Each engine has its own icon, so the chip never looks like the Transcribe task chip next
 * to it: agy is a CLI, Gemini Google's model, Groq the fast cloud service, Cohere a speech model,
 * local runs on device.
 */
export const ENGINE_ICON: Record<SttEngine, LucideIcon> = {
  agy: SquareTerminal,
  gemini: Sparkles,
  groq: Zap,
  cohere: AudioWaveform,
  local: Cpu,
};
