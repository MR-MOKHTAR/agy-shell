import { Check, ChevronDown, Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { BACKGROUNDS, BackdropArt, normalizeBackdropId } from "@/components/Backdrop";
import { PageHeader, Row } from "@/components/settings/shared";
import { Input } from "@/components/ui/input";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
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
            className="h-9 pe-8 text-start"
          />
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={t("settings.appearance.export.font.suggestionsAria")}
              className="absolute end-1 inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
            </button>
          </PopoverTrigger>
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="end"
        sideOffset={6}
        className="w-56 gap-0.5 p-1.5"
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
                  "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-sm transition-colors outline-none hover:bg-accent focus-visible:bg-accent",
                  active && "bg-primary/8",
                )}
              >
                <span
                  dir="ltr"
                  className={cn("truncate text-start", active ? "font-semibold text-primary" : "font-medium")}
                >
                  {font}
                </span>
                {active && <Check className="size-3.5 shrink-0 text-primary" />}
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
  const normalizedBg = normalizeBackdropId(settings.background);
  const activeLang: UiLang = settings.uiLanguage || "fa";

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t("settings.appearance.title")} hint={t("settings.appearance.hint")} />

      <div className="settings-card flex flex-wrap items-center justify-between gap-3 p-3.5">
        <div>
          <div className="text-sm font-medium">{t("settings.appearance.language.title")}</div>
          <div className="mt-0.5 text-xs text-muted-foreground">{t("settings.appearance.language.hint")}</div>
        </div>
        <div
          className="inline-flex items-center gap-1 rounded-xl border border-border/60 bg-background/45 p-1"
          role="radiogroup"
          aria-label={t("settings.appearance.language.title")}
        >
          {LANGUAGE_OPTIONS.map((opt) => {
            const active = activeLang === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                lang={opt.id}
                dir={opt.dir}
                onClick={() => updateSettings({ uiLanguage: opt.id })}
                className={cn(
                  "inline-flex items-center rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                  active
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-foreground/6 hover:text-foreground",
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="settings-card flex flex-wrap items-center justify-between gap-3 p-3.5">
        <div>
          <div className="text-sm font-medium">{t("settings.appearance.themeMode.title")}</div>
          <div className="mt-0.5 text-xs text-muted-foreground">{t("settings.appearance.themeMode.hint")}</div>
        </div>
        <div
          className="inline-flex items-center gap-1 rounded-xl border border-border/60 bg-background/45 p-1"
          role="radiogroup"
          aria-label={t("settings.appearance.themeMode.title")}
        >
          {(
            [
              { id: "light", label: t("settings.appearance.themeMode.light"), icon: <Sun className="size-3.5" /> },
              { id: "dark", label: t("settings.appearance.themeMode.dark"), icon: <Moon className="size-3.5" /> },
              { id: "system", label: t("settings.appearance.themeMode.system"), icon: <Monitor className="size-3.5" /> },
            ] as const
          ).map((m) => {
            const active = settings.theme === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => updateSettings({ theme: m.id })}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                  active
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:bg-foreground/6 hover:text-foreground",
                )}
              >
                {m.icon}
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="settings-card flex flex-col gap-3 p-3.5">
        <div>
          <div className="text-sm font-medium">{t("settings.appearance.backdrop.title")}</div>
          <div className="mt-0.5 text-xs text-muted-foreground">{t("settings.appearance.backdrop.hint")}</div>
        </div>
        <div
          className="grid grid-cols-2 gap-2.5 sm:grid-cols-3"
          role="radiogroup"
          aria-label={t("settings.appearance.backdrop.ariaLabel")}
        >
          {BACKGROUNDS.map((b, idx) => {
            const active = normalizedBg === b.id;
            const featured = idx === 0;
            return (
              <button
                key={b.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => updateSettings({ background: b.id })}
                className={cn(
                  "group flex flex-col overflow-hidden rounded-xl border text-start transition-all outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
                  featured && "col-span-2 sm:col-span-3 sm:flex-row",
                  active
                    ? "border-primary bg-primary/6 ring-2 ring-primary/30"
                    : "border-border/80 bg-background/30 hover:border-primary/45",
                )}
              >
                <div
                  className={cn(
                    "backdrop-thumb relative h-24 w-full border-b border-border/40",
                    featured && "sm:h-auto sm:min-h-24 sm:w-56 sm:shrink-0 sm:border-e sm:border-b-0",
                    `theme-${b.id}`,
                  )}
                  aria-hidden
                >
                  <div className="backdrop-thumb-inner">
                    <BackdropArt id={b.id} />
                  </div>
                  {/* small preview: a message and an answer in this theme's colours */}
                  <div className="relative z-10 flex h-full flex-col justify-between p-2.5">
                    <div className="flex justify-start">
                      <div
                        className="rounded-lg rounded-ee-[3px] border px-2 py-1 shadow-xs"
                        style={{
                          background: "color-mix(in oklch, var(--th-accent-1) 18%, var(--th-elevated))",
                          borderColor: "color-mix(in oklch, var(--th-accent-1) 32%, transparent)",
                        }}
                      >
                        <div className="h-1 w-9 rounded-full opacity-75" style={{ background: "var(--th-fg)" }} />
                      </div>
                    </div>
                    <div
                      className="w-4/5 max-w-44 rounded-xl rounded-ss-[3px] border p-1.5 shadow-sm"
                      style={{
                        background: "var(--th-elevated)",
                        borderColor: "color-mix(in oklch, var(--th-fg) 14%, transparent)",
                      }}
                    >
                      <div className="mb-1 h-1 w-5 rounded-full" style={{ background: "var(--th-accent-1)" }} />
                      <div className="mb-0.5 h-1 w-14 rounded-full opacity-55" style={{ background: "var(--th-fg)" }} />
                      <div className="h-1 w-10 rounded-full opacity-30" style={{ background: "var(--th-fg)" }} />
                    </div>
                  </div>
                  <span
                    className="absolute end-2 bottom-2 z-10 flex items-center gap-1 rounded-full border px-1.5 py-1 shadow-xs"
                    style={{
                      background: "color-mix(in oklch, var(--th-elevated) 88%, transparent)",
                      borderColor: "color-mix(in oklch, var(--th-fg) 14%, transparent)",
                    }}
                  >
                    {b.swatches.map((c, i) => (
                      <span key={i} className="size-2.5 rounded-full ring-1 ring-white/25" style={{ backgroundColor: c }} />
                    ))}
                  </span>
                </div>
                <div className={cn("px-2.5 py-2", featured && "flex flex-1 flex-col justify-center sm:px-4 sm:py-3")}>
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className={cn("text-xs font-bold", featured && "sm:text-sm", active && "text-primary")}>
                        {t(b.titleKey)}
                      </span>
                      {featured && (
                        <span className="rounded-full bg-primary/12 px-1.5 py-0.5 text-[0.625rem] font-medium text-primary">
                          {t("common.default")}
                        </span>
                      )}
                    </div>
                    {active && <Check className="size-3.5 shrink-0 text-primary" />}
                  </div>
                  <div
                    className={cn(
                      "mt-0.5 text-[0.6875rem] text-muted-foreground",
                      featured ? "sm:mt-1 sm:text-xs" : "truncate",
                    )}
                  >
                    {t(b.hintKey)}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="settings-card divide-y divide-border/45 px-4">
        <Row
          label={t("settings.appearance.motion.label")}
          htmlFor="settings-bg-motion"
          hint={t("settings.appearance.motion.hint")}
        >
          <Switch
            id="settings-bg-motion"
            checked={settings.backgroundMotion}
            disabled={normalizedBg === "plain"}
            onCheckedChange={(v) => updateSettings({ backgroundMotion: v })}
          />
        </Row>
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

      <div className="settings-card px-4 pt-3.5 pb-1">
        <div className="pb-2">
          <div className="text-sm font-medium">{t("settings.appearance.export.title")}</div>
          <div className="mt-0.5 text-xs text-muted-foreground">{t("settings.appearance.export.hint")}</div>
        </div>
        <div className="divide-y divide-border/45 border-t border-border/45">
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
      </div>
    </div>
  );
}
