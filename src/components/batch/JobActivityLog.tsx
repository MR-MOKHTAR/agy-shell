import { ChevronDown, Info, ScrollText, TriangleAlert, XCircle } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { JobLogEntry } from "@/lib/jobs/types";
import { fa } from "@/lib/rtl";
import { cn } from "@/lib/utils";
import { formatLogTime } from "./batch-format";

export function JobActivityLog({ entries }: { entries: JobLogEntry[] }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs"
    >
      <CollapsibleTrigger className="flex w-full items-center gap-2 px-5 py-3.5 text-start text-xs font-bold text-muted-foreground transition-colors outline-none hover:bg-muted/35 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset">
        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
        <ScrollText className="size-3.5 text-primary/80" />
        <span>{t("batch.job.log.heading", { n: fa(entries.length) })}</span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="max-h-72 overflow-y-auto border-t border-border/60 px-5 py-3">
          {entries.length === 0 ? (
            <p className="py-2 text-xs text-muted-foreground">{t("batch.job.log.empty")}</p>
          ) : (
            <ol className="flex flex-col gap-1.5">
              {entries
                .slice()
                .reverse()
                .map((entry, idx) => {
                  const formattedParams: Record<string, string | number> = {};
                  if (entry.params) {
                    for (const [k, v] of Object.entries(entry.params)) {
                      formattedParams[k] = typeof v === "number" ? fa(v) : v;
                    }
                  }
                  const Icon =
                    entry.level === "error" ? XCircle : entry.level === "warn" ? TriangleAlert : Info;
                  return (
                    <li key={`${entry.at}-${idx}`} className="flex items-start gap-2.5 text-xs">
                      <Icon
                        className={cn(
                          "mt-0.5 size-3.5 shrink-0",
                          entry.level === "error"
                            ? "text-destructive"
                            : entry.level === "warn"
                              ? "text-warning"
                              : "text-muted-foreground/75",
                        )}
                      />
                      <span className="shrink-0 font-mono text-[0.6875rem] text-muted-foreground tabular-nums">
                        {formatLogTime(entry.at, i18n.language)}
                      </span>
                      <span className="min-w-0 flex-1 leading-5 text-foreground/90" dir="auto">
                        {t(entry.key, { defaultValue: entry.key, ...formattedParams })}
                      </span>
                    </li>
                  );
                })}
            </ol>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
