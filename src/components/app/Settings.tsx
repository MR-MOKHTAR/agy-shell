import type * as React from "react";

import { cn } from "@/lib/utils";

/**
 * A titled group of settings rows inside one bordered card.
 */
export function SettingsSection({
  title,
  description,
  actions,
  children,
  className,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section data-slot="settings-section" className={cn("flex flex-col gap-3", className)}>
      {(title || actions) && (
        <div className="flex items-end justify-between gap-4">
          <div className="min-w-0">
            {title && <h2 className="text-base font-semibold text-foreground">{title}</h2>}
            {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className="divide-y divide-border rounded-lg border border-border bg-card">{children}</div>
    </section>
  );
}

/**
 * One setting: label and help text at the start, its control at the end.
 * `children` render under the row, for extra detail that belongs to it.
 */
export function SettingsRow({
  label,
  description,
  control,
  htmlFor,
  stacked = false,
  disabled = false,
  children,
  className,
}: {
  label: React.ReactNode;
  description?: React.ReactNode;
  control?: React.ReactNode;
  /** id of the control, so clicking the label focuses it. */
  htmlFor?: string;
  /** Put the control under the label, for wide controls such as a text field. */
  stacked?: boolean;
  disabled?: boolean;
  children?: React.ReactNode;
  className?: string;
}) {
  const Label = htmlFor ? "label" : "div";
  return (
    <div
      data-slot="settings-row"
      data-disabled={disabled || undefined}
      className={cn("flex flex-col gap-3 p-card data-disabled:opacity-60", className)}
    >
      <div className={cn("flex gap-4", stacked ? "flex-col gap-2" : "items-center justify-between")}>
        <div className="min-w-0 flex-1">
          <Label htmlFor={htmlFor} className="block text-sm font-medium text-foreground">
            {label}
          </Label>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
        {control && <div className={cn("flex shrink-0 items-center gap-2", stacked && "w-full")}>{control}</div>}
      </div>
      {children}
    </div>
  );
}
