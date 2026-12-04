import i18n from "@/i18n";
import type { ScannedFile } from "@/lib/batch-api";
import { estimateJobRequests } from "@/lib/jobs/planner";
import type { JobKind } from "@/lib/jobs/types";
import { fa, formatSeconds, isRtl } from "@/lib/rtl";

export function dateLocaleForLang(lang?: string): string {
  const l = lang || i18n.language || "fa";
  if (l.startsWith("en")) return "en-US";
  if (l.startsWith("ar")) return "ar";
  return "fa-IR";
}

/** True when a file name is predominantly Latin / LTR and should be wrapped in `<bdi dir="ltr">`. */
export function isLatinName(name: string): boolean {
  return /[A-Za-z]/.test(name) && !isRtl(name, false);
}

/** Format an integer with locale grouping separators and localized digits. */
export function formatCount(n: number): string {
  const rounded = Math.round(n);
  const lang = i18n.language || "fa";
  try {
    const formatted = new Intl.NumberFormat(lang.startsWith("en") ? "en-US" : "en-US").format(rounded);
    if (lang.startsWith("en")) return formatted;
    // Use Persian/Arabic thousands separator for RTL locales
    return fa(formatted.replace(/,/g, "٬"));
  } catch {
    return fa(rounded);
  }
}

/** Format a duration in seconds as a human-friendly phrase including hours when >= 60m. */
export function formatDurationLong(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 3600) {
    return formatSeconds(s);
  }
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const hours = i18n.t("batch.units.hour", { n: fa(h) });
  if (m === 0) return hours;
  const minutes = i18n.t("units.minute", { count: m, n: fa(m) });
  return i18n.t("batch.units.hoursAndMinutes", { hours, minutes });
}

/** Format a duration in seconds as compact clock digits (`mm:ss` or `h:mm:ss`) for list rows. */
export function formatDurationClock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const pad = (v: number) => String(v).padStart(2, "0");
  const raw = h > 0 ? `${h}:${pad(m)}:${pad(rem)}` : `${m}:${pad(rem)}`;
  return fa(raw);
}

/** Format milliseconds as a calm duration string (`formatDurationLong`). */
export function formatElapsedMs(ms: number): string {
  return formatDurationLong(Math.max(0, ms) / 1000);
}

/** Format milliseconds as a compact clock string (`m:ss` or `h:mm:ss`) for narrow stat tiles. */
export function formatElapsedCompactMs(ms: number): string {
  const secs = ms > 0 ? Math.max(1, Math.round(ms / 1000)) : 0;
  return formatDurationClock(secs);
}

/** Format a rough estimate duration (rounded to nearest minute when >= 2m). */
function formatRoughDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return i18n.t("batch.units.lessThanMinute");
  if (s < 3600) {
    const mins = Math.max(1, Math.round(s / 60));
    return i18n.t("units.minute", { count: mins, n: fa(mins) });
  }
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  if (m === 60) {
    return i18n.t("batch.units.hour", { n: fa(h + 1) });
  }
  const hours = i18n.t("batch.units.hour", { n: fa(h) });
  if (m === 0) return hours;
  const minutes = i18n.t("units.minute", { count: m, n: fa(m) });
  return i18n.t("batch.units.hoursAndMinutes", { hours, minutes });
}

/** Format an estimated `[minSecs, maxSecs]` range cleanly for display. */
export function formatTimeRange(minSecs: number, maxSecs: number): string {
  if (maxSecs <= 0) return "—";
  if (maxSecs < 60) return i18n.t("batch.units.lessThanMinute");
  const minLabel = formatRoughDuration(minSecs);
  const maxLabel = formatRoughDuration(maxSecs);
  if (minLabel === maxLabel) {
    return i18n.t("batch.units.aboutSingle", { time: maxLabel });
  }
  return i18n.t("batch.units.aboutRange", { min: minLabel, max: maxLabel });
}

/**
 * Estimate total wall-clock `[minSecs, maxSecs]` for a batch job:
 * - Audio: ~0.35× audio duration (±25% band) + optional auto-correct pass + rest delays.
 * - Documents: ~60–120s per 4000-word chunk (scaled by chunkWords) + rest delays.
 */
export function estimateBatchDurationRange(
  files: ReadonlyArray<Pick<ScannedFile, "kind" | "durationSecs" | "pages" | "words">>,
  kind: JobKind,
  opts: {
    concurrency: number;
    delaySec: number;
    chunkWords: number;
    autoCorrect?: boolean;
  },
): [number, number] {
  if (files.length === 0) return [0, 0];
  const conc = Math.max(1, Math.min(3, opts.concurrency || 1));
  const delay = Math.max(3, opts.delaySec || 12);
  const requests = estimateJobRequests(files, kind, {
    chunkWords: opts.chunkWords,
    autoCorrect: opts.autoCorrect,
  });
  const totalRestSecs = Math.max(0, requests - 1) * delay;

  if (kind === "transcribe") {
    let totalAudio = 0;
    for (const f of files) {
      totalAudio += f.durationSecs && f.durationSecs > 0 ? f.durationSecs : 180;
    }
    const baseWork = totalAudio * 0.35;
    const autoCorrectMin = opts.autoCorrect ? files.length * 18 : 0;
    const autoCorrectMax = opts.autoCorrect ? files.length * 35 : 0;
    const minWork = (baseWork * 0.78 + autoCorrectMin) / conc;
    const maxWork = (baseWork * 1.25 + autoCorrectMax) / conc;
    return [Math.round(minWork + totalRestSecs * 0.85), Math.round(maxWork + totalRestSecs * 1.15)];
  }

  // Documents: ~60–120 s per 4000-word chunk, scaled gently by chunk size.
  const scale = Math.max(0.45, Math.min(1.85, (opts.chunkWords || 4000) / 4000));
  const minWork = (requests * 60 * scale) / conc;
  const maxWork = (requests * 120 * scale) / conc;
  return [Math.round(minWork + totalRestSecs * 0.85), Math.round(maxWork + totalRestSecs * 1.15)];
}

/** Format a local clock time (e.g. 14:35) for quota resume / log entries. */
export function formatClockTime(ts: number, lang?: string): string {
  try {
    return new Intl.DateTimeFormat(dateLocaleForLang(lang), {
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleTimeString();
  }
}

/** Format a local clock time with seconds for activity logs. */
export function formatLogTime(ts: number, lang?: string): string {
  try {
    return new Intl.DateTimeFormat(dateLocaleForLang(lang), {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleTimeString();
  }
}

/** Short local date string for prefilling job titles. */
export function formatShortDate(ts = Date.now(), lang?: string): string {
  try {
    return new Intl.DateTimeFormat(dateLocaleForLang(lang), {
      month: "short",
      day: "numeric",
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleDateString();
  }
}
