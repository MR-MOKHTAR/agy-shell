import { AlertTriangle, LogIn, LogOut, RefreshCw } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { IconButton } from "@/components/app/IconButton";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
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
import { agyErrorMessage } from "@/lib/agyErrors";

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
    <svg className={cn("size-4 shrink-0 -rotate-90", className)} viewBox="0 0 16 16" aria-hidden="true">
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
            "quota-ring-arc",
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
    return <span dir="auto">{agyErrorMessage(quotaError)}</span>;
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
        {limitingReset && <span className="text-xs">{limitingReset}</span>}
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
        <span className="text-sm font-semibold text-foreground">
          <Trans i18nKey="quota.title" components={{ agy: <bdi dir="ltr" /> }} />
        </span>
        <IconButton
          size="icon-sm"
          label={t("quota.refresh")}
          disabled={quotaLoading || !hasAgy}
          onClick={() => void loadQuota(bin)}
        >
          <RefreshCw className={cn(quotaLoading && "animate-spin motion-reduce:animate-none")} />
        </IconButton>
      </div>

      {/* Body */}
      {quota && quota.groups.length > 0 ? (
        <div className="flex flex-col gap-2">
          {quota.groups.map((group) => {
            const isCurrent = group === activeGroup;
            return (
              <div
                key={group.name}
                className={cn(
                  "flex flex-col gap-2 rounded-lg border p-2 transition-colors",
                  isCurrent
                    ? "border-primary/30 bg-primary/10"
                    : "border-border bg-muted/50",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <bdi dir="ltr" className="truncate text-xs font-semibold text-foreground">
                    {group.name}
                  </bdi>
                  {isCurrent && (
                    <span className="shrink-0 inline-flex h-5 items-center rounded-full bg-primary/15 px-2 text-xs font-medium text-primary">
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
                          <span className="truncate text-foreground">{bucketLabelFa(bucket)}</span>
                          <span
                            className={cn(
                              "shrink-0 font-medium tabular-nums",
                              bTone === "normal" && "text-foreground",
                              bTone === "warning" && "text-warning",
                              bTone === "exhausted" && "text-destructive",
                            )}
                          >
                            {bTone === "exhausted" ? t("quota.exhausted") : t("common.percent", { value: fa(bPct) })}
                          </span>
                        </div>
                        <Progress
                          value={Math.round(bFraction * 100)}
                          tone={bTone === "exhausted" ? "destructive" : bTone === "warning" ? "warning" : "primary"}
                          aria-label={bucketLabelFa(bucket)}
                        />
                        {resetText && (
                          <span className="text-xs text-muted-foreground">{resetText}</span>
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
        <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
          <Spinner className="size-4" />
          <span>{t("quota.loading")}</span>
        </div>
      ) : signedIn === false ? (
        <div className="flex flex-col items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs text-foreground">
          <span>
            <Trans i18nKey="setup.cards.notSignedInTitle" components={{ google: <bdi dir="ltr" /> }} />
          </span>
          <Button
            type="button"
            size="sm"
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
          className="rounded-lg border border-warning/30 bg-warning/10 px-2 py-2 text-xs leading-5 text-foreground"
          dir="auto"
        >
          {agyErrorMessage(quotaError)}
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
          <div className="flex flex-col gap-2">
            {quotaUpdatedAt && (
              <div className="text-xs text-muted-foreground">
                {t("quota.lastUpdated", { time: formatUpdatedAt(quotaUpdatedAt, now) })}
              </div>
            )}
            {quotaError && quota && (
              <div
                className="flex items-start gap-2 text-xs leading-4 text-warning"
                dir="auto"
              >
                <AlertTriangle className="h-5 w-4 shrink-0" />
                <span>{agyErrorMessage(quotaError)}</span>
              </div>
            )}
            {googleSignedIn && (
              <div className="flex flex-col gap-1">
                {account?.email && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <div className="max-w-full truncate px-2 text-xs text-muted-foreground select-text">
                        <bdi dir="ltr" className="font-mono">
                          {account.email}
                        </bdi>
                        {accountPlan && (
                          <>
                            <span className="mx-1 opacity-70">·</span>
                            <bdi dir="ltr" className="font-medium text-foreground">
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
                            size="sm"
                            disabled
                            className="text-destructive"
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
                      size="sm"
                      onClick={() => {
                        onClose();
                        requestLogout();
                      }}
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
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
            {/* ui-lint-allow: usage trigger that takes the quota tone (normal, warning, exhausted) */}
            <button
              type="button"
              dir={uiDir}
              aria-label={t("quota.usageAria")}
              className={cn(
                "inline-flex h-control-sm items-center justify-center gap-2 rounded-md text-xs font-medium transition-colors duration-150 ease-out outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:opacity-80",
                iconOnly ? "w-control-sm px-0" : "px-2",
                hasData && tone === "normal" && "text-muted-foreground hover:bg-accent hover:text-foreground",
                hasData && tone === "warning" && "bg-warning/10 text-warning hover:bg-warning/15",
                hasData && tone === "exhausted" && "bg-destructive/10 text-destructive hover:bg-destructive/15",
                !hasData && "text-muted-foreground hover:bg-accent hover:text-foreground",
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
          className="max-w-xs flex-col items-start gap-1 whitespace-pre-line"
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
