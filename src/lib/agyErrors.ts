import i18n from "@/i18n";

/**
 * Error codes the Rust side puts at the start of its messages ("not_found: …"). The text after
 * the code is English detail for logs and the "Details" disclosure; the UI shows a translated
 * sentence for the code instead.
 */
export const AGY_ERROR_CODES = [
  "not_found",
  "timeout",
  "cwd_missing",
  "spawn_failed",
  "pty_failed",
  "api_key_mode",
  "quota_failed",
  "file_too_large",
] as const;

export type AgyErrorCode = (typeof AGY_ERROR_CODES)[number];

const CODE_RE = new RegExp(`^\\s*(?:Error:\\s*)?(${AGY_ERROR_CODES.join("|")}):\\s*`);

export interface ParsedAgyError {
  /** The code, or null for text that carries none (it is then shown as it is). */
  code: AgyErrorCode | null;
  /** The text after the code, or the whole text when there is no code. */
  detail: string;
}

export function parseAgyError(text: string | null | undefined): ParsedAgyError {
  const raw = (text ?? "").trim();
  const m = CODE_RE.exec(raw);
  if (!m) return { code: null, detail: raw };
  return { code: m[1] as AgyErrorCode, detail: raw.slice(m[0].length).trim() };
}

/** The sentence to show for an error from Rust: translated when it has a code, otherwise as it is. */
export function agyErrorMessage(text: string | null | undefined): string {
  const { code, detail } = parseAgyError(text);
  return code ? i18n.t(`errors.agy.${code}`) : detail;
}
