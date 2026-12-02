import { Check, ChevronDown } from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Chip } from "@/components/Chip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { focusInput, useActiveTask, useApp } from "@/lib/store";
import { LANGUAGE_CODE_BY_VALUE, LANGUAGES } from "@/lib/tasks";
import { cn } from "@/lib/utils";

function LanguageSection({
  value,
  displayValue,
  onChange,
  onPicked,
}: {
  value: string;
  displayValue: string;
  onChange: (lang: string) => void;
  onPicked: () => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(displayValue);
  const dirtyRef = useRef(false);
  const pickedRef = useRef(false);
  const latest = useRef({ draft, value, onChange });
  latest.current = { draft, value, onChange };

  const commit = () => {
    if (pickedRef.current || !dirtyRef.current) return;
    const { draft: d, value: v, onChange: cb } = latest.current;
    const clean = d.trim();
    if (clean && clean !== v) cb(clean);
  };

  // Preserve custom typed language when the popover closes.
  useEffect(() => () => commit(), []);

  return (
    <div role="radiogroup" aria-label={t("composer.languagePicker.label")}>
      <div className="px-2 py-1 text-xs font-medium text-muted-foreground">
        {t("composer.languagePicker.label")}
      </div>
      <input
        value={draft}
        dir="auto"
        placeholder={t("composer.languagePicker.customPlaceholder")}
        onChange={(e) => {
          pickedRef.current = false;
          dirtyRef.current = true;
          setDraft(e.target.value);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
            pickedRef.current = true;
            onPicked();
          }
        }}
        className="mx-1 mb-1 h-8 w-[calc(100%-0.5rem)] rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 dark:bg-input/30"
      />
      <div className="flex flex-col gap-0.5">
        {LANGUAGES.map((lang) => {
          const on = lang === value;
          const code = LANGUAGE_CODE_BY_VALUE[lang];
          const label = code ? t(`languages.${code}`) : lang;
          return (
            <button
              key={lang}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => {
                pickedRef.current = true;
                dirtyRef.current = false;
                setDraft(label);
                onChange(lang);
                onPicked();
              }}
              className={cn(
                "flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-start transition-colors outline-none hover:bg-accent focus-visible:bg-accent",
                on && "bg-primary/8",
              )}
            >
              <span
                dir="auto"
                className={cn("min-w-0 flex-1 truncate text-sm", on ? "font-semibold text-primary" : "font-medium")}
              >
                {label}
              </span>
              {on && <Check className="size-4 shrink-0 text-primary" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Target language picker chip, rendered only when the active task uses a target language. */
export const LanguagePicker = memo(function LanguagePicker() {
  const { t } = useTranslation();
  const task = useActiveTask();
  const languages = useApp((s) => s.languages);
  const setLanguage = useApp((s) => s.setLanguage);
  const busy = useApp((s) => !!s.running);
  const [open, setOpen] = useState(false);

  if (!task || !task.useLanguage) return null;

  const value = languages[task.id] || task.defaultLanguage || LANGUAGES[0];
  const code = LANGUAGE_CODE_BY_VALUE[value];
  const displayValue = code ? t(`languages.${code}`) : value;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild disabled={busy}>
        <Chip
          className="h-7 min-w-0 shrink rounded-lg px-2 text-xs text-muted-foreground hover:bg-foreground/6 hover:text-foreground aria-expanded:bg-foreground/6 aria-expanded:text-foreground"
          title={t("composer.languagePicker.chipTitle", { language: displayValue })}
        >
          <span className="hidden font-normal text-muted-foreground/80 sm:inline">
            {t("composer.languagePicker.labelColon")}
          </span>
          <span className="min-w-0 truncate text-foreground/85" dir="auto">
            {displayValue}
          </span>
          <ChevronDown className="size-3 opacity-55" />
        </Chip>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        sideOffset={8}
        collisionPadding={8}
        className="max-h-(--radix-popover-content-available-height) w-64 gap-0 overflow-y-auto p-1.5"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          focusInput();
        }}
      >
        <LanguageSection
          value={value}
          displayValue={displayValue}
          onChange={(lang) => setLanguage(task.id, lang)}
          onPicked={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  );
});
