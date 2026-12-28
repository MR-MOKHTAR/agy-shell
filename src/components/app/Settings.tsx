import type * as React from "react";

import { ChevronDown } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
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
 * One setting: label and help text at the start, its control at the end. The row is a size
 * container: when it is narrow (under 28rem) the control moves under the label instead of
 * squeezing the label to one word per line. `children` render under the row, for extra detail
 * that belongs to it.
 */
export function SettingsRow({
  label,
  description,
  control,
  htmlFor,
  stacked = false,
  flush = false,
  disabled = false,
  children,
  className,
}: {
  label: React.ReactNode;
  description?: React.ReactNode;
  control?: React.ReactNode;
  /** id of the control, so clicking the label focuses it. */
  htmlFor?: string;
  /** Put the control under the label, for wide controls such as a text or path field. */
  stacked?: boolean;
  /** No side padding, for a row inside a card that already pads its sides. */
  flush?: boolean;
  disabled?: boolean;
  children?: React.ReactNode;
  className?: string;
}) {
  const Label = htmlFor ? "label" : "div";
  return (
    <div
      data-slot="settings-row"
      data-disabled={disabled || undefined}
      className={cn("@container flex flex-col gap-3 data-disabled:opacity-60", flush ? "py-card" : "p-card", className)}
    >
      <div
        className={cn(
          "flex flex-col gap-2",
          !stacked && "@md:flex-row @md:items-center @md:justify-between @md:gap-4",
        )}
      >
        <div className={cn("min-w-0", !stacked && "@md:min-w-40 @md:flex-1")}>
          <Label htmlFor={htmlFor} className="block text-sm font-medium text-foreground">
            {label}
          </Label>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
        {control && (
          <div
            className={cn(
              "flex min-w-0 flex-wrap items-center gap-2",
              stacked ? "w-full" : "@md:max-w-3/5 @md:shrink-0 @md:justify-end",
            )}
          >
            {control}
          </div>
        )}
      </div>
      {children}
    </div>
  );
}

/** Keep secondary controls accessible without showing every field on first visit. */
export function SettingsDetails({
  title,
  children,
  defaultOpen = false,
}: {
  title: React.ReactNode;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <Collapsible className="panel" defaultOpen={defaultOpen}>
      <CollapsibleTrigger asChild>
        <Button variant="ghost" className="group h-auto w-full justify-between px-card py-3 text-start whitespace-normal">
          {title}
          <ChevronDown className="transition-transform group-aria-expanded:rotate-180" />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="divide-y divide-border border-t px-card">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}
