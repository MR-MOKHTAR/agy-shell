/**
 * What the app knows about each key's free allowance: requests sent today per
 * key and model, keys whose day or minute is spent, keys Google rejected for
 * good and models a key can no longer use. Kept apart from the chat store so a
 * backup or a settings reset never carries it.
 *
 * Google resets the free daily allowance at midnight Pacific time, so "today"
 * is the date there.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";

const MINUTE_MS = 60_000;
/** A model Google says is gone for a key is left alone this long before it is tried again. */
export const RETIRED_BLOCK_MS = 7 * 24 * 60 * 60 * 1000;

export function pacificDay(now = Date.now()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(now));
}

const pair = (keyId: string, model: string) => `${keyId}|${model}`;

interface UsageState {
  day: string;
  /** Requests sent today, per key and model. */
  counts: Record<string, number>;
  /** Key and model pairs whose day Google said is spent. */
  spent: Record<string, true>;
  /** Pairs resting until this time (a per-minute limit or an overloaded model). */
  cooldown: Record<string, number>;
  /** Recent request times per pair, for the per-minute guard. */
  recent: Record<string, number[]>;
  /** Keys Google rejected for good, with the reason. */
  invalid: Record<string, string>;
  /** Pairs whose model is retired for that key, until this time. */
  retired: Record<string, number>;
}

const EMPTY = (): UsageState => ({
  day: pacificDay(),
  counts: {},
  spent: {},
  cooldown: {},
  recent: {},
  invalid: {},
  retired: {},
});

export const useSttUsage = create<UsageState>()(
  persist(EMPTY, {
    name: "agyshell-stt-usage",
    version: 1,
  }),
);

/** Starts a new day's counts when the Pacific date has moved on. */
function rolled(): UsageState {
  const s = useSttUsage.getState();
  const today = pacificDay();
  if (s.day === today) return s;
  const next: UsageState = { ...s, day: today, counts: {}, spent: {}, recent: {} };
  useSttUsage.setState(next);
  return next;
}

export function usedToday(keyId: string, model: string): number {
  return rolled().counts[pair(keyId, model)] ?? 0;
}

export type Availability =
  | { ok: true }
  | { ok: false; why: "invalid" | "spent" | "limit" | "cooldown" | "retired" | "minute"; until?: number };

export function availability(keyId: string, model: string, dailyLimit: number, perMinute: number): Availability {
  const s = rolled();
  const p = pair(keyId, model);
  const now = Date.now();
  if (s.invalid[keyId]) return { ok: false, why: "invalid" };
  if ((s.retired[p] ?? 0) > now) return { ok: false, why: "retired", until: s.retired[p] };
  if (s.spent[p]) return { ok: false, why: "spent" };
  if (dailyLimit > 0 && (s.counts[p] ?? 0) >= dailyLimit) return { ok: false, why: "limit" };
  if ((s.cooldown[p] ?? 0) > now) return { ok: false, why: "cooldown", until: s.cooldown[p] };
  const recent = (s.recent[p] ?? []).filter((t) => now - t < MINUTE_MS);
  if (perMinute > 0 && recent.length >= perMinute) {
    return { ok: false, why: "minute", until: recent[0] + MINUTE_MS };
  }
  return { ok: true };
}

/**
 * The keys a run may use now. A rejection can be out of date (a new key takes a moment to
 * become active, a restriction gets fixed), so when no other key is left the rejected ones
 * are asked again instead of failing without a call.
 */
export function usableKeys<K extends { id: string }>(keys: K[], model: string, dailyLimit: number, perMinute: number): K[] {
  const checked = keys.map((key) => ({ key, a: availability(key.id, model, dailyLimit, perMinute) }));
  const ok = checked.filter((c) => c.a.ok);
  return (ok.length ? ok : checked.filter((c) => !c.a.ok && c.a.why === "invalid")).map((c) => c.key);
}

export function recordRequest(keyId: string, model: string) {
  const s = rolled();
  const p = pair(keyId, model);
  const now = Date.now();
  useSttUsage.setState({
    counts: { ...s.counts, [p]: (s.counts[p] ?? 0) + 1 },
    recent: { ...s.recent, [p]: [...(s.recent[p] ?? []).filter((t) => now - t < MINUTE_MS), now] },
  });
}

/** Gives back a request Google did no work for (a missing model). */
export function refundRequest(keyId: string, model: string) {
  const s = rolled();
  const p = pair(keyId, model);
  const n = s.counts[p] ?? 0;
  if (n > 0) useSttUsage.setState({ counts: { ...s.counts, [p]: n - 1 } });
}

export function markSpent(keyId: string, model: string) {
  const s = rolled();
  useSttUsage.setState({ spent: { ...s.spent, [pair(keyId, model)]: true } });
}

export function coolDown(keyId: string, model: string, ms: number) {
  const s = rolled();
  const p = pair(keyId, model);
  useSttUsage.setState({ cooldown: { ...s.cooldown, [p]: Math.max(s.cooldown[p] ?? 0, Date.now() + ms) } });
}

export function markRetired(keyId: string, model: string) {
  const s = rolled();
  useSttUsage.setState({ retired: { ...s.retired, [pair(keyId, model)]: Date.now() + RETIRED_BLOCK_MS } });
}

export function markInvalid(keyId: string, reason: string) {
  const s = rolled();
  useSttUsage.setState({ invalid: { ...s.invalid, [keyId]: reason } });
}

/** Takes back a rejection: Google accepted the key after all, or never refused the key itself. */
export function clearInvalid(keyId: string) {
  const { invalid } = useSttUsage.getState();
  if (!(keyId in invalid)) return;
  useSttUsage.setState({ invalid: Object.fromEntries(Object.entries(invalid).filter(([k]) => k !== keyId)) });
}

/** Called when the user tests a key and it works again, or removes it. */
export function clearKey(keyId: string) {
  const s = useSttUsage.getState();
  const drop = <T,>(rec: Record<string, T>) =>
    Object.fromEntries(Object.entries(rec).filter(([k]) => k !== keyId && !k.startsWith(`${keyId}|`)));
  useSttUsage.setState({
    invalid: drop(s.invalid),
    spent: drop(s.spent),
    cooldown: drop(s.cooldown),
    retired: drop(s.retired),
  });
}

export function resetUsage() {
  useSttUsage.setState(EMPTY());
}
