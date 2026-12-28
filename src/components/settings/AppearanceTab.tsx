import { Chip } from "@/components/app/Chip";
import { OptionRow } from "@/components/app/OptionRow";
import { Check, ChevronDown, Monitor, Moon, Power, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { SettingsRow, SettingsSection } from "@/components/app/Settings";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { UiLang } from "@/i18n";
import { inTauri } from "@/lib/agy";
import { quitApp } from "@/lib/tray";
import { EXPORT_FONTS, EXPORT_FONT_SIZES } from "@/lib/export/exporting";
import { fa } from "@/lib/rtl";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";

const LANGUAGE_OPTIONS: { id: UiLang; label: string; dir: "rtl" | "ltr" }[] = [
  { id: "fa", label: "فارسی", dir: "rtl" },
  { id: "ar", label: "العربية", dir: "rtl" },
  { id: "en", label: "English", dir: "ltr" },
];

function ExportFontCombobox({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (font: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  const commit = (raw: string) => {
    const clean = raw.trim();
    if (clean) {
      if (clean !== value) onChange(clean);
      setDraft(clean);
    } else {
      const fallback = EXPORT_FONTS[0];
      onChange(fallback);
      setDraft(fallback);
    }
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div dir="ltr" className="relative flex w-56 max-w-full items-center">
          <Input
            id={id}
            dir="ltr"
            role="combobox"
            aria-expanded={open}
            aria-autocomplete="list"
            value={draft}
            placeholder={t("settings.appearance.export.font.placeholder")}
            onChange={(e) => {
              const next = e.target.value;
              setDraft(next);
              if (next.trim()) onChange(next.trim());
            }}
            onBlur={() => commit(draft)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setOpen(true);
              } else if (e.key === "Enter") {
                e.preventDefault();
                commit(draft);
                setOpen(false);
              } else if (e.key === "Escape") {
                setOpen(false);
              }
            }}
            className="pe-10 text-start"
          />
          <PopoverTrigger asChild>
            <Chip
              shape="icon"
              aria-label={t("settings.appearance.export.font.suggestionsAria")}
              className="absolute end-1 top-1/2 -translate-y-1/2"
            >
              <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
            </Chip>
          </PopoverTrigger>
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="end"
        sideOffset={6}
        className="w-56 gap-1 p-2"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <div role="listbox" aria-label={t("settings.appearance.export.font.suggestionsAria")} className="flex flex-col gap-1">
          {EXPORT_FONTS.map((font) => {
            const active = value.trim().toLowerCase() === font.toLowerCase();
            return (
              <OptionRow
                key={font}
                role="option"
                selected={active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setDraft(font);
                  onChange(font);
                  setOpen(false);
                }}
              >
                <span
                  dir="ltr"
                  className={cn("truncate text-start", active ? "font-medium text-primary" : "font-normal")}
                >
                  {font}
                </span>
                {active && <Check className="size-4 shrink-0 text-primary" />}
              </OptionRow>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function AppearanceTab() {
  const { t } = useTranslation();
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);
  const activeLang: UiLang = settings.uiLanguage || "fa";

  return (
    <div className="flex flex-col gap-4">
      <SettingsSection>
        <SettingsRow
          label={t("settings.appearance.language.title")}
          control={
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              spacing={0}
              value={activeLang}
              onValueChange={(v) => v && updateSettings({ uiLanguage: v as UiLang })}
              aria-label={t("settings.appearance.language.title")}
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <ToggleGroupItem key={opt.id} value={opt.id}>
                  <bdi lang={opt.id} dir={opt.dir}>{opt.label}</bdi>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          }
        />
        <SettingsRow
          label={t("settings.appearance.themeMode.title")}
          control={
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              spacing={0}
              value={settings.theme}
              onValueChange={(v) => v && updateSettings({ theme: v as typeof settings.theme })}
              aria-label={t("settings.appearance.themeMode.title")}
            >
              <ToggleGroupItem value="system">
                <Monitor />
                {t("settings.appearance.themeMode.system")}
              </ToggleGroupItem>
              <ToggleGroupItem value="light">
                <Sun />
                {t("settings.appearance.themeMode.light")}
              </ToggleGroupItem>
              <ToggleGroupItem value="dark">
                <Moon />
                {t("settings.appearance.themeMode.dark")}
              </ToggleGroupItem>
            </ToggleGroup>
          }
        />
        <SettingsRow
          label={t("settings.appearance.uiScale.label")}
          htmlFor="settings-ui-scale"
          control={
            <>
              <Select value={String(settings.uiScale)} onValueChange={(v) => updateSettings({ uiScale: Number(v) })}>
                <SelectTrigger id="settings-ui-scale" className="min-w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  {[90, 100, 110, 125, 140].map((v) => (
                    <SelectItem key={v} value={String(v)}>
                      {t("common.percent", { value: fa(v) })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          }
        />
      </SettingsSection>

      <SettingsSection title={t("settings.appearance.windowBehavior.title")}>
        <SettingsRow
          label={t("settings.appearance.windowBehavior.closeToTray.label")}
          htmlFor="settings-close-to-tray"
          description={t("settings.appearance.windowBehavior.closeToTray.hint")}
          control={
            <Switch
              id="settings-close-to-tray"
              checked={settings.closeToTray}
              onCheckedChange={(v) => updateSettings({ closeToTray: v })}
            />
          }
        />
        <SettingsRow
          label={t("settings.appearance.windowBehavior.quit.label")}
          description={t("settings.appearance.windowBehavior.quit.hint")}
          control={
            <Button variant="outline" size="sm" disabled={!inTauri} onClick={() => void quitApp()}>
              <Power data-icon="inline-start" />
              <Trans i18nKey="settings.appearance.windowBehavior.quit.button" components={{ brand: <bdi dir="ltr" /> }} />
            </Button>
          }
        />
      </SettingsSection>
    </div>
  );
}

export function ExportTab() {
  const { t } = useTranslation();
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);

  return (
    <SettingsSection title={t("settings.appearance.export.title")} description={t("settings.appearance.export.hint")}>
      <div className="divide-y divide-border px-card">
        <SettingsRow
          flush
          label={t("settings.appearance.export.font.label")}
          htmlFor="settings-export-font"
          description={t("settings.appearance.export.font.hint")}
          control={
            <>
              <ExportFontCombobox
                id="settings-export-font"
                value={settings.exportFont}
                onChange={(font) => updateSettings({ exportFont: font })}
              />
            </>
          }
        />
        <SettingsRow
          flush
          label={t("settings.appearance.export.fontSize.label")}
          htmlFor="settings-export-font-size"
          description={t("settings.appearance.export.fontSize.hint")}
          control={
            <>
              <Select
                value={String(settings.exportFontSize)}
                onValueChange={(v) => updateSettings({ exportFontSize: Number(v) })}
              >
                <SelectTrigger id="settings-export-font-size" className="min-w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  {EXPORT_FONT_SIZES.map((sz) => (
                    <SelectItem key={sz} value={String(sz)}>
                      <bdi dir="ltr" className="tabular-nums">
                        {t("settings.appearance.export.fontSize.pt", { value: fa(sz) })}
                      </bdi>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          }
        />
        <SettingsRow
          flush
          label={t("settings.appearance.export.justify.label")}
          htmlFor="settings-export-justify"
          description={t("settings.appearance.export.justify.hint")}
          control={
            <>
              <Switch
                id="settings-export-justify"
                checked={settings.exportJustify}
                onCheckedChange={(v) => updateSettings({ exportJustify: v })}
              />
            </>
          }
        />
      </div>
    </SettingsSection>
  );
}
