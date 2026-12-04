/**
 * Clamping limits and defaults for batch processing settings.
 * Shared by the Settings store, job creation, and the batch runner.
 */

export const BATCH_LIMITS = {
  concurrency: [1, 3],
  delaySec: [3, 120],
  retries: [0, 3],
  chunkWords: [1500, 8000],
} as const;

export type BatchLimitKey = keyof typeof BATCH_LIMITS;

export const BATCH_DEFAULTS = {
  concurrency: 1,
  delaySec: 12,
  jitter: true,
  retries: 2,
  chunkWords: 4000,
  skipDone: true,
} as const;

/**
 * Clamp a numeric batch setting to its safe `[min, max]` integer range.
 * Non-finite inputs fall back to the default for that setting.
 */
export function clampSetting(key: BatchLimitKey, value: number): number {
  const [min, max] = BATCH_LIMITS[key];
  if (!Number.isFinite(value)) return BATCH_DEFAULTS[key];
  return Math.max(min, Math.min(max, Math.round(value)));
}
