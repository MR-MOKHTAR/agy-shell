import { AudioLines, Check, Languages } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";

import type { JobKind } from "@/lib/jobs/types";
import { cn } from "@/lib/utils";

export function WizardStepKind({
  selected,
  onSelect,
}: {
  selected: JobKind | null;
  onSelect: (kind: JobKind) => void;
}) {
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();

  const cards: Array<{
    kind: JobKind;
    icon: typeof AudioLines;
    title: string;
    desc: string;
    formats: string;
    accent: string;
  }> = [
    {
      kind: "transcribe",
      icon: AudioLines,
      title: t("batch.wizard.kind.transcribeTitle"),
      desc: t("batch.wizard.kind.transcribeDesc"),
      formats: t("batch.wizard.kind.transcribeFormats"),
      accent: "bg-primary/12 text-primary",
    },
    {
      kind: "translate",
      icon: Languages,
      title: t("batch.wizard.kind.translateTitle"),
      desc: t("batch.wizard.kind.translateDesc"),
      formats: t("batch.wizard.kind.translateFormats"),
      accent: "bg-success/12 text-success",
    },
  ];

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div className="text-center">
        <h2 className="text-xl font-bold text-foreground">{t("batch.wizard.kind.heading")}</h2>
        <p className="mt-1.5 text-sm text-muted-foreground">{t("batch.wizard.kind.hint")}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {cards.map((card) => {
          const Icon = card.icon;
          const active = selected === card.kind;
          return (
            <motion.button
              key={card.kind}
              type="button"
              whileHover={reducedMotion ? undefined : { y: -2 }}
              whileTap={reducedMotion ? undefined : { scale: 0.99 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              onClick={() => onSelect(card.kind)}
              className={cn(
                "group relative flex flex-col items-start gap-4 rounded-2xl border bg-card p-6 text-start shadow-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                active
                  ? "border-primary ring-2 ring-primary/25"
                  : "border-border hover:border-primary/45 hover:bg-card/90",
              )}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className={cn("grid size-12 place-items-center rounded-2xl", card.accent)}>
                  <Icon className="size-6" />
                </span>
                {active && (
                  <span className="grid size-6 place-items-center rounded-full bg-primary-solid text-primary-foreground">
                    <Check className="size-3.5" />
                  </span>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="text-base font-bold text-foreground">{card.title}</div>
                <p className="text-xs leading-6 text-muted-foreground">{card.desc}</p>
              </div>

              <div className="mt-auto pt-2">
                <span className="inline-flex rounded-full border border-border/70 bg-muted/60 px-2.5 py-1 text-[0.6875rem] font-medium text-muted-foreground">
                  {card.formats}
                </span>
              </div>
            </motion.button>
          );
        })}
      </div>
    </div>
  );
}
