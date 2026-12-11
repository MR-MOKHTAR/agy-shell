// Ported from the speech bot (src/services/groqTranscriptionPolicy.ts). Keep the two in step.
export type GroqTranscriptionLanguage = "fa" | "ar" | undefined;

/**
 * The language Whisper is told the audio is in. Whisper writes everything in
 * that language — told "fa", it turns an Arabic lesson into Persian — so the
 * hint follows what the sender's recordings are usually in
 * (services/sttLanguageProfile.ts) whenever that is known: Persian or Arabic is
 * named, anything else is left to Whisper's own detection. Without a history,
 * a Persian or Arabic interface decides, as before; other interface languages
 * keep Whisper's own detection.
 */
export function resolveGroqTranscriptionLanguage(
  userLanguage: string | null | undefined,
  usualRecordingLanguage?: string | null,
): GroqTranscriptionLanguage {
  if (usualRecordingLanguage) {
    return usualRecordingLanguage === "fa" || usualRecordingLanguage === "ar"
      ? usualRecordingLanguage
      : undefined;
  }
  if (userLanguage === "fa" || userLanguage === "ar") return userLanguage;
  return undefined;
}

/**
 * Whisper prompts work best as spelling/context examples. Keep this short (the
 * Groq limit is 224 tokens) and focused on vocabulary common in this bot.
 */
export function getGroqTranscriptionPrompt(
  language: GroqTranscriptionLanguage,
): string | undefined {
  if (language === "fa") {
    return "واژگان و املای مورد انتظار: قرآن کریم، آیه، سوره، حدیث، روایت، پیامبر، اهل‌بیت، فقه، اصول فقه، اجتهاد، حوزهٔ علمیه، ان‌شاءالله.";
  }
  if (language === "ar") {
    return "مفردات وتهجئات متوقعة: القرآن الكريم، الآية، السورة، الحديث، الرواية، النبي، أهل البيت، الفقه، أصول الفقه، الاجتهاد، الحوزة العلمية، إن شاء الله.";
  }
  return undefined;
}

/** Normalize layout plus the common Arabic/Persian glyph variants. */
export function normalizeGroqTranscript(
  transcript: string,
  language: GroqTranscriptionLanguage,
): string {
  let normalized = transcript
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+$/gm, "")
    .replace(/^[ \t]+/gm, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (language === "fa") {
    normalized = normalized
      .replace(/[يى]/g, "ی")
      .replace(/ك/g, "ک");
  }

  return normalized;
}
