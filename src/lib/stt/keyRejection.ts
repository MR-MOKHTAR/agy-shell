/** Puts Google's reason for refusing a Gemini key in the user's words. */
import i18n from "@/i18n";

import type { KeyMeta } from "./api";

/** `reason` is what `markInvalid` stored: a code of geminiKeyErrors.ts, or older free text. */
export function keyRejectionText(reason: string): string {
  const key = `stt.keyReasons.${reason}`;
  return i18n.exists(key) ? i18n.t(key as never) : i18n.t("stt.keyReasons.other");
}

/** One line for each refused key: its label, its last characters and why. */
export function rejectedKeysText(keys: KeyMeta[], invalid: Record<string, string>): string {
  return keys
    .filter((k) => invalid[k.id])
    .map((k) => `${k.label} (${k.hint}): ${keyRejectionText(invalid[k.id])}`)
    .join("\n");
}
