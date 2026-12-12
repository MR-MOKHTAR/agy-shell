import { Check, ChevronDown, Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { SettingsRow, SettingsSection } from "@/components/app/Settings";
import { PageHeader, Row } from "@/components/settings/shared";
import { Input } from "@/components/ui/input";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { UiLang } from "@/i18n";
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
        <div className="relative flex w-56 items-center">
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
            className="h-control pe-8 text-start"
          />
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={t("settings.appearance.export.font.suggestionsAria")}
              className="absolute end-1 inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
            </button>
          </PopoverTrigger>
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="end"
        sideOffset={6}
        className="w-56 gap-0.5 p-2"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <div role="listbox" aria-label={t("settings.appearance.export.font.suggestionsAria")} className="flex flex-col gap-0.5">
          {EXPORT_FONTS.map((font) => {
            const active = value.trim().toLowerCase() === font.toLowerCase();
            return (
              <button
                key={font}
                type="button"
                role="option"
                aria-selected={active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setDraft(font);
                  onChange(font);
                  setOpen(false);
                }}
                className={cn(
                  "flex min-h-control-sm w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-sm transition-colors duration-150 ease-out outline-none hover:bg-accent focus-visible:bg-accent active:bg-accent/70",
                  active && "bg-primary/10",
                )}
              >
                <span
                  dir="ltr"
                  className={cn("truncate text-start", active ? "font-medium text-primary" : "font-normal")}
                >
                  {font}
                </span>
                {active && <Check className="size-4 shrink-0 text-primary" />}
              </button>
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
    <div className="flex flex-col gap-section">
      <PageHeader title={t("settings.appearance.title")} hint={t("settings.appearance.hint")} />

      <SettingsSection>
        <SettingsRow
          label={t("settings.appearance.language.title")}
          description={t("settings.appearance.language.hint")}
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
                <ToggleGroupItem key={opt.id} value={opt.id} lang={opt.id} dir={opt.dir}>
                  {opt.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          }
        />
        <SettingsRow
          label={t("settings.appearance.themeMode.title")}
          description={t("settings.appearance.themeMode.hint")}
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
      </SettingsSection>

      <div className="panel px-card">
        <Row label={t("settings.appearance.uiScale.label")} htmlFor="settings-ui-scale">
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
        </Row>
      </div>

      <SettingsSection title={t("settings.appearance.export.title")} description={t("settings.appearance.export.hint")}>
        <div className="divide-y divide-border px-card">
          <Row
            label={t("settings.appearance.export.font.label")}
            htmlFor="settings-export-font"
            hint={t("settings.appearance.export.font.hint")}
          >
            <ExportFontCombobox
              id="settings-export-font"
              value={settings.exportFont}
              onChange={(font) => updateSettings({ exportFont: font })}
            />
          </Row>
          <Row
            label={t("settings.appearance.export.fontSize.label")}
            htmlFor="settings-export-font-size"
            hint={t("settings.appearance.export.fontSize.hint")}
          >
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
          </Row>
          <Row
            label={t("settings.appearance.export.justify.label")}
            htmlFor="settings-export-justify"
            hint={t("settings.appearance.export.justify.hint")}
          >
            <Switch
              id="settings-export-justify"
              checked={settings.exportJustify}
              onCheckedChange={(v) => updateSettings({ exportJustify: v })}
            />
          </Row>
        </div>
      </SettingsSection>
    </div>
  );
}
