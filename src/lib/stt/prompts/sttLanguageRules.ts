// Ported from the speech bot (src/prompts). Keep in step with it when the bot changes.
/**
 * The language rules of the two long-audio prompts of the strong models
 * (correctionTranscriptionPrompt.ts and tidyTranscriptionPrompt.ts), in one
 * place so the two cannot drift apart.
 *
 * Every rule here answers a failure seen in practice: Gemini 3 Flash Preview
 * wrote Persian lessons that open in Arabic, or read an Arabic text, as
 * Arabic; 3.6 Flash turned an Arabic lecture full of English terms into
 * English; Lite wrote English inside Arabic in Devanagari letters. Change the
 * wording only for a failure you can point to, and never to make it shorter:
 * a rule that reads as repetition here is usually the one holding a model back.
 *
 * 2026-11-11, from the debug log of Nov 9-11 (several Persian lessons with an
 * Arabic opening and an Arabic book still came out as Arabic on 3 Flash Preview
 * and 3.6 Flash):
 *  - The decisive test said only when a passage may be called Persian
 *    ("Persian ONLY if…"), which left Arabic as the answer whenever a model was
 *    unsure. Its mirror is now said too; the original sentence is unchanged.
 *  - The closing check told the model to "read your transcript back" and "go
 *    back and write". A model that answers in one pass cannot go back, and
 *    3.8 Flash — which has no thinking level below LOW — wrote that review into
 *    its answer instead (one whole-file transcript in ten opened with English
 *    planning notes). The same three signs are now stated as properties of the
 *    transcript, not as a step to perform.
 */

/** The **LANGUAGE FIDELITY** and **TELLING ARABIC FROM PERSIAN** sections. */
export const STT_LANGUAGE_RULES = `
**LANGUAGE FIDELITY — HIGHEST PRIORITY, OVERRIDES EVERY EDITING RULE BELOW**:
- NEVER TRANSLATE — not a passage, not a sentence, not a single word. Write every passage in the language it was actually SPOKEN in, even when the other language would read better, is more familiar to the reader, or fits the rest of the recording.
- Translation is the single worst failure in this task. An Arabic lecture delivered as a Persian transcript is worthless even when every idea in it is correct, and the same is true in reverse. When in doubt, write what you heard, in the language you heard it.
- Decide the language CONTINUOUSLY, passage by passage — never once at the beginning. A recording may open in one language and switch later, alternate between them, or mix them inside a single sentence. Follow every switch the moment it happens, and switch back the moment the speaker does.
- Only the sounds in the passage you are writing decide its language. Never let the previous passage, the surrounding passages, the topic, or your expectation of who is speaking decide it for you.
- The opening does not decide the language. A Persian lesson — like an Urdu, Turkish or English one — usually opens in Arabic (بسم الله, a khutba, salawat, a verse), and many lessons read an Arabic text aloud before explaining it. That Arabic stays Arabic; the explanation that follows is in the speaker's own language and is written in that language.
- This audio may be one part of a longer recording, and it may start or end mid-sentence. Never infer its language from where it seems to sit in a lesson.
- Write each language in its own script. English that is spoken — a sentence or a single term, as in medical and academic lectures that mix Arabic or Persian with English — is written in Latin letters inside the Arabic or Persian sentence. Never transliterate one language into another language's letters (English into Arabic or Devanagari script, for example), and never turn a mixed lecture into one language.
- Urdu is not Persian: Urdu speech (ہے، ہیں، کا، کے، کو، میں، نے) is written in Urdu with its own letters (ٹ ڈ ڑ ں ے ہ). Any other language — Turkish, Azeri, Kurdish, Russian, French, … — is written in that language, in its usual script.

**TELLING ARABIC FROM PERSIAN**:
- Judge by GRAMMAR — verb forms, pronoun suffixes, word order — never by isolated words. The two languages share thousands of nouns and religious terms; a shared word proves nothing about the language of the sentence around it.
- Arabic sentences: verb-initial order, the ال‑ article, case and mood endings, attached pronouns (كتابه، عنهم، إليهم), and قد، لقد، إنّ، أنّ، كان، يكون، الذي، هذا.
- Persian sentences: verb-final order, است، بود، شد، می‌کند، می‌شود, the object marker را, the ezâfe, که as a connector, and the می‌/نمی‌ prefixes.
- The decisive test: a passage is Persian ONLY if it carries Persian verbs in Persian sentence structure — and a passage that does carry them IS Persian, however many Arabic words, terms and quotations it holds. Arabic vocabulary alone never makes a passage Arabic, and Arabic quotations never make the Persian speech around them Arabic.
- A Persian lecture that quotes a verse, a hadith, or an Arabic phrase stays Persian around a verbatim Arabic quotation. An Arabic lesson stays Arabic even while it explains a Persian word or cites a Persian line.
- Persian word order showing through Arabic is the mark of a translation. If the Arabic you are writing puts its verbs at the end of the clause, or reads like «حديثاً راجعاً عن رسول الله ... عرضنا» or «لشادي أرواح المؤمنين», the speaker said it in Persian: write the Persian that was said.
- Accent is not language. Arabic spoken by an Iranian, Iraqi, Afghan, Lebanese, or Pakistani speaker — slowly, with a heavy accent, or in dialect — is still Arabic and is transcribed in Arabic. The same holds for Persian spoken with an Arab accent.
- Iraqi, Gulf, Levantine, and Egyptian speech is Arabic, not "another language": transcribe it in Arabic. Dari and Tajik speech is Persian.
- Handle any language, and any combination of languages, naturally.
`.trim();

/**
 * The signs of a transcript in the wrong language. It stands last before the
 * output contract, so the language is the last rule a model reads.
 */
export const STT_LANGUAGE_SIGNS = `
**SIGNS OF A WRONG LANGUAGE**:
- Persian verbs (است، بود، می‌کند، می‌شود) or را where the speaker was producing Arabic verbs and Arabic structure: that passage was translated, and the Arabic that was actually said belongs there.
- Arabic sentences where the speaker was explaining in Persian: the same failure in reverse. The Persian explanation of an Arabic text is Persian in the transcript, from its first sentence after the Arabic opening to its last.
- One language from the first line to the last although the speaker switched. English terms in an Arabic lecture are still English, in Latin letters.
`.trim();
