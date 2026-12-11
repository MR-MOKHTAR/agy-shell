import { ArrowUpCircle, Folder, Moon, RefreshCw, RotateCw, Settings, Sun } from "lucide-react";
import { useMemo, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { QuotaIndicator } from "@/components/QuotaIndicator";
import { WindowControls } from "@/components/WindowControls";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { agyInstallPercent, isAgyInstallActive, useAgyInstall } from "@/hooks/use-agy-install";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { useAppUpdate } from "@/hooks/use-app-update";
import { isRtlLang } from "@/i18n";
import { inTauri } from "@/lib/agy";
import { resolveTaskModel } from "@/lib/models";
import { findQuotaGroupForModel, formatResetRelative, groupRemaining } from "@/lib/quota";
import { fa } from "@/lib/rtl";
import { useActiveSession, useActiveTask, useApp } from "@/lib/store";
import { useResolvedTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

type AgyDotStatus = "running" | "checking" | "error" | "unauthenticated" | "exhausted" | "ready";

function AgyStatusDot() {
  const { t, i18n } = useTranslation();
  const uiDir: "rtl" | "ltr" = isRtlLang(i18n.language) ? "rtl" : "ltr";
  const running = useApp((s) => s.running);
  const settingsModel = useApp((s) => s.settings.model);
  const settingsEffort = useApp((s) => s.settings.effort);
  const openSettings = useApp((s) => s.openSettings);
  const activeTask = useActiveTask();

  const info = useAgyStatus((s) => s.info);
  const checking = useAgyStatus((s) => s.checking);
  const signedIn = useAgyStatus((s) => s.signedIn);
  const account = useAgyStatus((s) => s.account);
  const models = useAgyStatus((s) => s.models);
  const quota = useAgyStatus((s) => s.quota);
  const openSetupDialog = useAgyStatus((s) => s.openSetupDialog);

  const [tooltipNow, setTooltipNow] = useState(() => Date.now());

  const resolved = useMemo(
    () => resolveTaskModel(activeTask, { model: settingsModel, effort: settingsEffort }, models),
    [activeTask, settingsModel, settingsEffort, models],
  );

  const activeGroup = useMemo(() => {
    if (!quota?.groups.length) return undefined;
    return (
      findQuotaGroupForModel(quota, resolved.displayFamily) ??
      findQuotaGroupForModel(quota, resolved.cliModel) ??
      quota.groups[0]
    );
  }, [quota, resolved.displayFamily, resolved.cliModel]);

  const activeSummary = useMemo(
    () => (activeGroup ? groupRemaining(activeGroup) : null),
    [activeGroup],
  );

  const ok = !!info?.version && !info.error;
  const notSignedIn = ok && signedIn === false;
  const quotaExhausted = ok && !notSignedIn && activeSummary !== null && activeSummary.remaining <= 0;

  const status: AgyDotStatus = running
    ? "running"
    : checking || info === null
      ? "checking"
      : !ok
        ? "error"
        : notSignedIn
          ? "unauthenticated"
          : quotaExhausted
            ? "exhausted"
            : "ready";

  const clickable = !running && !checking && info !== null;
  const pulsing = status === "running" || status === "checking";

  const ariaLabel =
    status === "running"
      ? t("header.status.running")
      : status === "checking"
        ? t("header.status.checkingAria")
        : status === "unauthenticated"
          ? t("header.status.notSignedInAria")
          : status === "exhausted"
            ? t("header.status.exhausted")
            : status === "ready"
              ? t("header.status.readyAria")
              : t("header.status.notFoundAria");

  const limitingReset = activeSummary?.limitingBucket?.reset_time
    ? formatResetRelative(activeSummary.limitingBucket.reset_time, tooltipNow)
    : null;

  const hitClass = cn(
    "inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-transparent transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
    clickable ? "cursor-pointer hover:bg-foreground/6" : "cursor-default",
  );

  const dot = (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex size-2.5 rounded-full transition-colors",
        status === "ready" && "bg-success ring-2 ring-success/25",
        status === "running" && "bg-primary text-primary",
        status === "checking" && "bg-warning text-warning",
        status === "unauthenticated" && "bg-warning ring-2 ring-warning/25",
        status === "exhausted" && "bg-warning ring-2 ring-warning/25",
        status === "error" && "bg-destructive ring-2 ring-destructive/25",
        pulsing && "agy-dot-pulse",
      )}
    />
  );

  const handleClick = () => {
    if (status === "unauthenticated") {
      openSetupDialog("login");
    } else {
      openSettings("agy");
    }
  };

  return (
    <Tooltip onOpenChange={(open) => open && setTooltipNow(Date.now())}>
      <TooltipTrigger asChild>
        {clickable ? (
          <button
            type="button"
            aria-label={ariaLabel}
            onClick={handleClick}
            className={hitClass}
          >
            {dot}
          </button>
        ) : (
          <div role="status" aria-label={ariaLabel} className={hitClass}>
            {dot}
          </div>
        )}
      </TooltipTrigger>
      <TooltipContent
        side="bottom"
        align="start"
        collisionPadding={8}
        dir={uiDir}
        className="max-w-sm flex-col items-start gap-0.5 whitespace-pre-line"
      >
        {status === "running" ? (
          <>
            <span className="font-semibold">{t("header.status.running")}</span>
            <span className="opacity-85">
              <Trans i18nKey="header.status.runningDetail" components={{ agy: <bdi dir="ltr" /> }} />
            </span>
          </>
        ) : status === "checking" ? (
          <>
            <span className="font-semibold">
              <Trans i18nKey="header.status.checkingTitle" components={{ agy: <bdi dir="ltr" /> }} />
            </span>
            <span className="opacity-85">
              <Trans i18nKey="header.status.checkingDetail" components={{ cli: <bdi dir="ltr" /> }} />
            </span>
          </>
        ) : status === "unauthenticated" ? (
          <>
            <span className="font-semibold">{t("header.status.notSignedInTooltip")}</span>
            {info?.version && (
              <span className="opacity-80">
                {t("header.status.versionLabel")}{" "}
                <bdi dir="ltr" className="font-mono">
                  {info.version}
                </bdi>
              </span>
            )}
          </>
        ) : status === "exhausted" ? (
          <>
            <span className="font-semibold">{t("header.status.exhausted")}</span>
            {activeGroup && (
              <span className="opacity-90">
                <Trans
                  i18nKey="header.status.exhaustedGroup"
                  values={{ group: activeGroup.name }}
                  components={{ bdi: <bdi dir="ltr" /> }}
                />
              </span>
            )}
            {limitingReset && <span className="opacity-85">{limitingReset}</span>}
            {info?.version && (
              <span className="opacity-80">
                {t("header.status.versionLabel")}{" "}
                <bdi dir="ltr" className="font-mono">
                  {info.version}
                </bdi>
              </span>
            )}
            {info?.path && (
              <span className="break-all opacity-75">
                {t("header.status.pathLabel")}{" "}
                <bdi dir="ltr" className="font-mono">
                  {info.path}
                </bdi>
              </span>
            )}
          </>
        ) : status === "ready" ? (
          <>
            <span className="font-semibold">
              <Trans i18nKey="header.status.readyTitle" components={{ agy: <bdi dir="ltr" /> }} />
            </span>
            {account?.email && (
              <span className="opacity-90">
                {t("header.status.accountLabel")}{" "}
                <bdi dir="ltr" className="font-mono">
                  {account.email}
                </bdi>
              </span>
            )}
            <span className="opacity-90">
              {t("header.status.versionLabel")}{" "}
              <bdi dir="ltr" className="font-mono">
                {info?.version}
              </bdi>
            </span>
            {info?.path && (
              <span className="break-all opacity-80">
                {t("header.status.pathLabel")}{" "}
                <bdi dir="ltr" className="font-mono">
                  {info.path}
                </bdi>
              </span>
            )}
          </>
        ) : (
          <>
            <span className="font-semibold">
              <Trans i18nKey="header.status.notFoundTitle" components={{ agy: <bdi dir="ltr" /> }} />
            </span>
            <span className="opacity-85" dir="auto">
              {info?.error || (
                <Trans i18nKey="header.status.notFoundDetail" components={{ agy: <bdi dir="ltr" /> }} />
              )}
            </span>
          </>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

/** Shown while an agy install / update keeps downloading after its dialog was closed. */
function AgyBackgroundDownloadPill({ uiDir }: { uiDir: "rtl" | "ltr" }) {
  const { t } = useTranslation();
  const mode = useAgyInstall((s) => (isAgyInstallActive(s) ? s.mode : null));
  const pct = useAgyInstall((s) => agyInstallPercent(s));
  const dialogKind = useAgyStatus((s) => s.setupDialogKind);
  const openSetupDialog = useAgyStatus((s) => s.openSetupDialog);

  if (!mode || dialogKind !== null) return null;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          dir={uiDir}
          onClick={() => openSetupDialog(mode)}
          className="h-7 rounded-full border border-primary/35 bg-primary/12 px-2.5 text-xs font-medium text-primary hover:bg-primary/20"
        >
          <Spinner className="size-3.5" />
          <Trans i18nKey="setup.background.headerPill" components={{ agy: <bdi dir="ltr" /> }} />
          {pct !== null && <span className="tabular-nums">{t("common.percent", { value: fa(pct) })}</span>}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="start" collisionPadding={8} dir={uiDir}>
        <Trans
          i18nKey={mode === "update" ? "setup.background.updateTooltip" : "setup.background.installTooltip"}
          components={{ agy: <bdi dir="ltr" /> }}
        />
      </TooltipContent>
    </Tooltip>
  );
}

export function AppHeader() {
  const { t, i18n } = useTranslation();
  const uiDir: "rtl" | "ltr" = isRtlLang(i18n.language) ? "rtl" : "ltr";
  const groups = useApp((s) => s.settings.groups);
  const bin = useApp((s) => s.settings.bin);
  const running = useApp((s) => s.running);
  const updateSettings = useApp((s) => s.updateSettings);
  const openSettings = useApp((s) => s.openSettings);
  const { info, checking, update, check, checkUpdate, loadModels, loadQuota } = useAgyStatus();
  // The header button is the daily notice; Settings always shows the available version.
  const appUpdateVersion = useAppUpdate((s) =>
    s.noticeMuted && !s.installing && !s.installed ? null : s.availableVersion,
  );
  const openAppUpdateDialog = useAppUpdate((s) => s.openDialog);
  const appInstalling = useAppUpdate((s) => s.installing);
  const appInstalled = useAppUpdate((s) => s.installed);
  const appPct = useAppUpdate((s) =>
    s.installing && s.downloadTotal && s.downloadTotal > 0
      ? Math.min(100, Math.floor((s.downloaded / s.downloadTotal) * 100))
      : null,
  );
  const theme = useResolvedTheme();
  const session = useActiveSession();
  const group = session?.groupId ? groups.find((g) => g.id === session.groupId) : undefined;

  const agyOk = !!info?.version && !info.error;
  const showRecheck = !running && !checking && info !== null && !agyOk;
  const updateAvailable = agyOk && !!update?.available;

  return (
    <header dir="ltr" className="app-header flex h-12 shrink-0 items-center select-none" data-tauri-drag-region>
      <div className="flex shrink-0 items-center gap-1.5 ps-3">
        <QuotaIndicator />
        <AgyStatusDot />

        {appUpdateVersion && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                dir={uiDir}
                onClick={openAppUpdateDialog}
                className="h-7 rounded-full border border-primary/35 bg-primary/12 px-2.5 text-xs font-medium text-primary hover:bg-primary/20"
              >
                {appInstalling ? (
                  <>
                    <Spinner className="size-3.5" />
                    {t("appUpdate.viewDownload")}
                    {appPct !== null && (
                      <span className="tabular-nums">{t("common.percent", { value: fa(appPct) })}</span>
                    )}
                  </>
                ) : appInstalled ? (
                  <>
                    <RotateCw data-icon="inline-start" />
                    {t("appUpdate.headerReady")}
                  </>
                ) : (
                  <>
                    <ArrowUpCircle data-icon="inline-start" />
                    {t("appUpdate.headerButton")}
                  </>
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="start" collisionPadding={8} dir={uiDir}>
              <Trans
                i18nKey={appInstalling ? "appUpdate.headerDownloadingTooltip" : "appUpdate.headerTooltip"}
                values={{ version: appUpdateVersion }}
                components={{
                  brand: <bdi dir="ltr" />,
                  ver: <bdi dir="ltr" className="font-mono" />,
                }}
              />
            </TooltipContent>
          </Tooltip>
        )}

        <AgyBackgroundDownloadPill uiDir={uiDir} />

        {showRecheck && (
          <Button
            size="sm"
            variant="outline"
            dir={uiDir}
            className="h-7 rounded-full px-3 text-xs"
            onClick={() =>
              void check(bin).then(() => {
                if (useAgyStatus.getState().info?.version) {
                  void loadModels(bin);
                  void loadQuota(bin);
                  void checkUpdate(bin);
                }
              })
            }
          >
            <RefreshCw data-icon="inline-start" />
            {t("header.recheck")}
          </Button>
        )}
      </div>

      <div
        dir={uiDir}
        className="flex h-full min-w-0 flex-1 items-center justify-center gap-2 px-3"
        data-tauri-drag-region
      >
        {session?.title && (
          <>
            {group && (
              <span className="pointer-events-none hidden items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-[0.6875rem] font-semibold text-primary sm:inline-flex">
                <Folder className="size-3" />
                <span dir="auto">{group.name}</span>
              </span>
            )}
            <span
              className="pointer-events-none max-w-md truncate text-[0.8125rem] font-semibold text-foreground/85"
              dir="auto"
            >
              {session.title}
            </span>
          </>
        )}
      </div>

      {/* Settings and theme sit fixed on the right, beside the window buttons, with a divider between. */}
      <div className="flex h-full shrink-0 items-center gap-1 pe-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="relative rounded-full text-muted-foreground hover:bg-foreground/8 hover:text-foreground"
              aria-label={updateAvailable ? t("header.settingsUpdateAria") : t("header.settings")}
              onClick={() => openSettings(updateAvailable ? "updates" : "model")}
            >
              <Settings className="size-4" />
              {updateAvailable && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1 end-1 size-2 rounded-full bg-primary ring-2 ring-background"
                />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" align="end" collisionPadding={8} dir={uiDir}>
            {updateAvailable ? (
              <Trans i18nKey="header.settingsUpdateTooltip" components={{ agy: <bdi dir="ltr" /> }} />
            ) : (
              t("header.settings")
            )}
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="rounded-full text-muted-foreground hover:bg-foreground/8 hover:text-foreground"
              aria-label={t("header.toggleTheme")}
              onClick={() => updateSettings({ theme: theme === "dark" ? "light" : "dark" })}
            >
              {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" align="end" collisionPadding={8} dir={uiDir}>
            {theme === "dark" ? t("header.lightTheme") : t("header.darkTheme")}
          </TooltipContent>
        </Tooltip>
      </div>

      {inTauri && <div aria-hidden="true" className="h-5 w-px shrink-0 bg-border" />}

      <WindowControls />
    </header>
  );
}
