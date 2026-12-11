import { ArrowUpCircle, FolderOpen, Info, Power, RefreshCw, RotateCcw, TriangleAlert } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import { toast } from "sonner";

import { MODES, NONE, PageHeader, Row } from "@/components/settings/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAppUpdate } from "@/hooks/use-app-update";
import { isRtlLang } from "@/i18n";
import { inTauri } from "@/lib/agy";
import { pickDirectory } from "@/lib/io";
import { useApp } from "@/lib/store";
import { DEFAULT_PREAMBLE } from "@/lib/tasks";
import { CHECK_APP_UPDATE_EVENT, quitApp } from "@/lib/tray";
import { cn } from "@/lib/utils";

export function AdvancedTab() {
  const { t, i18n } = useTranslation();
  const isRtl = isRtlLang(i18n.language);
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);
  const currentAppVersion = useAppUpdate((s) => s.currentVersion);
  const checkingAppUpdate = useAppUpdate((s) => s.checking);
  const availableAppVersion = useAppUpdate((s) => s.availableVersion);
  const openAppUpdateDialog = useAppUpdate((s) => s.openDialog);
  const appUpdateInstalling = useAppUpdate((s) => s.installing);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t("settings.advanced.title")}
        hint={<Trans i18nKey="settings.advanced.hint" components={{ agy: <bdi dir="ltr" /> }} />}
      />

      {/* Notice for non-programmers */}
      <div className="flex items-center gap-2.5 rounded-xl border border-border/60 bg-muted/45 px-3.5 py-2.5 text-xs leading-5 text-muted-foreground">
        <Info className="size-4 shrink-0 text-primary" />
        <span>{t("settings.advanced.notice")}</span>
      </div>

      {/* Execution & custom model settings */}
      <div className="settings-card divide-y divide-border/45 px-4">
        <Row
          label={t("settings.advanced.mode.label")}
          htmlFor="settings-mode"
          hint={
            <Trans
              i18nKey="settings.advanced.mode.hint"
              components={{ agy: <bdi dir="ltr" />, mode: <bdi dir="ltr" /> }}
            />
          }
        >
          <Select
            value={settings.mode || NONE}
            onValueChange={(v) => updateSettings({ mode: v === NONE ? "" : v })}
          >
            <SelectTrigger id="settings-mode" className="min-w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value={NONE}>{t("common.default")}</SelectItem>
              {MODES.map((m) => (
                <SelectItem key={m} value={m}>
                  <bdi dir="ltr">{m}</bdi>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>

        <Row
          label={t("settings.advanced.timeout.label")}
          htmlFor="settings-timeout"
          hint={
            <Trans
              i18nKey="settings.advanced.timeout.hint"
              components={{
                code: (
                  <code
                    dir="ltr"
                    className="rounded bg-foreground/6 px-1 py-0.5 font-mono text-[0.6875rem] [unicode-bidi:isolate]"
                  />
                ),
              }}
            />
          }
        >
          <Input
            id="settings-timeout"
            dir="ltr"
            placeholder="10m"
            value={settings.timeout}
            onChange={(e) => updateSettings({ timeout: e.target.value.trim() })}
            className="w-44 font-mono text-xs placeholder:font-sans"
          />
        </Row>

        <Row
          label={t("settings.advanced.cwd.label")}
          htmlFor="settings-cwd"
          hint={<Trans i18nKey="settings.advanced.cwd.hint" components={{ agy: <bdi dir="ltr" /> }} />}
        >
          <div className="flex items-center gap-1.5">
            <Input
              id="settings-cwd"
              dir="ltr"
              placeholder="~"
              value={settings.cwd}
              onChange={(e) => updateSettings({ cwd: e.target.value })}
              className="w-56 font-mono text-xs placeholder:font-sans"
            />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={t("settings.advanced.cwd.pickAria")}
                  onClick={async () => {
                    const dir = await pickDirectory();
                    if (dir) updateSettings({ cwd: dir });
                  }}
                >
                  <FolderOpen className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("settings.advanced.cwd.pickTooltip")}</TooltipContent>
            </Tooltip>
          </div>
        </Row>

        <Row
          label={t("settings.advanced.customModel.label")}
          htmlFor="settings-custom-model"
          hint={t("settings.advanced.customModel.hint")}
        >
          <Input
            id="settings-custom-model"
            dir={settings.model ? "ltr" : isRtl ? "rtl" : "ltr"}
            className="w-56 font-mono text-xs placeholder:font-sans"
            placeholder={t("settings.advanced.customModel.placeholder")}
            value={settings.model}
            onChange={(e) => updateSettings({ model: e.target.value.trim() })}
          />
        </Row>
      </div>

      {/* Extra CLI arguments card */}
      <div className="settings-card flex flex-col gap-2 p-4">
        <div>
          <Label htmlFor="settings-extra-args" className="text-sm">
            {t("settings.advanced.extraArgs.label")}
          </Label>
          <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
            <Trans i18nKey="settings.advanced.extraArgs.hint" components={{ agy: <bdi dir="ltr" /> }} />
          </p>
        </div>
        <textarea
          id="settings-extra-args"
          dir="ltr"
          rows={3}
          placeholder={"--sandbox\n--agent\nmy-agent"}
          value={settings.extraArgs}
          onChange={(e) => updateSettings({ extraArgs: e.target.value })}
          className="min-h-20 w-full resize-y rounded-xl border border-input bg-background p-2.5 font-mono text-xs leading-6 outline-none placeholder:font-sans placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
        />
      </div>

      {/* Global preamble card */}
      <div className="settings-card flex flex-col gap-2.5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <Label htmlFor="settings-preamble" className="text-sm">
              {t("settings.advanced.preamble.label")}
            </Label>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
              {t("settings.advanced.preamble.hint")}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={settings.preamble === DEFAULT_PREAMBLE}
            onClick={() => {
              updateSettings({ preamble: DEFAULT_PREAMBLE });
              toast.success(t("settings.advanced.preamble.resetToast"));
            }}
          >
            <RotateCcw data-icon="inline-start" />
            {t("common.default")}
          </Button>
        </div>
        <textarea
          id="settings-preamble"
          dir="auto"
          rows={4}
          value={settings.preamble}
          onChange={(e) => updateSettings({ preamble: e.target.value })}
          className="min-h-24 w-full resize-y rounded-xl border border-input bg-background p-3 text-xs leading-6 outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
        />
      </div>

      {/* AgyShell updates card */}
      <div className="settings-card px-4 pt-3.5 pb-1">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
          <div>
            <div className="text-sm font-medium">
              <Trans i18nKey="settings.advanced.appUpdates.title" components={{ brand: <bdi dir="ltr" /> }} />
            </div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              {currentAppVersion ? (
                <Trans
                  i18nKey="settings.advanced.appUpdates.currentVersion"
                  values={{ version: currentAppVersion }}
                  components={{ ver: <bdi dir="ltr" className="font-mono text-foreground/85" /> }}
                />
              ) : (
                t("settings.advanced.appUpdates.hint")
              )}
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

      {/* Window behavior card */}
      <div className="settings-card px-4 pt-3.5 pb-1">
        <div className="pb-2">
          <div className="text-sm font-medium">{t("settings.advanced.windowBehavior.title")}</div>
          <div className="mt-0.5 text-xs text-muted-foreground">{t("settings.advanced.windowBehavior.hint")}</div>
        </div>
        <div className="divide-y divide-border/45 border-t border-border/45">
          <Row
            label={t("settings.advanced.windowBehavior.closeToTray.label")}
            htmlFor="settings-close-to-tray"
            hint={t("settings.advanced.windowBehavior.closeToTray.hint")}
          >
            <Switch
              id="settings-close-to-tray"
              checked={settings.closeToTray}
              onCheckedChange={(v) => updateSettings({ closeToTray: v })}
            />
          </Row>
          <Row
            label={t("settings.advanced.windowBehavior.quit.label")}
            hint={t("settings.advanced.windowBehavior.quit.hint")}
          >
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!inTauri}
              onClick={() => void quitApp()}
            >
              <Power data-icon="inline-start" />
              <Trans i18nKey="settings.advanced.windowBehavior.quit.button" components={{ brand: <bdi dir="ltr" /> }} />
            </Button>
          </Row>
        </div>
      </div>

      {/* LAST: Visually distinct destructive warning card for skipPermissions */}
      <label
        htmlFor="settings-skip-permissions"
        className="settings-card flex cursor-pointer items-start justify-between gap-4 border-destructive/45 bg-destructive/8 p-4"
      >
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-destructive">
            <TriangleAlert className="size-4 shrink-0 text-destructive" />
            <span>{t("settings.advanced.skipPermissions.title")}</span>
          </div>
          <p className="text-xs leading-6 text-muted-foreground">
            <Trans
              i18nKey="settings.advanced.skipPermissions.description"
              components={{
                code: (
                  <code
                    dir="ltr"
                    className="rounded bg-destructive/12 px-1.5 py-0.5 font-mono text-[0.6875rem] text-destructive [unicode-bidi:isolate]"
                  />
                ),
                agy: <bdi dir="ltr" />,
              }}
            />
          </p>
        </div>
        <Switch
          id="settings-skip-permissions"
          className="mt-0.5 shrink-0"
          checked={settings.skipPermissions}
          onCheckedChange={(v) => updateSettings({ skipPermissions: v })}
        />
      </label>
    </div>
  );
}
