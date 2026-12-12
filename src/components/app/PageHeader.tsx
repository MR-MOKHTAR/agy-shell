import type * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Top of a page: title (18px semibold), optional one-line description and actions
 * at the inline end. Use exactly one PageHeader per page.
 */
export function PageHeader({
  title,
  description,
  icon,
  actions,
  bordered = false,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  bordered?: boolean;
  className?: string;
}) {
  return (
    <header
      data-slot="page-header"
      className={cn(
        "flex shrink-0 items-start justify-between gap-4",
        bordered && "border-b pb-4",
        className,
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        {icon && (
          <div className="flex size-control shrink-0 items-center justify-center rounded-lg border bg-card text-muted-foreground [&_svg]:size-4">
            {icon}
          </div>
        )}
        <div className="min-w-0">
          {/* tabIndex -1: a page can move focus to its heading when it opens. */}
          <h1 tabIndex={-1} className="truncate text-lg font-semibold text-foreground outline-none">
            {title}
          </h1>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}

/** A page body with the standard padding and gaps; scrolls on its own. */
export function PageBody({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <div data-slot="page-body" className={cn("min-h-0 flex-1 overflow-y-auto", className)}>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-section p-page">{children}</div>
    </div>
  );
}
