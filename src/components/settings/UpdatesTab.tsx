import { ArrowUpCircle, CheckCircle2, RefreshCw } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";

import { PageHeader, Row } from "@/components/settings/shared";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { agyInstallPercent, isAgyInstallActive, useAgyInstall } from "@/hooks/use-agy-install";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { useAppUpdate } from "@/hooks/use-app-update";
import { inTauri } from "@/lib/agy";
import { fa } from "@/lib/rtl";
import { useApp } from "@/lib/store";
import { CHECK_APP_UPDATE_EVENT } from "@/lib/tray";
import { cn } from "@/lib/utils";

/** One place for both updates: the AgyShell app itself and the agy command-line tool. */
export function UpdatesTab() {
  const { t } = useTranslation();
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);
  const openSettings = useApp((s) => s.openSettings);

  const currentAppVersion = useAppUpdate((s) => s.currentVersion);
  const checkingAppUpdate = useAppUpdate((s) => s.checking);
  const availableAppVersion = useAppUpdate((s) => s.availableVersion);
  const openAppUpdateDialog = useAppUpdate((s) => s.openDialog);
  const appUpdateInstalling = useAppUpdate((s) => s.installing);

  const info = useAgyStatus((s) => s.info);
  const update = useAgyStatus((s) => s.update);
  const updateChecking = useAgyStatus((s) => s.updateChecking);
  const checkUpdate = useAgyStatus((s) => s.checkUpdate);
  const requestUpdate = useAgyStatus((s) => s.requestUpdate);
  const agyDownloading = useAgyInstall((s) => s.mode === "update" && isAgyInstallActive(s));
  const agyPercent = useAgyInstall((s) => (s.mode === "update" ? agyInstallPercent(s) : null));

  const appVersion = currentAppVersion || __APP_VERSION__;
  const agyOk = !!info?.version && !info.error;
  const agyUpdate = agyOk && !!update?.available;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t("settings.updates.title")} hint={t("settings.updates.hint")} />

      {/* AgyShell itself */}
      <div className={cn("settings-card px-4 pt-3.5 pb-1", availableAppVersion && "border-primary/40")}>
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
          <div className="flex min-w-0 items-center gap-3">
            <div
              className={cn(
                "grid size-9 shrink-0 place-items-center rounded-xl",
                availableAppVersion ? "bg-primary/12 text-primary" : "bg-success/12 text-success",
              )}
            >
              {availableAppVersion ? <ArrowUpCircle className="size-4.5" /> : <CheckCircle2 className="size-4.5" />}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold">
                <Trans i18nKey="settings.advanced.appUpdates.title" components={{ brand: <bdi dir="ltr" /> }} />
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                <Trans
                  i18nKey="settings.advanced.appUpdates.currentVersion"
                  values={{ version: appVersion }}
                  components={{ ver: <bdi dir="ltr" className="font-mono text-foreground/85" /> }}
                />
                {availableAppVersion && (
                  <>
                    {" "}
                    <Trans
                      i18nKey="settings.updates.newVersion"
                      values={{ version: availableAppVersion }}
                      components={{ ver: <bdi dir="ltr" className="font-mono text-primary" /> }}
                    />
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {availableAppVersion && (
              <Button type="button" size="sm" variant="default" onClick={openAppUpdateDialog}>
                <ArrowUpCircle data-icon="inline-start" />
                {appUpdateInstalling ? (
                  t("appUpdate.viewDownload")
                ) : (
                  <Trans
                    i18nKey="settings.advanced.appUpdates.updateTo"
                    values={{ version: availableAppVersion }}
                    components={{ ver: <bdi dir="ltr" className="font-mono" /> }}
                  />
                )}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!inTauri || checkingAppUpdate}
              onClick={() => window.dispatchEvent(new CustomEvent(CHECK_APP_UPDATE_EVENT))}
            >
              <RefreshCw className={cn(checkingAppUpdate && "animate-spin")} data-icon="inline-start" />
              {t("settings.advanced.appUpdates.checkNow")}
            </Button>
          </div>
        </div>
        <div className="divide-y divide-border/45 border-t border-border/45">
          <Row
            label={t("settings.advanced.appUpdates.autoCheck.label")}
            htmlFor="settings-app-update-auto"
            hint={t("settings.advanced.appUpdates.autoCheck.hint")}
          >
            <Switch
              id="settings-app-update-auto"
              checked={settings.appUpdateAutoCheck}
              onCheckedChange={(v) => updateSettings({ appUpdateAutoCheck: v })}
            />
          </Row>
        </div>
      </div>

      {/* The agy command-line tool */}
      <div className={cn("settings-card flex flex-wrap items-center justify-between gap-3 p-4", agyUpdate && "border-primary/40")}>
        <div className="flex min-w-0 items-center gap-3">
          <div
            className={cn(
              "grid size-9 shrink-0 place-items-center rounded-xl",
              agyUpdate ? "bg-primary/12 text-primary" : "bg-muted text-muted-foreground",
            )}
          >
            {agyUpdate ? <ArrowUpCircle className="size-4.5" /> : <RefreshCw className="size-4.5" />}
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold">
              <Trans i18nKey="settings.updates.agyTitle" components={{ agy: <bdi dir="ltr" /> }} />
            </div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              {agyOk ? (
                <>
                  {t("header.status.versionLabel")}{" "}
                  <bdi dir="ltr" className="font-mono text-foreground/85">
                    {info?.version}
                  </bdi>
                  {agyUpdate && update?.latest && (
                    <>
                      {" "}
                      <Trans
                        i18nKey="settings.updates.newVersion"
                        values={{ version: update.latest }}
                        components={{ ver: <bdi dir="ltr" className="font-mono text-primary" /> }}
                      />
                    </>
                  )}
                </>
              ) : (
                <Trans i18nKey="settings.updates.agyMissing" components={{ agy: <bdi dir="ltr" /> }} />
              )}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!agyOk ? (
            <Button type="button" variant="outline" size="sm" onClick={() => openSettings("agy")}>
              <Trans i18nKey="settings.updates.openAgy" components={{ agy: <bdi dir="ltr" /> }} />
            </Button>
          ) : agyUpdate ? (
            <Button type="button" size="sm" variant="default" onClick={() => requestUpdate()}>
              {agyDownloading ? (
                <>
                  <Spinner className="size-3.5" />
                  {t("setup.background.viewDownload")}
                  {agyPercent !== null && (
                    <span className="tabular-nums">{t("common.percent", { value: fa(agyPercent) })}</span>
                  )}
                </>
              ) : (
                <>
                  <ArrowUpCircle data-icon="inline-start" />
                  <Trans i18nKey="setup.actions.updateAgy" components={{ agy: <bdi dir="ltr" /> }} />
                </>
              )}
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={updateChecking}
              onClick={() => void checkUpdate(settings.bin, { force: true, manualToast: true })}
            >
              <RefreshCw className={cn(updateChecking && "animate-spin")} data-icon="inline-start" />
              {t("settings.advanced.appUpdates.checkNow")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
