import { SettingsRow } from "@/components/app/Settings";
import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  LogOut,
  RefreshCw,
  UserCheck,
  XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { AgySetupCard } from "@/components/AgySetupCard";
import { PageHeader } from "@/components/settings/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { agyInstallPercent, isAgyInstallActive, useAgyInstall } from "@/hooks/use-agy-install";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { agyPathLabel, inTauri } from "@/lib/agy";
import { fa } from "@/lib/rtl";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";
import { ErrorDetails } from "@/components/app/ErrorDetails";

function MaybeDisabledTooltip({
  disabled,
  tip,
  children,
}: {
  disabled: boolean;
  tip: string;
  children: React.ReactElement;
}) {
  if (!disabled) return children;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} className="inline-flex">
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  );
}

export function AgyTab({ open }: { open: boolean }) {
  const { t } = useTranslation();
  const settings = useApp((s) => s.settings);
  const running = useApp((s) => s.running);
  const updateSettings = useApp((s) => s.updateSettings);
  const {
    info,
    checking,
    signedIn,
    apiKeyMode,
    account,
    accountPlan,
    quota,
    update,
    updateChecking,
    check,
    loadModels,
    loadQuota,
    probeAccountPlan,
    checkUpdate,
    requestUpdate,
    requestLogout,
  } = useAgyStatus();
  const updateDownloading = useAgyInstall((s) => s.mode === "update" && isAgyInstallActive(s));
  const updatePercent = useAgyInstall((s) => (s.mode === "update" ? agyInstallPercent(s) : null));
  const [binDraft, setBinDraft] = useState(settings.bin);

  useEffect(() => {
    if (open) setBinDraft(settings.bin);
  }, [open, settings.bin]);

  const recheckAll = async (targetBin: string) => {
    await check(targetBin);
    if (useAgyStatus.getState().info?.version) {
      void loadModels(targetBin);
      void loadQuota(targetBin);
      void checkUpdate(targetBin, { force: true });
    }
  };

  const applyBin = async () => {
    const next = binDraft.trim() || "agy";
    setBinDraft(next);
    if (next !== settings.bin) {
      updateSettings({ bin: next });
    }
    await recheckAll(next);
  };

  const ok = !!info?.version && !info.error;
  const notSignedIn = ok && signedIn === false;
  const googleSignedIn = ok && (signedIn === true || !!quota) && !apiKeyMode;
  const updateAvailable = ok && !!update?.available;
  const isBusy = !!running;
  const waitTip = t("setup.logout.waitForRun");

  useEffect(() => {
    if (open && googleSignedIn) {
      void probeAccountPlan(settings.bin);
    }
  }, [open, googleSignedIn, probeAccountPlan, settings.bin]);

  return (
    <div className="flex flex-col gap-section">
      <PageHeader
        title={<Trans i18nKey="settings.agy.title" components={{ agy: <bdi dir="ltr" /> }} />}
        hint={<Trans i18nKey="settings.agy.hint" components={{ agy: <bdi dir="ltr" /> }} />}
      />

      {/* Setup / Sign-in action card */}
      {inTauri && !checking && info && !ok && <AgySetupCard mode="install" variant="settings" />}
      {!checking && notSignedIn && <AgySetupCard mode="login" variant="settings" />}

      {/* Live detection status card */}
      <div
        className={cn(
          "panel flex flex-wrap items-start gap-4 p-card transition-colors",
          !checking && ok && !notSignedIn && "border-success/30",
          !checking && notSignedIn && "border-warning/30",
          !checking && !ok && "border-destructive/30",
        )}
      >
        {checking ? (
          <Spinner className="size-5 shrink-0 text-muted-foreground" />
        ) : ok && !notSignedIn ? (
          <CheckCircle2 className="size-5 shrink-0 text-success" />
        ) : notSignedIn ? (
          <AlertTriangle className="size-5 shrink-0 text-warning" />
        ) : (
          <XCircle className="size-5 shrink-0 text-destructive" />
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="text-sm font-semibold">
            {checking ? (
              <Trans i18nKey="settings.agy.checking" components={{ agy: <bdi dir="ltr" /> }} />
            ) : notSignedIn ? (
              t("settings.agy.notSignedIn")
            ) : ok ? (
              <Trans i18nKey="settings.agy.ready" components={{ agy: <bdi dir="ltr" /> }} />
            ) : (
              <Trans i18nKey="settings.agy.unavailable" components={{ agy: <bdi dir="ltr" /> }} />
            )}
          </div>
          {info?.version && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-foreground">
              <span>
                {t("header.status.versionLabel")}{" "}
                <bdi dir="ltr" className="font-mono">
                  {info.version}
                </bdi>
              </span>
              {updateAvailable ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => requestUpdate()}
                  className="h-6 rounded-full border border-primary/30 bg-primary/10 px-2 text-xs font-medium text-primary hover:bg-primary/20"
                >
                  {updateDownloading ? (
                    <>
                      <Spinner className="size-3" />
                      {t("setup.background.viewDownload")}
                      {updatePercent !== null && (
                        <span className="tabular-nums">{t("common.percent", { value: fa(updatePercent) })}</span>
                      )}
                    </>
                  ) : (
                    <>
                      <ArrowUpCircle data-icon="inline-start" />
                      <Trans i18nKey="setup.actions.updateAgy" components={{ agy: <bdi dir="ltr" /> }} />
                      {update?.latest && (
                        <bdi dir="ltr" className="font-mono">
                          ({update.latest})
                        </bdi>
                      )}
                    </>
                  )}
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={updateChecking}
                  onClick={() => void checkUpdate(settings.bin, { force: true, manualToast: true })}
                  className="h-6 rounded-full px-2 text-xs text-muted-foreground hover:text-foreground"
                >
                  <RefreshCw className={cn("size-3", updateChecking && "animate-spin")} data-icon="inline-start" />
                  {t("settings.agy.checkUpdate")}
                </Button>
              )}
            </div>
          )}
          {info?.path && (
            <div
              className="truncate text-xs text-muted-foreground"
              title={agyPathLabel(info.path)} // ui-lint-allow: whole path of a truncated line
            >
              {t("header.status.pathLabel")}{" "}
              <bdi dir="ltr" className="font-mono">
                {agyPathLabel(info.path)}
              </bdi>
            </div>
          )}
          {info?.error && <ErrorDetails error={info.error} />}
          <p className="pt-1 text-sm text-muted-foreground">{t("settings.agy.greenHint")}</p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={t("settings.agy.recheckAria")}
          onClick={() => void recheckAll(settings.bin)}
          disabled={checking}
        >
          <RefreshCw className={cn(checking && "animate-spin")} data-icon="inline-start" />
          {t("settings.agy.check")}
        </Button>
      </div>

      {/* Signed-in Google account card */}
      {!checking && googleSignedIn && (
        <div className="panel flex flex-wrap items-center gap-4 p-card">
          <div className="grid size-control shrink-0 place-items-center rounded-lg bg-success/10 text-success">
            <UserCheck className="size-5" />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="text-sm font-semibold text-foreground">{t("settings.agy.account.title")}</div>
            {account?.email ? (
              <>
                <p className="text-sm text-foreground">
                  {t("settings.agy.account.signedInWith")}{" "}
                  <bdi dir="ltr" className="select-text font-mono font-medium text-foreground">
                    {account.email}
                  </bdi>
                </p>
                {accountPlan && (
                  <Badge variant="secondary" className="whitespace-nowrap">
                    <bdi dir="ltr">{accountPlan}</bdi>
                  </Badge>
                )}
                {account.auth_method && (
                  <p className="text-sm text-muted-foreground">
                    {account.auth_method.toLowerCase() === "consumer" ? (
                      <Trans
                        i18nKey="settings.agy.account.typeConsumer"
                        components={{ google: <bdi dir="ltr" /> }}
                      />
                    ) : (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="cursor-default underline decoration-dotted underline-offset-2">
                            <Trans
                              i18nKey="settings.agy.account.typeEnterprise"
                              components={{ cloud: <bdi dir="ltr" /> }}
                            />
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>
                          <bdi dir="ltr" className="font-mono">
                            {account.auth_method}
                          </bdi>
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </p>
                )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                <Trans i18nKey="settings.agy.account.connected" components={{ google: <bdi dir="ltr" /> }} />
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <MaybeDisabledTooltip disabled={isBusy} tip={waitTip}>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isBusy}
                onClick={() => requestLogout()}
                className="border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                <LogOut data-icon="inline-start" />
                {t("setup.actions.signOut")}
              </Button>
            </MaybeDisabledTooltip>
          </div>
        </div>
      )}

      {/* Binary path card */}
      <div className="panel px-card">
        <SettingsRow
          flush
          stacked
          label={t("settings.agy.binLabel")}
          htmlFor="settings-agy-bin"
          description={
            <Trans
              i18nKey="settings.agy.binHint"
              components={{
                path: <bdi dir="ltr" />,
                code: (
                  <code
                    dir="ltr"
                    className="rounded-sm bg-muted px-1 font-mono text-xs bidi-isolate"
                  />
                ),
              }}
            />
          }
          control={
            <>
              <div className="flex w-full max-w-xl items-center gap-2">
                <Input
                  id="settings-agy-bin"
                  dir="ltr"
                  value={binDraft}
                  onChange={(e) => setBinDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void applyBin();
                  }}
                  placeholder="agy"
                  className="min-w-0 flex-1 font-mono text-xs placeholder:font-sans"
                />
                <Button type="button" size="sm" variant="secondary" onClick={() => void applyBin()} disabled={checking}>
                  {t("settings.agy.apply")}
                </Button>
              </div>
            </>
          }
        />
      </div>
    </div>
  );
}
