import i18n from "@/i18n";
import { fa, formatDate } from "./rtl";

export interface QuotaBucket {
  id: string;
  name: string;
  description: string;
  window: string;
  remaining_fraction: number;
  reset_time?: string | null;
}

export interface QuotaGroup {
  name: string;
  description: string;
  buckets: QuotaBucket[];
}

export interface QuotaInfo {
  description?: string | null;
  groups: QuotaGroup[];
}

export interface GroupRemaining {
  remaining: number;
  limitingBucket?: QuotaBucket;
}

export type QuotaTone = "normal" | "warning" | "exhausted";

export const QUOTA_ERROR_RE =
  /quota|exhausted|rate limit|resource_exhausted|limit reached|prepaid balance|out of credits|سهمیه|الحصة/i;

/** Matches "api_key_mode: …" from Rust, older Persian text ("کلید API") and agy's own wording. */
export const API_KEY_MODE_RE = /^\s*api_key_mode:|کلید\s*api|gemini_api_key|api[_ ]key/i;

export const NOT_SIGNED_IN_RE =
  /(?:not\s+signed\s+in|sign[\s-]?in|log[\s-]?in(?:\s+with\s+google)?|open\s+this\s+link\s+in\s+a\s+browser\s+to\s+log\s+in|authorization\s+code|oauth|accounts\.google\.com|authenticat|unauthenticated|credential|\b401\b|auth(?!or))/i;

const MAX_TIMEOUT_MS = 2_147_483_000; // ~24.85 days (safely under 32-bit signed setTimeout max)

export function clampFraction(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

export function quotaTone(remaining: number): QuotaTone {
  const f = clampFraction(remaining);
  if (f <= 0) return "exhausted";
  if (f <= 0.25) return "warning";
  return "normal";
}

export function quotaPercent(remaining: number): number {
  const f = clampFraction(remaining);
  if (f <= 0) return 0;
  return Math.max(1, Math.min(100, Math.round(f * 100)));
}

export function isQuotaErrorText(text?: string | null): boolean {
  return !!text && QUOTA_ERROR_RE.test(text);
}

export function isApiKeyModeError(text?: string | null): boolean {
  return !!text && API_KEY_MODE_RE.test(text);
}

/**
 * A request that never reached Google (`dial tcp … i/o timeout`, a refused or reset connection).
 * Such text often names the sign-in host (`oauth2.googleapis.com`), but says nothing about
 * whether the user is signed in.
 */
export const NETWORK_ERROR_RE =
  /i\/o\s+timeout|dial\s+tcp|context\s+deadline\s+exceeded|connection\s+(?:refused|reset|timed\s+out)|no\s+such\s+host|network\s+is\s+unreachable|tls\s+handshake\s+timeout|network\s+error/i;

export function isNotSignedInError(text?: string | null): boolean {
  if (!text || isApiKeyModeError(text)) return false;
  // The marker comes from our own check of agy's sign-in notice: always a real "signed out".
  if (text.trimStart().startsWith("AUTH_REQUIRED:")) return true;
  if (NETWORK_ERROR_RE.test(text)) return false;
  return NOT_SIGNED_IN_RE.test(text);
}

/**
 * Effective remaining fraction for a group is the MIN of its buckets,
 * along with the bucket that currently limits it.
 */
export function groupRemaining(group: QuotaGroup): GroupRemaining {
  if (!group.buckets.length) {
    return { remaining: 1, limitingBucket: undefined };
  }
  let minBucket = group.buckets[0];
  let minVal = clampFraction(minBucket.remaining_fraction);
  for (let i = 1; i < group.buckets.length; i++) {
    const b = group.buckets[i];
    const v = clampFraction(b.remaining_fraction);
    if (v < minVal) {
      minVal = v;
      minBucket = b;
    }
  }
  return { remaining: minVal, limitingBucket: minBucket };
}

/**
 * Maps a model display family name (e.g. "Gemini 4 Neon") or CLI slug
 * (e.g. "gemini-4-neon-high", "claude-opus-5.5-medium") to its quota group.
 */
export function findQuotaGroupForModel(
  quota: QuotaInfo | null | undefined,
  displayFamilyOrSlug?: string | null,
): QuotaGroup | undefined {
  if (!quota?.groups.length) return undefined;
  const raw = displayFamilyOrSlug?.trim();
  if (!raw) return undefined;

  const hint = raw.toLowerCase();
  const hintClean = hint
    .replace(/[-_]+/g, " ")
    .replace(/\b(low|medium|high|xhigh|extra\s+high|max)\b/g, "")
    .replace(/\s+/g, " ")
    .trim();

  // 1. Direct match against group description ("Models within this group: ...")
  for (const g of quota.groups) {
    const hay = `${g.description} ${g.name}`.toLowerCase();
    if (hay.includes(hint)) return g;
    if (hintClean.length >= 3 && hay.includes(hintClean)) return g;
  }

  // 2. Check listed model names in description against hint (handles e.g. "Orchestrator (Gemini 4 Neon High)")
  for (const g of quota.groups) {
    const afterColon = g.description.includes(":") ? g.description.split(":").slice(1).join(":") : g.description;
    const listed = afterColon
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.length >= 3);
    for (const item of listed) {
      if (hint.includes(item) || (hintClean.length >= 3 && hintClean.includes(item))) {
        return g;
      }
    }
  }

  // 3. Keyword heuristics fallback
  const looksThirdParty = /(claude|gpt|sonnet|opus|haiku|openai|anthropic|\bo[134]\b)/i.test(hint);
  if (looksThirdParty) {
    const match = quota.groups.find(
      (g) =>
        /(claude|gpt|sonnet|opus|3p)/i.test(`${g.name} ${g.description}`) ||
        g.buckets.some((b) => b.id.toLowerCase().startsWith("3p")),
    );
    if (match) return match;
  }

  const looksGemini = /(gemini|neon|carbon|hydrogen|argon|flash|orchestrator)/i.test(hint);
  if (looksGemini) {
    const match = quota.groups.find(
      (g) =>
        /(gemini|neon|carbon|hydrogen|argon|orchestrator)/i.test(`${g.name} ${g.description}`) ||
        g.buckets.some((b) => b.id.toLowerCase().startsWith("gemini")),
    );
    if (match) return match;
  }

  return undefined;
}

/**
 * Returns a copy of `quota` with the limiting (smallest) bucket of the matched
 * group set to 0, so the UI immediately reflects an exhaustion error.
 */
export function markGroupExhausted(quota: QuotaInfo, modelHint: string): QuotaInfo {
  const target =
    findQuotaGroupForModel(quota, modelHint) ?? (quota.groups.length === 1 ? quota.groups[0] : undefined);
  if (!target || !target.buckets.length) return quota;

  const { limitingBucket } = groupRemaining(target);
  const bucketId = limitingBucket?.id;
  const bucketWindow = limitingBucket?.window;

  return {
    ...quota,
    groups: quota.groups.map((g) => {
      if (g !== target) return g;
      let zeroed = false;
      return {
        ...g,
        buckets: g.buckets.map((b, idx) => {
          const isTarget =
            !zeroed &&
            ((bucketId && b.id === bucketId) || (!bucketId && bucketWindow && b.window === bucketWindow) || (!limitingBucket && idx === 0));
          if (isTarget) {
            zeroed = true;
            return { ...b, remaining_fraction: 0 };
          }
          return b;
        }),
      };
    }),
  };
}

export function bucketLabelFa(bucket: QuotaBucket): string {
  const w = bucket.window.trim().toLowerCase();
  if (w === "5h") return i18n.t("quota.buckets.5h");
  if (w === "weekly") return i18n.t("quota.buckets.weekly");
  return bucket.name || bucket.window || bucket.id;
}

export function formatResetRelative(resetTime?: string | null, now = Date.now()): string | null {
  if (!resetTime) return null;
  const ts = Date.parse(resetTime);
  if (!Number.isFinite(ts)) return null;

  const diffMs = ts - now;
  if (diffMs <= 0) return i18n.t("quota.reset.imminent");
  if (diffMs < 60_000) return i18n.t("quota.reset.lessThanMinute");

  const totalMinutes = Math.round(diffMs / 60_000);
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const mins = totalMinutes % 60;

  if (days > 0 && hours > 0) {
    return i18n.t("quota.reset.inDouble", {
      first: i18n.t("quota.reset.day", { count: days, n: fa(days) }),
      second: i18n.t("quota.reset.hour", { count: hours, n: fa(hours) }),
    });
  }
  if (days > 0) {
    return i18n.t("quota.reset.inSingle", {
      part: i18n.t("quota.reset.day", { count: days, n: fa(days) }),
    });
  }
  if (hours > 0 && mins > 0) {
    return i18n.t("quota.reset.inDouble", {
      first: i18n.t("quota.reset.hour", { count: hours, n: fa(hours) }),
      second: i18n.t("quota.reset.minute", { count: mins, n: fa(mins) }),
    });
  }
  if (hours > 0) {
    return i18n.t("quota.reset.inSingle", {
      part: i18n.t("quota.reset.hour", { count: hours, n: fa(hours) }),
    });
  }
  const safeMins = Math.max(1, mins);
  return i18n.t("quota.reset.inSingle", {
    part: i18n.t("quota.reset.minute", { count: safeMins, n: fa(safeMins) }),
  });
}

export function formatUpdatedAt(ts?: number, now = Date.now()): string {
  if (!ts) return "—";
  const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
  if (diffSec < 15) return i18n.t("quota.updated.justNow");
  if (diffSec < 60) {
    return i18n.t("quota.updated.secondsAgo", { count: diffSec, n: fa(diffSec) });
  }
  if (diffSec < 3600) {
    const mins = Math.floor(diffSec / 60);
    return i18n.t("quota.updated.minutesAgo", { count: mins, n: fa(mins) });
  }
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const time = fa(`${hh}:${mm}`);
  // Older than today: add the date, so "at 09:12" never reads as this morning.
  const sameDay = d.toDateString() === new Date(now).toDateString();
  return i18n.t("quota.updated.atTime", { time: sameDay ? time : `${formatDate(d)} ${time}` });
}

/**
 * Returns the delay in ms (+5 s) until the earliest future `reset_time` across
 * all buckets, clamped to `setTimeout`'s 32-bit safe maximum (~24.8 days).
 */
export function earliestFutureResetDelayMs(
  quota: QuotaInfo | null | undefined,
  now = Date.now(),
): number | null {
  if (!quota?.groups.length) return null;
  let earliest: number | null = null;
  for (const g of quota.groups) {
    for (const b of g.buckets) {
      if (!b.reset_time) continue;
      const ts = Date.parse(b.reset_time);
      if (Number.isFinite(ts) && ts > now) {
        if (earliest === null || ts < earliest) {
          earliest = ts;
        }
      }
    }
  }
  if (earliest === null) return null;
  const delay = earliest - now + 5_000;
  return Math.min(Math.max(delay, 5_000), MAX_TIMEOUT_MS);
}
