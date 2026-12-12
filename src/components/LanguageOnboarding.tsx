import { ArrowLeft, ArrowRight } from "lucide-react";
import { useRef, type KeyboardEvent } from "react";

import { Logo } from "@/components/TaskIcon";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { resources, type UiLang } from "@/i18n";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";

interface LanguageCardOption {
  id: UiLang;
  nativeName: string;
  code: string;
  dir: "rtl" | "ltr";
  subline: string;
  fontClass: "font-arabic" | "font-latin";
}

const OPTIONS: LanguageCardOption[] = [
  {
    id: "fa",
    nativeName: "فارسی",
    code: "FA",
    dir: "rtl",
    subline: resources.fa.translation.languagePicker.cardSubline,
    fontClass: "font-arabic",
  },
  {
    id: "ar",
    nativeName: "العربية",
    code: "AR",
    dir: "rtl",
    subline: resources.ar.translation.languagePicker.cardSubline,
    fontClass: "font-arabic",
  },
  {
    id: "en",
    nativeName: "English",
    code: "EN",
    dir: "ltr",
    subline: resources.en.translation.languagePicker.cardSubline,
    fontClass: "font-latin",
  },
];

export function LanguageOnboarding() {
  const updateSettings = useApp((s) => s.updateSettings);
  const cardRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const handleSelect = (lang: UiLang) => {
    updateSettings({ uiLanguage: lang });
  };

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLButtonElement>) => {
    let nextIndex: number | null = null;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      nextIndex = (index + 1) % OPTIONS.length;
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      nextIndex = (index - 1 + OPTIONS.length) % OPTIONS.length;
    } else if (e.key === "Home") {
      nextIndex = 0;
    } else if (e.key === "End") {
      nextIndex = OPTIONS.length - 1;
    }
    if (nextIndex !== null) {
      e.preventDefault();
      cardRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <Dialog open>
      <DialogContent
        showCloseButton={false}
        onEscapeKeyDown={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          cardRefs.current[0]?.focus();
        }}
        className="gap-section sm:max-w-lg"
      >
        <DialogHeader className="items-center gap-4 text-center">
          <Logo className="size-12" />

          <DialogTitle className="flex flex-col items-center gap-1 text-center">
            <span
              dir="rtl"
              lang="fa"
              className="font-arabic text-lg font-semibold text-foreground"
            >
              {resources.fa.translation.languagePicker.heading}
            </span>
            <span
              dir="rtl"
              lang="ar"
              className="font-arabic text-base font-medium text-foreground"
            >
              {resources.ar.translation.languagePicker.heading}
            </span>
            <span
              dir="ltr"
              lang="en"
              className="font-latin text-sm font-medium text-muted-foreground"
            >
              {resources.en.translation.languagePicker.heading}
            </span>
          </DialogTitle>

          <DialogDescription className="sr-only">
            {resources.fa.translation.languagePicker.subtitle} / {resources.ar.translation.languagePicker.subtitle} /{" "}
            {resources.en.translation.languagePicker.subtitle}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2" role="group"
          aria-label={[
            resources.fa.translation.languagePicker.groupAria,
            resources.ar.translation.languagePicker.groupAria,
            resources.en.translation.languagePicker.groupAria,
          ].join(" / ")}
        >
          {OPTIONS.map((opt, idx) => {
            const ArrowIcon = opt.dir === "rtl" ? ArrowLeft : ArrowRight;
            return (
              // ui-lint-allow: full-width language card with arrow-key focus between cards
              <button
                key={opt.id}
                ref={(el) => {
                  cardRefs.current[idx] = el;
                }}
                type="button"
                dir={opt.dir}
                lang={opt.id}
                onClick={() => handleSelect(opt.id)}
                onKeyDown={(e) => handleKeyDown(idx, e)}
                className={cn(
                  "group flex w-full items-center justify-between gap-4 rounded-lg border border-border bg-card p-card text-start transition-colors duration-150 ease-out outline-none",
                  "hover:border-ring/60 hover:bg-accent",
                  "focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25",
                  "active:bg-accent/70",
                  opt.fontClass,
                )}
              >
                <div className="flex min-w-0 items-center gap-4">
                  <span
                    dir="ltr"
                    className="grid size-control shrink-0 place-items-center rounded-lg bg-primary/10 font-latin text-xs font-semibold text-primary"
                  >
                    {opt.code}
                  </span>
                  <div className="min-w-0">
                    <div className="text-base font-medium text-foreground">
                      {opt.nativeName}
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {opt.subline}
                    </div>
                  </div>
                </div>
                <ArrowIcon
                  className={cn(
                    "size-4 shrink-0 text-muted-foreground transition-colors duration-150 group-hover:text-primary group-focus-visible:text-primary",
                  )}
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
