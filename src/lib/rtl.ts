// Text direction & locale-aware formatting helpers.

import i18n from "@/i18n";

const RTL_RANGES: [number, number][] = [
  [0x0590, 0x05ff],
  [0x0600, 0x065f],
  [0x066a, 0x06ef],
  [0x06fa, 0x08ff],
  [0xfb1d, 0xfdff],
  [0xfe70, 0xfeff],
];

export function isRtlChar(ch: string): boolean {
  const c = ch.codePointAt(0) ?? 0;
  return RTL_RANGES.some(([a, b]) => c >= a && c <= b);
}

const LETTER = /\p{L}/u;

export function rtlRatio(text: string): number | null {
  let r = 0;
  let l = 0;
  for (const ch of text) {
    if (!LETTER.test(ch)) continue;
    if (isRtlChar(ch)) r++;
    else l++;
  }
  return r + l ? r / (r + l) : null;
}

export function isRtl(text: string, fallback = true): boolean {
  const x = rtlRatio(text);
  return x === null ? fallback : x >= 0.4;
}

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";

export function fa(n: number | string): string {
  const s = String(n);
  const lang = i18n.language || "fa";
  if (lang.startsWith("en")) return s;
  const digits = lang.startsWith("ar") ? AR_DIGITS : FA_DIGITS;
  return s.replace(/\d/g, (d) => digits[Number(d)]);
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) {
    return i18n.t("units.bytes", { count: bytes, n: fa(bytes) });
  }
  if (bytes < 1024 * 1024) {
    return i18n.t("units.kb", { n: fa(Math.round(bytes / 1024)) });
  }
  return i18n.t("units.mb", { n: fa((bytes / 1024 / 1024).toFixed(1)) });
}

export function formatSeconds(s: number): string {
  s = Math.max(0, Math.round(s));
  if (s < 60) {
    return i18n.t("units.second", { count: s, n: fa(s) });
  }
  const m = Math.floor(s / 60);
  const r = s % 60;
  const minutes = i18n.t("units.minute", { count: m, n: fa(m) });
  if (!r) return minutes;
  const seconds = i18n.t("units.second", { count: r, n: fa(r) });
  return i18n.t("units.minutesAndSeconds", { minutes, seconds });
}

/** A compact duration for small labels: 17s, 1m 17s, 2m, 1h 05m. */
export function formatShortSeconds(s: number): string {
  s = Math.max(0, Math.round(s));
  if (s < 60) return i18n.t("units.shortSec", { n: fa(s) });
  const m = Math.floor(s / 60);
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return i18n.t("units.shortHourMin", { h: fa(h), m: fa(String(m % 60).padStart(2, "0")) });
  }
  const r = s % 60;
  if (!r) return i18n.t("units.shortMin", { m: fa(m) });
  return i18n.t("units.shortMinSec", { m: fa(m), s: fa(r) });
}

/** The Intl locale used for dates in each UI language. */
export function dateLocale(lang = i18n.language || "fa"): string {
  if (lang.startsWith("en")) return "en-US";
  if (lang.startsWith("ar")) return "ar-u-nu-arab";
  return "fa-IR";
}

/**
 * A long date in the UI language: "Wednesday, December 2, 2026", "چهارشنبه، ۱۱ آذر ۱۴۰۵",
 * "الأربعاء، ٢ ديسمبر ٢٠٢٦". For Persian and Arabic the parts are put in reading order with the
 * Arabic comma, because browsers disagree on (and Chromium gets wrong) the order for fa-IR.
 */
export function formatDate(date: Date | number, opts: { weekday?: boolean; lang?: string } = {}): string {
  const d = typeof date === "number" ? new Date(date) : date;
  const lang = opts.lang ?? (i18n.language || "fa");
  const fields: Intl.DateTimeFormatOptions = {
    ...(opts.weekday ? { weekday: "long" as const } : {}),
    day: "numeric",
    month: "long",
    year: "numeric",
  };
  try {
    const fmt = new Intl.DateTimeFormat(dateLocale(lang), fields);
    if (lang.startsWith("en")) return fmt.format(d);
    const part = (type: Intl.DateTimeFormatPartTypes) =>
      fmt.formatToParts(d).find((p) => p.type === type)?.value ?? "";
    const dayMonthYear = `${part("day")} ${part("month")} ${part("year")}`;
    return opts.weekday ? `${part("weekday")}، ${dayMonthYear}` : dayMonthYear;
  } catch {
    return d.toLocaleDateString();
  }
}

const CJK_CHAR_RE = /[぀-ヿ㐀-䶿一-鿿가-힯豈-﫿]/g;

/**
 * Count words in Persian, Arabic, Latin, and CJK text.
 * Space-delimited scripts split on whitespace; CJK characters count as ~0.5 words each.
 */
export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;

  const cjkMatches = trimmed.match(CJK_CHAR_RE);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;

  const withoutCjk = cjkCount > 0 ? trimmed.replace(CJK_CHAR_RE, " ").trim() : trimmed;
  const spacedTokens = withoutCjk ? withoutCjk.split(/\s+/).filter(Boolean).length : 0;

  return spacedTokens + Math.ceil(cjkCount / 2);
}
