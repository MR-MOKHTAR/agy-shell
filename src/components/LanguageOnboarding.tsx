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
  fontFamily: string;
}

const OPTIONS: LanguageCardOption[] = [
  {
    id: "fa",
    nativeName: "فارسی",
    code: "FA",
    dir: "rtl",
    subline: resources.fa.translation.languagePicker.cardSubline,
    fontFamily: "'Vazirmatn Variable', 'Vazirmatn', Tahoma, sans-serif",
  },
  {
    id: "ar",
    nativeName: "العربية",
    code: "AR",
    dir: "rtl",
    subline: resources.ar.translation.languagePicker.cardSubline,
    fontFamily: "'Vazirmatn Variable', 'Vazirmatn', Tahoma, sans-serif",
  },
  {
    id: "en",
    nativeName: "English",
    code: "EN",
    dir: "ltr",
    subline: resources.en.translation.languagePicker.cardSubline,
    fontFamily: "'Geist Variable', system-ui, sans-serif",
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
        className="surface-dialog max-w-[calc(100%-2rem)] gap-6 rounded-3xl p-6 sm:max-w-lg sm:p-7"
      >
        <DialogHeader className="items-center gap-4 text-center">
          <div className="relative grid place-items-center">
            <span className="logo-glow pointer-events-none absolute -inset-3 rounded-full" aria-hidden="true" />
            <Logo className="relative size-14 rounded-2xl" />
          </div>

          <DialogTitle className="flex flex-col items-center gap-1.5 text-center leading-snug">
            <span
              dir="rtl"
              lang="fa"
              className="text-lg font-bold tracking-tight text-foreground"
              style={{ fontFamily: "'Vazirmatn Variable', 'Vazirmatn', Tahoma, sans-serif" }}
            >
              {resources.fa.translation.languagePicker.heading}
            </span>
            <span
              dir="rtl"
              lang="ar"
              className="text-base font-semibold text-foreground/85"
              style={{ fontFamily: "'Vazirmatn Variable', 'Vazirmatn', Tahoma, sans-serif" }}
            >
              {resources.ar.translation.languagePicker.heading}
            </span>
            <span
              dir="ltr"
              lang="en"
              className="text-[0.9375rem] font-semibold text-muted-foreground"
              style={{ fontFamily: "'Geist Variable', system-ui, sans-serif" }}
            >
              {resources.en.translation.languagePicker.heading}
            </span>
          </DialogTitle>

          <DialogDescription className="sr-only">
            {resources.fa.translation.languagePicker.subtitle} / {resources.ar.translation.languagePicker.subtitle} /{" "}
            {resources.en.translation.languagePicker.subtitle}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2.5" role="group" aria-label="Language selection">
          {OPTIONS.map((opt, idx) => {
            const ArrowIcon = opt.dir === "rtl" ? ArrowLeft : ArrowRight;
            return (
              <button
                key={opt.id}
                ref={(el) => {
                  cardRefs.current[idx] = el;
                }}
                type="button"
                dir={opt.dir}
                lang={opt.id}
                style={{ fontFamily: opt.fontFamily }}
                onClick={() => handleSelect(opt.id)}
                onKeyDown={(e) => handleKeyDown(idx, e)}
                className={cn(
                  "group flex w-full items-center justify-between gap-4 rounded-2xl border border-border/75 bg-background/45 px-4 py-3.5 text-start transition-all outline-none",
                  "hover:border-primary/55 hover:bg-primary/8 hover:shadow-sm",
                  "focus-visible:border-primary focus-visible:bg-primary/8 focus-visible:ring-3 focus-visible:ring-primary/30",
                  "active:scale-[0.995]",
                )}
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <span
                    dir="ltr"
                    className="grid size-10 shrink-0 place-items-center rounded-xl border border-primary/20 bg-primary/10 text-xs font-bold tracking-wider text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground group-focus-visible:bg-primary group-focus-visible:text-primary-foreground"
                    style={{ fontFamily: "'Geist Variable', system-ui, sans-serif" }}
                  >
                    {opt.code}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[1.0625rem] leading-tight font-bold text-foreground">
                      {opt.nativeName}
                    </div>
                    <div className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {opt.subline}
                    </div>
                  </div>
                </div>
                <ArrowIcon
                  className={cn(
                    "size-4 shrink-0 text-muted-foreground/60 transition-all group-hover:text-primary group-focus-visible:text-primary",
                    opt.dir === "rtl"
                      ? "group-hover:-translate-x-0.5 group-focus-visible:-translate-x-0.5"
                      : "group-hover:translate-x-0.5 group-focus-visible:translate-x-0.5",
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
