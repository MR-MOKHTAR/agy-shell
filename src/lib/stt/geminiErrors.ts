/**
 * Sorting a failed Gemini call into what to do next, the way the speech bot
 * does it (apiKeyManager.ts: parseGeminiQuotaError and classifyKeyAttempt):
 *
 * - a spent day moves on to the next key, and to the next model once every key is spent;
 * - a per-minute limit rests that key briefly and tries the next one;
 * - an overloaded model (5xx, "high demand", a timeout) is tried again, then left for the next key;
 * - a key Google rejected for good is set aside for every model;
 * - a model retired for a key is set aside for that key.
 */
import { getPermanentGeminiKeyFailure, isRetiredModelForKey } from "./geminiKeyErrors";

export type GeminiFailure =
  | { kind: "daily" }
  | { kind: "rate_limit"; retryMs: number }
  | { kind: "overload" }
  | { kind: "invalid_key"; reason: string }
  | { kind: "retired" }
  | { kind: "unavailable" }
  | { kind: "location" }
  | { kind: "thinking_rejected" }
  | { kind: "fatal"; message: string };

/** Google's retryDelay ("26s", "1.5s", "800ms", or a protobuf Duration) in ms. */
function parseRetryDelayMs(raw: unknown): number {
  if (!raw) return 60_000;
  if (typeof raw === "object") {
    const d = raw as { seconds?: unknown; nanos?: unknown };
    const v = Number(d.seconds ?? 0) * 1000 + Number(d.nanos ?? 0) / 1e6;
    return Number.isFinite(v) && v >= 0 ? Math.ceil(v) : 60_000;
  }
  if (typeof raw !== "string") return 60_000;
  const ms = /^([0-9]+(?:\.[0-9]+)?)\s*ms$/i.exec(raw.trim());
  if (ms) return Math.ceil(parseFloat(ms[1]));
  const s = /^([0-9]+(?:\.[0-9]+)?)\s*s$/i.exec(raw.trim());
  if (s) return Math.ceil(parseFloat(s[1]) * 1000);
  return 60_000;
}

/** The message Google put in an error body, or the body itself. */
export function errorMessage(body: string): string {
  try {
    const parsed = JSON.parse(body);
    const msg = parsed?.error?.message;
    if (typeof msg === "string" && msg.trim()) return msg;
  } catch {
    // not JSON
  }
  return body.slice(0, 400);
}

function quotaKind(status: number, body: string, retryAfter: number | null): GeminiFailure {
  let details: any[] | null = null;
  try {
    const parsed = JSON.parse(body);
    details = parsed?.error?.details ?? null;
  } catch {
    // fall through to text matching
  }
  // 402 RESOURCE_EXHAUSTED: a prepaid balance at zero. Every key on that billing account is out until credit is added.
  if (status === 402 || /prepayment credits are depleted/i.test(body)) return { kind: "daily" };

  const ids: string[] = [];
  let retryRaw: unknown;
  if (Array.isArray(details)) {
    for (const d of details) {
      const type = typeof d?.["@type"] === "string" ? d["@type"] : "";
      if (type.includes("QuotaFailure") && Array.isArray(d.violations)) {
        for (const v of d.violations) {
          if (v?.quotaId) ids.push(String(v.quotaId));
          if (v?.quotaMetric) ids.push(String(v.quotaMetric));
        }
      }
      if (type.includes("RetryInfo") && d?.retryDelay) retryRaw = d.retryDelay;
    }
  }
  if (!retryRaw) {
    const rd = /"?retryDelay"?\s*[:=]\s*"?([\d.]+\s*m?s)"?/i.exec(body);
    if (rd) retryRaw = rd[1];
  }
  if (!retryRaw && retryAfter) retryRaw = `${retryAfter}s`;
  const haystack = ids.length ? ids.join(" ") : body;
  const delay = () => Math.max(parseRetryDelayMs(retryRaw), 15_000);
  // Both can appear together; a minute's reset cannot bring back a spent day.
  if (/per[\s_-]?day/i.test(haystack)) return { kind: "daily" };
  if (/per[\s_-]?minute/i.test(haystack) || retryRaw) return { kind: "rate_limit", retryMs: delay() };
  // No scope and no delay: rest the key for a minute rather than give up on its day.
  return { kind: "rate_limit", retryMs: 60_000 };
}

/** Sorts a non-2xx reply. */
export function classifyGeminiReply(status: number, body: string, retryAfter: number | null): GeminiFailure {
  const lower = body.toLowerCase();
  const permanent = getPermanentGeminiKeyFailure(body);
  if (permanent) return { kind: "invalid_key", reason: permanent };

  const isRateLimit = status === 429 || status === 402 || body.includes("RESOURCE_EXHAUSTED");
  if (isRateLimit) return quotaKind(status, body, retryAfter);

  if (lower.includes("user location is not supported")) return { kind: "location" };

  // The free tier is closed to this key's project: nothing this model can do for it.
  if (lower.includes("free tier is not available")) return { kind: "retired" };

  if (status === 404 || body.includes("NOT_FOUND")) {
    return isRetiredModelForKey(body) ? { kind: "retired" } : { kind: "unavailable" };
  }
  if (
    status === 400 &&
    (lower.includes("thinking") || lower.includes("thinkinglevel") || lower.includes("thinking_level"))
  ) {
    return { kind: "thinking_rejected" };
  }
  if (
    (lower.includes("model") && (lower.includes("not found") || lower.includes("not supported"))) ||
    lower.includes("unsupported model")
  ) {
    return { kind: "unavailable" };
  }
  if (
    status >= 500 ||
    status === 408 ||
    lower.includes("overloaded") ||
    lower.includes("unavailable") ||
    lower.includes("high demand") ||
    lower.includes("deadline")
  ) {
    return { kind: "overload" };
  }
  return { kind: "fatal", message: errorMessage(body) };
}
