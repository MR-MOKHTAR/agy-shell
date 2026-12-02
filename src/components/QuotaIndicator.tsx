import { AlertTriangle, LogIn, LogOut, RefreshCw } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { isRtlLang } from "@/i18n";
import { resolveTaskModel } from "@/lib/models";
import {
  bucketLabelFa,
  clampFraction,
  earliestFutureResetDelayMs,
  findQuotaGroupForModel,
  formatResetRelative,
  formatUpdatedAt,
  groupRemaining,
  quotaPercent,
  quotaTone,
  type QuotaTone,
} from "@/lib/quota";
import { fa } from "@/lib/rtl";
import { useActiveTask, useApp } from "@/lib/store";
import { cn } from "@/lib/utils";

function QuotaRing({
  fraction,
  tone,
  placeholder = false,
  className,
}: {
  fraction: number;
  tone: QuotaTone;
  placeholder?: boolean;
  className?: string;
}) {
  const r = 6.2;
  const c = 2 * Math.PI * r;
  const filled = clampFraction(fraction);
  const offset = c * (1 - filled);

  return (
    <svg className={cn("size-3.5 shrink-0 -rotate-90", className)} viewBox="0 0 16 16" aria-hidden="true">
      <circle
        cx="8"
        cy="8"
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        className={placeholder ? "opacity-35" : "opacity-20"}
      />
      {!placeholder && filled > 0 && (
        <circle
          cx="8"
          cy="8"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          className={cn(
            "transition-[stroke-dashoffset] duration-300",
            tone === "normal" && "text-primary",
            tone === "warning" && "text-warning",
            tone === "exhausted" && "text-destructive",
          )}
        />
      )}
    </svg>
  );
}

function useQuotaData(now: number) {
  const bin = useApp((s) => s.settings.bin);
  const running = useApp((s) => s.running);
  const settingsModel = useApp((s) => s.settings.model);
  const settingsEffort = useApp((s) => s.settings.effort);
  const activeTask = useActiveTask();

  const checking = useAgyStatus((s) => s.checking);
  const infoLoaded = useAgyStatus((s) => s.info !== null);
  const hasAgy = useAgyStatus((s) => !!s.info?.version && !s.info.error);
  const signedIn = useAgyStatus((s) => s.signedIn);
  const apiKeyMode = useAgyStatus((s) => s.apiKeyMode);
  const account = useAgyStatus((s) => s.account);
  const accountPlan = useAgyStatus((s) => s.accountPlan);
  const openSetupDialog = useAgyStatus((s) => s.openSetupDialog);
  const requestLogout = useAgyStatus((s) => s.requestLogout);
  const probeAccountPlan = useAgyStatus((s) => s.probeAccountPlan);
  const models = useAgyStatus((s) => s.models);
  const quota = useAgyStatus((s) => s.quota);
  const quotaLoading = useAgyStatus((s) => s.quotaLoading);
  const quotaError = useAgyStatus((s) => s.quotaError);
  const quotaUpdatedAt = useAgyStatus((s) => s.quotaUpdatedAt);
  const loadQuota = useAgyStatus((s) => s.loadQuota);

  const resolved = useMemo(
    () => resolveTaskModel(activeTask, { model: settingsModel, effort: settingsEffort }, models),
    [activeTask, settingsModel, settingsEffort, models],
  );

  const matchedGroup = useMemo(() => {
    if (!quota?.groups.length) return undefined;
    return (
      findQuotaGroupForModel(quota, resolved.displayFamily) ??
      findQuotaGroupForModel(quota, resolved.cliModel)
    );
  }, [quota, resolved.displayFamily, resolved.cliModel]);

  const activeGroup = matchedGroup ?? quota?.groups[0];
  const activeSummary = useMemo(
    () => (activeGroup ? groupRemaining(activeGroup) : null),
    [activeGroup],
  );

  const hasData = !!quota && quota.groups.length > 0 && !!activeSummary;
  const isLoading = !infoLoaded || checking || quotaLoading;
  const tone: QuotaTone = activeSummary ? quotaTone(activeSummary.remaining) : "normal";
  const pct = activeSummary ? quotaPercent(activeSummary.remaining) : 0;
  const limitingReset = activeSummary?.limitingBucket?.reset_time
    ? formatResetRelative(activeSummary.limitingBucket.reset_time, now)
    : null;

  return {
    bin,
    running,
    hasAgy,
    signedIn,
    apiKeyMode,
    account,
    accountPlan,
    openSetupDialog,
    requestLogout,
    probeAccountPlan,
    quota,
    quotaLoading,
    quotaError,
    quotaUpdatedAt,
    loadQuota,
    resolved,
    activeGroup,
    activeSummary,
    hasData,
    isLoading,
    tone,
    pct,
    limitingReset,
  };
}

type QuotaData = ReturnType<typeof useQuotaData>;

function QuotaTooltipBody({ data }: { data: QuotaData }) {
  const { isLoading, hasData, signedIn, quotaError, activeGroup, activeSummary, tone, pct, limitingReset } = data;

  if (isLoading && !hasData) {
    return (
      <span>
        <Trans i18nKey="quota.loadingAgy" components={{ agy: <bdi dir="ltr" /> }} />
      </span>
    );
  }
  if (signedIn === false && !hasData) {
    return (
      <span>
        <Trans i18nKey="setup.cards.notSignedInTitle" components={{ google: <bdi dir="ltr" /> }} />
      </span>
    );
  }
  if (quotaError && !hasData) {
    return <span dir="auto">{quotaError}</span>;
  }
  if (hasData && activeGroup && activeSummary) {
    return (
      <>
        <span className="font-medium">
          {tone === "exhausted" ? (
            <Trans
              i18nKey="quota.groupExhausted"
              values={{ group: activeGroup.name }}
              components={{ bdi: <bdi dir="ltr" /> }}
            />
          ) : (
            <Trans
              i18nKey="quota.groupRemaining"
              values={{ group: activeGroup.name, value: fa(pct) }}
              components={{ bdi: <bdi dir="ltr" /> }}
            />
          )}
        </span>
        {limitingReset && <span className="text-[0.6875rem] opacity-85">{limitingReset}</span>}
      </>
    );
  }
  return (
    <span>
      <Trans i18nKey="quota.title" components={{ agy: <bdi dir="ltr" /> }} />
    </span>
  );
}

function QuotaPopoverBody({
  data,
  now,
  onClose,
}: {
  data: QuotaData;
  now: number;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const {
    bin,
    running,
    hasAgy,
    signedIn,
    apiKeyMode,
    account,
    accountPlan,
    openSetupDialog,
    requestLogout,
    probeAccountPlan,
    quota,
    quotaLoading,
    quotaError,
    quotaUpdatedAt,
    loadQuota,
    activeGroup,
    isLoading,
  } = data;

  const googleSignedIn = hasAgy && (signedIn === true || !!quota) && !apiKeyMode;

  useEffect(() => {
    if (googleSignedIn) {
      void probeAccountPlan(bin);
    }
  }, [googleSignedIn, probeAccountPlan, bin]);

  return (
    <>
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-foreground">
          <Trans i18nKey="quota.title" components={{ agy: <bdi dir="ltr" /> }} />
        </span>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={quotaLoading || !hasAgy}
              aria-label={t("quota.refresh")}
              onClick={() => void loadQuota(bin)}
              className="rounded-full text-muted-foreground hover:bg-foreground/8 hover:text-foreground"
            >
              <RefreshCw className={cn("size-3.5", quotaLoading && "animate-spin")} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t("quota.refresh")}</TooltipContent>
        </Tooltip>
      </div>

      {/* Body */}
      {quota && quota.groups.length > 0 ? (
        <div className="flex flex-col gap-2.5">
          {quota.groups.map((group) => {
            const isCurrent = group === activeGroup;
            return (
              <div
                key={group.name}
                className={cn(
                  "flex flex-col gap-2 rounded-xl border p-2.5 transition-colors",
                  isCurrent
                    ? "border-primary/25 bg-primary/6"
                    : "border-border/60 bg-foreground/[0.025]",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <bdi dir="ltr" className="truncate text-xs font-semibold text-foreground">
                    {group.name}
                  </bdi>
                  {isCurrent && (
                    <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-[0.625rem] font-medium text-primary">
                      {t("quota.currentModel")}
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-2">
                  {group.buckets.map((bucket) => {
                    const bFraction = clampFraction(bucket.remaining_fraction);
                    const bTone = quotaTone(bFraction);
                    const bPct = quotaPercent(bFraction);
                    const resetText = formatResetRelative(bucket.reset_time, now);

                    return (
                      <div key={bucket.id || `${group.name}-${bucket.window}`} className="flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate text-foreground/85">{bucketLabelFa(bucket)}</span>
                          <span
                            className={cn(
                              "shrink-0 font-medium tabular-nums",
                              bTone === "normal" && "text-foreground/90",
                              bTone === "warning" && "text-warning",
                              bTone === "exhausted" && "text-destructive",
                            )}
                          >
                            {bTone === "exhausted" ? t("quota.exhausted") : t("common.percent", { value: fa(bPct) })}
                          </span>
                        </div>
                        <div
                          className={cn(
                            "h-1.5 w-full overflow-hidden rounded-full",
                            bTone === "exhausted" ? "bg-destructive/15" : "bg-foreground/10",
                          )}
                        >
                          <div
                            className={cn(
                              "h-full rounded-full transition-[width] duration-300",
                              bTone === "normal" && "bg-primary",
                              bTone === "warning" && "bg-warning",
                              bTone === "exhausted" && "bg-destructive",
                            )}
                            style={{ width: `${Math.round(bFraction * 100)}%` }}
                          />
                        </div>
                        {resetText && (
                          <span className="text-[0.6875rem] text-muted-foreground">{resetText}</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : isLoading ? (
        <div className="flex items-center justify-center gap-2 py-5 text-xs text-muted-foreground">
          <Spinner className="size-3.5" />
          <span>{t("quota.loading")}</span>
        </div>
      ) : signedIn === false ? (
        <div className="flex flex-col items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/8 px-3 py-2.5 text-xs leading-5 text-foreground/85">
          <span>
            <Trans i18nKey="setup.cards.notSignedInTitle" components={{ google: <bdi dir="ltr" /> }} />
          </span>
          <Button
            type="button"
            size="xs"
            onClick={() => {
              onClose();
              openSetupDialog("login");
            }}
          >
            <LogIn data-icon="inline-start" />
            {t("setup.actions.connectAccount")}
          </Button>
        </div>
      ) : quotaError ? (
        <div
          className="rounded-xl border border-warning/25 bg-warning/8 px-2.5 py-2 text-xs leading-5 text-foreground/85"
          dir="auto"
        >
          {quotaError}
        </div>
      ) : (
        <div className="py-3 text-center text-xs text-muted-foreground">
          {t("quota.unavailable")}
        </div>
      )}

      {/* Footer */}
      {(quotaUpdatedAt ||
        (quotaError && quota) ||
        (hasAgy && (signedIn === true || !!quota) && !apiKeyMode)) && (
        <>
          <Separator />
          <div className="flex flex-col gap-1.5">
            {quotaUpdatedAt && (
              <div className="text-[0.6875rem] text-muted-foreground">
                {t("quota.lastUpdated", { time: formatUpdatedAt(quotaUpdatedAt, now) })}
              </div>
            )}
            {quotaError && quota && (
              <div
                className="flex items-start gap-1.5 text-[0.6875rem] leading-4 text-warning"
                dir="auto"
              >
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span>{quotaError}</span>
              </div>
            )}
            {googleSignedIn && (
              <div className="flex flex-col gap-1 pt-0.5">
                {account?.email && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <div className="max-w-full truncate px-1.5 text-[0.6875rem] text-muted-foreground select-text">
                        <bdi dir="ltr" className="font-mono">
                          {account.email}
                        </bdi>
                        {accountPlan && (
                          <>
                            <span className="mx-1 opacity-70">·</span>
                            <bdi dir="ltr" className="font-medium text-foreground/80">
                              {accountPlan}
                            </bdi>
                          </>
                        )}
                      </div>
                    </TooltipTrigger>
                    <TooltipContent>
                      <bdi dir="ltr" className="font-mono">
                        {accountPlan ? `${account.email} · ${accountPlan}` : account.email}
                      </bdi>
                    </TooltipContent>
                  </Tooltip>
                )}
                <div className="flex items-center justify-end gap-2">
                  {running ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span tabIndex={0} className="inline-flex">
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            disabled
                            className="h-6 px-1.5 text-[0.7rem] text-destructive"
                          >
                            <LogOut data-icon="inline-start" />
                            {t("setup.actions.signOut")}
                          </Button>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>{t("setup.logout.waitForRun")}</TooltipContent>
                    </Tooltip>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        onClose();
                        requestLogout();
                      }}
                      className="h-6 px-1.5 text-[0.7rem] text-destructive/85 hover:bg-destructive/10 hover:text-destructive"
                    >
                      <LogOut data-icon="inline-start" />
                      {t("setup.actions.signOut")}
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}

export const QuotaIndicator = memo(function QuotaIndicator() {
  const { t, i18n } = useTranslation();
  const uiDir: "rtl" | "ltr" = isRtlLang(i18n.language) ? "rtl" : "ltr";

  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const contentRef = useRef<HTMLDivElement>(null);

  const data = useQuotaData(now);
  const { bin, hasAgy, quota, quotaUpdatedAt, loadQuota, resolved, activeSummary, hasData, tone, pct } = data;

  // Refresh quota (debounced ~800 ms) when the effective resolved model changes, skipping first mount.
  const resolvedCliModel = resolved.cliModel ?? "";
  const prevModelRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (prevModelRef.current === undefined) {
      prevModelRef.current = resolvedCliModel;
      return;
    }
    if (prevModelRef.current === resolvedCliModel) return;
    const prev = prevModelRef.current;
    prevModelRef.current = resolvedCliModel;
    if (!hasAgy) return;
    // Skip the initial empty -> resolved transition right after boot already fetched quota.
    if (prev === "") {
      const st = useAgyStatus.getState();
      if (st.quotaLoading || (st.quotaUpdatedAt && Date.now() - st.quotaUpdatedAt < 5_000)) {
        return;
      }
    }
    const timer = window.setTimeout(() => {
      if (useAgyStatus.getState().info?.version) {
        void loadQuota(bin);
      }
    }, 800);
    return () => window.clearTimeout(timer);
  }, [resolvedCliModel, hasAgy, bin, loadQuota]);

  // Schedule ONE one-shot timer for the earliest future bucket reset_time (+5 s).
  useEffect(() => {
    if (!hasAgy || !quota) return;
    const delay = earliestFutureResetDelayMs(quota);
    if (delay === null) return;
    const timer = window.setTimeout(() => {
      if (useAgyStatus.getState().info?.version) {
        void loadQuota(bin);
      }
    }, delay);
    return () => window.clearTimeout(timer);
  }, [quota, hasAgy, bin, loadQuota]);

  // Keep relative timestamps fresh whenever the popover opens or quota updates.
  const handleOpenChange = (next: boolean) => {
    if (next) setNow(Date.now());
    setOpen(next);
  };

  useEffect(() => {
    if (quotaUpdatedAt) setNow(Date.now());
  }, [quotaUpdatedAt]);

  const iconOnly = !hasData;

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button
              type="button"
              dir={uiDir}
              aria-label={t("quota.usageAria")}
              className={cn(
                "inline-flex h-7 items-center justify-center gap-1.5 rounded-full text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                iconOnly ? "w-7 px-0" : "px-2.5",
                hasData && tone === "normal" && "text-muted-foreground hover:bg-foreground/8 hover:text-foreground",
                hasData && tone === "warning" && "bg-warning/10 text-warning hover:bg-warning/16",
                hasData && tone === "exhausted" && "bg-destructive/10 text-destructive hover:bg-destructive/16",
                !hasData && "text-muted-foreground/75 hover:bg-foreground/8 hover:text-foreground",
              )}
            >
              {hasData && activeSummary ? (
                <>
                  <QuotaRing fraction={activeSummary.remaining} tone={tone} />
                  <span className="tabular-nums">
                    {tone === "exhausted" ? t("quota.exhausted") : t("common.percent", { value: fa(pct) })}
                  </span>
                </>
              ) : (
                <QuotaRing fraction={0} tone="normal" placeholder />
              )}
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent
          side="bottom"
          align="start"
          collisionPadding={8}
          dir={uiDir}
          className="max-w-xs flex-col items-start gap-0.5 whitespace-pre-line"
        >
          <QuotaTooltipBody data={data} />
        </TooltipContent>
      </Tooltip>

      <PopoverContent
        ref={contentRef}
        tabIndex={-1}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          contentRef.current?.focus({ preventScroll: true });
        }}
        side="bottom"
        align="start"
        sideOffset={8}
        collisionPadding={8}
        dir={uiDir}
        className="w-80 gap-3 p-3"
      >
        <QuotaPopoverBody data={data} now={now} onClose={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
});

/** Compact ring-only quota button for the composer footer, sharing the same tooltip and popover. */
export const QuotaRingButton = memo(function QuotaRingButton() {
  const { t, i18n } = useTranslation();
  const uiDir: "rtl" | "ltr" = isRtlLang(i18n.language) ? "rtl" : "ltr";

  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const contentRef = useRef<HTMLDivElement>(null);

  const data = useQuotaData(now);
  const { quotaUpdatedAt, activeSummary, hasData, tone } = data;

  const handleOpenChange = (next: boolean) => {
    if (next) setNow(Date.now());
    setOpen(next);
  };

  useEffect(() => {
    if (quotaUpdatedAt) setNow(Date.now());
  }, [quotaUpdatedAt]);

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={t("quota.usageAria")}
              className={cn(
                "inline-flex size-7 shrink-0 items-center justify-center rounded-lg transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40 aria-expanded:bg-foreground/6",
                hasData && tone === "normal" && "text-muted-foreground hover:bg-foreground/6 hover:text-foreground",
                hasData && tone === "warning" && "text-warning hover:bg-warning/10",
                hasData && tone === "exhausted" && "text-destructive hover:bg-destructive/10",
                !hasData && "text-muted-foreground/65 hover:bg-foreground/6 hover:text-foreground",
              )}
            >
              {hasData && activeSummary ? (
                <QuotaRing fraction={activeSummary.remaining} tone={tone} className="size-4" />
              ) : (
                <QuotaRing fraction={0} tone="normal" placeholder className="size-4" />
              )}
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent
          side="top"
          align="end"
          collisionPadding={8}
          dir={uiDir}
          className="max-w-xs flex-col items-start gap-0.5 whitespace-pre-line"
        >
          <QuotaTooltipBody data={data} />
        </TooltipContent>
      </Tooltip>

      <PopoverContent
        ref={contentRef}
        tabIndex={-1}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          contentRef.current?.focus({ preventScroll: true });
        }}
        side="top"
        align="end"
        sideOffset={8}
        collisionPadding={8}
        dir={uiDir}
        className="w-80 gap-3 p-3"
      >
        <QuotaPopoverBody data={data} now={now} onClose={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
});
