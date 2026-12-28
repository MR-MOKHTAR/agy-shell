import type { useAgyStatus } from "@/hooks/use-agy-status";
import { findQuotaGroupForModel, groupRemaining } from "./quota";
import type { ResolvedModel } from "./models";

type Connection = Pick<ReturnType<typeof useAgyStatus.getState>, "info" | "checking" | "signedIn" | "apiKeyMode">;

export function agyConnectionIssue({ info, checking, signedIn, apiKeyMode }: Connection) {
  if (!info || checking) return null;
  if (!info.version || info.error) return info.path ? "broken" : "install";
  return signedIn === false && !apiKeyMode ? "login" : null;
}

/** An unrelated exhausted group should never warn about the user's chosen model. */
export function agyQuotaIssue(
  status: Pick<ReturnType<typeof useAgyStatus.getState>, "apiKeyMode" | "quota" | "quotaError">,
  model: Pick<ResolvedModel, "displayFamily" | "cliModel">,
) {
  const { apiKeyMode, quota, quotaError } = status;
  if (apiKeyMode) return null;
  if (quotaError) return { kind: "unverified" } as const;
  if (!quota?.groups.length) return null;
  const group = findQuotaGroupForModel(quota, model.displayFamily) ??
    findQuotaGroupForModel(quota, model.cliModel) ?? (quota.groups.length === 1 ? quota.groups[0] : undefined);
  if (!group) return null;
  const depleted = group.buckets.filter((b) => b.remaining_fraction <= 0);
  if (!depleted.length) return null;
  const resets = depleted.map((b) => Date.parse(b.reset_time ?? ""));
  const reset = resets.every(Number.isFinite) ? new Date(Math.max(...resets)).toISOString() : undefined;
  const alternative = quota.groups.some((g) => g !== group && g.buckets.length && groupRemaining(g).remaining > 0);
  return { kind: "exhausted", group: group.name, reset, alternative } as const;
}
