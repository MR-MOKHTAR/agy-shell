import type * as React from "react";

import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

import { StatusBadge, type Status } from "./StatusBadge";

/**
 * A long-running task (download, install, transcription): what it is, how it stands,
 * how far it got, and what you can do with it.
 */
export function TaskCard({
  icon,
  title,
  description,
  status,
  statusLabel,
  progress,
  meta,
  actions,
  className,
}: {
  icon?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  status?: Status;
  statusLabel?: React.ReactNode;
  /** 0–100, `null` for unknown length, or leave out for no bar. */
  progress?: number | null;
  /** Small line under the bar, e.g. "12 MB of 40 MB · 2 MB/s". */
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  const tone = status === "error" ? "destructive" : status === "success" ? "success" : status === "warning" ? "warning" : "primary";
  return (
    <div
      data-slot="task-card"
      data-status={status}
      className={cn("flex flex-col gap-3 rounded-lg border border-border bg-card p-card", className)}
    >
      <div className="flex items-start gap-3">
        {icon && (
          <div className="flex size-control shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground [&_svg]:size-4">
            {icon}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-sm font-medium text-foreground">{title}</h3>
            {status && statusLabel && <StatusBadge status={status}>{statusLabel}</StatusBadge>}
          </div>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
      {progress !== undefined && (
        <div className="flex flex-col gap-2">
          <Progress value={progress} tone={tone} />
          {meta && <p className="text-xs text-muted-foreground tabular-nums">{meta}</p>}
        </div>
      )}
    </div>
  );
}
