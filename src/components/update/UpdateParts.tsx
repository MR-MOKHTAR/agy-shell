import { ArrowRight, CheckCircle2 } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Spinner } from "@/components/ui/spinner";
import { fa } from "@/lib/rtl";
import { cn } from "@/lib/utils";

/**
 * Shared pieces of the update cards (AgyShell itself and the agy CLI), so both cards and
 * their download progress look and read the same.
 */

/** Icon tile at the start of an update card header. */
export function UpdateIconTile({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "grid size-11 shrink-0 place-items-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/20 ring-inset",
        "*:[svg:not([class*='size-'])]:size-5",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** "1.2.0 → 1.3.0" as two chips, always left to right so the arrow points to the new version. */
export function VersionChange({ from, to, className }: { from?: string | null; to: string; className?: string }) {
  return (
    <span dir="ltr" className={cn("inline-flex items-center gap-1.5 font-mono text-[0.72rem] leading-none", className)}>
      {from && (
        <>
          <span className="rounded-md bg-foreground/7 px-1.5 py-1 text-muted-foreground">{from}</span>
          <ArrowRight aria-hidden="true" className="size-3.5 text-muted-foreground/70" />
        </>
      )}
      <span className="rounded-md bg-primary/14 px-1.5 py-1 font-semibold text-primary">{to}</span>
    </span>
  );
}

export interface DownloadMeterProps {
  /** Line above the bar, e.g. "Downloading the update…". */
  label: ReactNode;
  /** 0–100, or null when the size is unknown (indeterminate bar). */
  percent: number | null;
  state?: "active" | "done" | "error";
  /** "12 MB of 104 MB" */
  sizeText?: string | null;
  speedText?: string | null;
  etaText?: string | null;
  /** Extra small line under the stats (slow connection, retrying…). */
  note?: ReactNode;
  noteTone?: "muted" | "warning";
  className?: string;
}

/** Download progress: label and a large percentage, a thick bar, then size / speed / time left. */
export function DownloadMeter({
  label,
  percent,
  state = "active",
  sizeText,
  speedText,
  etaText,
  note,
  noteTone = "muted",
  className,
}: DownloadMeterProps) {
  const { t } = useTranslation();
  const shown = state === "done" ? 100 : percent;
  const stats = [sizeText, speedText, etaText].filter(Boolean) as string[];

  return (
    <div
      className={cn(
        "flex flex-col gap-2.5 rounded-2xl border p-4",
        state === "error"
          ? "border-destructive/35 bg-destructive/6"
          : state === "done"
            ? "border-success/30 bg-success/6"
            : "border-primary/20 bg-primary/5",
        className,
      )}
    >
      <div className="flex items-end justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-foreground">
          {state === "active" && <Spinner className="size-3.5 shrink-0 text-primary" />}
          {state === "done" && <CheckCircle2 className="size-3.5 shrink-0 text-success" />}
          <span className="truncate">{label}</span>
        </div>
        {shown !== null && (
          <span
            className={cn(
              "shrink-0 text-2xl leading-none font-semibold tabular-nums",
              state === "error" ? "text-destructive" : state === "done" ? "text-success" : "text-primary",
            )}
          >
            {t("common.percent", { value: fa(shown) })}
          </span>
        )}
      </div>

      <div
        className={cn(
          "h-2.5 w-full overflow-hidden rounded-full bg-foreground/10",
          shown === null && state === "active" && "progress-indeterminate",
        )}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={shown ?? undefined}
      >
        {shown !== null && (
          <div
            className={cn(
              "meter-fill h-full rounded-full transition-[width] duration-300",
              state === "error" ? "bg-destructive/70" : state === "done" ? "bg-success" : "bg-primary",
              state === "active" && "is-active",
            )}
            style={{ width: `${shown}%` }}
          />
        )}
      </div>

      {stats.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.7rem] leading-4 text-muted-foreground tabular-nums">
          {stats.map((s) => (
            <span key={s}>{s}</span>
          ))}
        </div>
      )}

      {note && (
        <p className={cn("text-[0.7rem] leading-4", noteTone === "warning" ? "text-warning" : "text-muted-foreground")}>
          {note}
        </p>
      )}
    </div>
  );
}
