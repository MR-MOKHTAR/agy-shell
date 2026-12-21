import { ArrowUpCircle, Folder, Moon, RefreshCw, RotateCw, Settings, Sun } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";

import { EngineStatus } from "@/components/EngineStatus";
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
import { fa } from "@/lib/rtl";
import { useActiveSession, useApp, anyRun } from "@/lib/store";
import { useResolvedTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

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
          <EngineStatus />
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
