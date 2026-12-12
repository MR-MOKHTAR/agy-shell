import { SettingsRow } from "@/components/app/Settings";
import { FolderOpen, Info, Power, RotateCcw, TriangleAlert } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import { toast } from "sonner";

import { MODES, NONE, PageHeader } from "@/components/settings/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { isRtlLang } from "@/i18n";
import { inTauri } from "@/lib/agy";
import { pickDirectory } from "@/lib/io";
import { useApp } from "@/lib/store";
import { DEFAULT_PREAMBLE } from "@/lib/tasks";
import { quitApp } from "@/lib/tray";

export function AdvancedTab() {
  const { t, i18n } = useTranslation();
  const isRtl = isRtlLang(i18n.language);
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);

  return (
    <div className="flex flex-col gap-section">
      <PageHeader
        title={t("settings.advanced.title")}
        hint={<Trans i18nKey="settings.advanced.hint" components={{ agy: <bdi dir="ltr" /> }} />}
      />

      {/* Notice for non-programmers */}
      <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/50 px-4 py-2 text-sm text-muted-foreground">
        <Info className="size-4 shrink-0 text-primary" />
        <span>{t("settings.advanced.notice")}</span>
      </div>

      {/* Execution & custom model settings */}
      <div className="panel divide-y divide-border px-card">
        <SettingsRow
          flush
          label={t("settings.advanced.mode.label")}
          htmlFor="settings-mode"
          description={
            <Trans
              i18nKey="settings.advanced.mode.hint"
              components={{ agy: <bdi dir="ltr" />, mode: <bdi dir="ltr" /> }}
            />
          }
          control={
            <>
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
            </>
          }
        />

        <SettingsRow
          flush
          label={t("settings.advanced.timeout.label")}
          htmlFor="settings-timeout"
          description={
            <Trans
              i18nKey="settings.advanced.timeout.hint"
              components={{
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
              <Input
                id="settings-timeout"
                dir="ltr"
                placeholder="10m"
                value={settings.timeout}
                onChange={(e) => updateSettings({ timeout: e.target.value.trim() })}
                className="w-44 font-mono text-xs placeholder:font-sans"
              />
            </>
          }
        />

        <SettingsRow
          flush
          stacked
          label={t("settings.advanced.cwd.label")}
          htmlFor="settings-cwd"
          description={<Trans i18nKey="settings.advanced.cwd.hint" components={{ agy: <bdi dir="ltr" /> }} />}
          control={
            <>
              <div className="flex w-full max-w-xl items-center gap-2">
                <Input
                  id="settings-cwd"
                  dir="ltr"
                  placeholder="~"
                  value={settings.cwd}
                  onChange={(e) => updateSettings({ cwd: e.target.value })}
                  className="min-w-0 flex-1 font-mono text-xs placeholder:font-sans"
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
            </>
          }
        />

        <SettingsRow
          flush
          stacked
          label={t("settings.advanced.customModel.label")}
          htmlFor="settings-custom-model"
          description={t("settings.advanced.customModel.hint")}
          control={
            <>
              <Input
                id="settings-custom-model"
                dir={settings.model ? "ltr" : isRtl ? "rtl" : "ltr"}
                className="w-full max-w-xl font-mono text-xs placeholder:font-sans"
                placeholder={t("settings.advanced.customModel.placeholder")}
                value={settings.model}
                onChange={(e) => updateSettings({ model: e.target.value.trim() })}
              />
            </>
          }
        />
      </div>

      {/* Extra CLI arguments card */}
      <div className="panel flex flex-col gap-2 p-card">
        <div>
          <Label htmlFor="settings-extra-args" className="text-sm">
            {t("settings.advanced.extraArgs.label")}
          </Label>
          <p className="mt-1 text-sm text-muted-foreground">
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
          className="min-h-20 w-full resize-y rounded-lg border border-input bg-background p-2 font-mono text-xs leading-6 outline-none placeholder:font-sans placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>

      {/* Global preamble card */}
      <div className="panel flex flex-col gap-2 p-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <Label htmlFor="settings-preamble" className="text-sm">
              {t("settings.advanced.preamble.label")}
            </Label>
            <p className="mt-1 text-sm text-muted-foreground">
              {t("settings.advanced.preamble.hint")}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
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
          className="min-h-24 w-full resize-y rounded-lg border border-input bg-background p-3 text-xs leading-6 outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>

      {/* Window behavior card */}
      <div className="panel px-card pt-card pb-1">
        <div className="pb-2">
          <div className="text-sm font-medium">{t("settings.advanced.windowBehavior.title")}</div>
          <div className="mt-1 text-sm text-muted-foreground">{t("settings.advanced.windowBehavior.hint")}</div>
        </div>
        <div className="divide-y divide-border border-t border-border">
          <SettingsRow
            flush
            label={t("settings.advanced.windowBehavior.closeToTray.label")}
            htmlFor="settings-close-to-tray"
            description={t("settings.advanced.windowBehavior.closeToTray.hint")}
            control={
              <>
                <Switch
                  id="settings-close-to-tray"
                  checked={settings.closeToTray}
                  onCheckedChange={(v) => updateSettings({ closeToTray: v })}
                />
              </>
            }
          />
          <SettingsRow
            flush
            label={t("settings.advanced.windowBehavior.quit.label")}
            description={t("settings.advanced.windowBehavior.quit.hint")}
            control={
              <>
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
              </>
            }
          />
        </div>
      </div>

      {/* LAST: Visually distinct destructive warning card for skipPermissions */}
      <label
        htmlFor="settings-skip-permissions"
        className="panel flex cursor-pointer items-start justify-between gap-4 border-destructive/30 bg-destructive/10 p-card"
      >
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-destructive">
            <TriangleAlert className="size-4 shrink-0 text-destructive" />
            <span>{t("settings.advanced.skipPermissions.title")}</span>
          </div>
          <p className="text-sm text-muted-foreground">
            <Trans
              i18nKey="settings.advanced.skipPermissions.description"
              components={{
                code: (
                  <code
                    dir="ltr"
                    className="rounded-sm bg-destructive/10 px-2 py-1 font-mono text-xs text-destructive bidi-isolate"
                  />
                ),
                agy: <bdi dir="ltr" />,
              }}
            />
          </p>
        </div>
        <Switch
          id="settings-skip-permissions"
          className="mt-1 shrink-0"
          checked={settings.skipPermissions}
          onCheckedChange={(v) => updateSettings({ skipPermissions: v })}
        />
      </label>
    </div>
  );
}
