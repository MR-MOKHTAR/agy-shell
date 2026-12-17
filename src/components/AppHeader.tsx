import { Chip } from "@/components/app/Chip";
import { ArrowUpCircle, Folder, Moon, RefreshCw, RotateCw, Settings, Sun } from "lucide-react";
import { useMemo, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { QuotaIndicator } from "@/components/QuotaIndicator";
import { IconButton } from "@/components/app/IconButton";
import { TitleBar } from "@/components/app/TitleBar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { agyInstallPercent, isAgyInstallActive, useAgyInstall } from "@/hooks/use-agy-install";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { useAppUpdate } from "@/hooks/use-app-update";
import { useIsMobile } from "@/hooks/use-mobile";
import { isRtlLang } from "@/i18n";
import { agyPathLabel } from "@/lib/agy";
import { resolveTaskModel } from "@/lib/models";
import { findQuotaGroupForModel, formatResetRelative, groupRemaining } from "@/lib/quota";
import { fa } from "@/lib/rtl";
import { useActiveSession, useActiveTask, useApp, anyRun } from "@/lib/store";
import { useResolvedTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { agyErrorMessage } from "@/lib/agyErrors";

type AgyDotStatus = "running" | "checking" | "error" | "unauthenticated" | "exhausted" | "ready";

function AgyStatusDot() {
  const { t, i18n } = useTranslation();
  const uiDir: "rtl" | "ltr" = isRtlLang(i18n.language) ? "rtl" : "ltr";
  const running = useApp(anyRun);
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
    "inline-flex size-control-sm shrink-0 items-center justify-center rounded-md transition-colors duration-150 ease-out outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
    clickable ? "cursor-pointer hover:bg-accent active:bg-accent/70" : "cursor-default",
  );

  const dot = (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex size-2 rounded-full transition-colors",
        status === "ready" && "bg-success ring-4 ring-success/20",
        status === "running" && "bg-primary text-primary",
        status === "checking" && "bg-warning text-warning",
        status === "unauthenticated" && "bg-warning ring-4 ring-warning/20",
        status === "exhausted" && "bg-warning ring-4 ring-warning/20",
        status === "error" && "bg-destructive ring-4 ring-destructive/20",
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
          <Chip shape="icon" aria-label={ariaLabel} onClick={handleClick} className={hitClass}>
            {dot}
          </Chip>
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
        className="max-w-sm flex-col items-start gap-1 whitespace-pre-line"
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
                  {agyPathLabel(info.path)}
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
                  {agyPathLabel(info.path)}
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
              {(info?.error && agyErrorMessage(info.error)) || (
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
          variant="outline"
          dir={uiDir}
          onClick={() => openSetupDialog(mode)}
          className="text-primary"
        >
          <Spinner />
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
  const isMobile = useIsMobile();
  const groups = useApp((s) => s.settings.groups);
  const bin = useApp((s) => s.settings.bin);
  const running = useApp(anyRun);
  const updateSettings = useApp((s) => s.updateSettings);
  const openSettings = useApp((s) => s.openSettings);
  const settingsOpen = useApp((s) => s.settingsOpen);
  const closeSettings = useApp((s) => s.closeSettings);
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

  const title = settingsOpen ? (
    <span className="pointer-events-none truncate text-sm font-medium text-foreground">{t("settings.title")}</span>
  ) : session?.title ? (
    <>
      {group && (
        <Badge variant="secondary" className="pointer-events-none hidden sm:inline-flex">
          <Folder />
          <span dir="auto">{group.name}</span>
        </Badge>
      )}
      <span className="pointer-events-none max-w-md truncate text-sm font-medium text-foreground" dir="auto">
        {session.title}
      </span>
    </>
  ) : null;

  return (
    <TitleBar
      start={
        <>
          <QuotaIndicator />
          <AgyStatusDot />
          {appUpdateVersion && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  dir={uiDir}
                  onClick={openAppUpdateDialog}
                  className="text-primary"
                >
                  {appInstalling ? (
                    <>
                      <Spinner />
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
        </>
      }
      center={title}
      end={
        <>
          {/* The sidebar is unavailable below the desktop breakpoint. */}
          {isMobile && (
            <IconButton
              size="icon-sm"
              label={
                updateAvailable ? (
                  <Trans i18nKey="header.settingsUpdateTooltip" components={{ agy: <bdi dir="ltr" /> }} />
                ) : (
                  t("header.settings")
                )
              }
              aria-label={updateAvailable ? t("header.settingsUpdateAria") : t("header.settings")}
              shortcut="Ctrl+,"
              side="bottom"
              aria-pressed={settingsOpen}
              onClick={() =>
                settingsOpen ? closeSettings() : openSettings(updateAvailable ? "updates" : undefined)
              }
              className={cn("relative", settingsOpen && "bg-accent text-foreground")}
            >
              <Settings />
              {updateAvailable && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1 end-1 size-2 rounded-full bg-primary ring-2 ring-sidebar"
                />
              )}
            </IconButton>
          )}
          <IconButton
            size="icon-sm"
            label={theme === "dark" ? t("header.lightTheme") : t("header.darkTheme")}
            aria-label={t("header.toggleTheme")}
            side="bottom"
            onClick={() => updateSettings({ theme: theme === "dark" ? "light" : "dark" })}
          >
            {theme === "dark" ? <Sun /> : <Moon />}
          </IconButton>
        </>
      }
    />
  );
}
