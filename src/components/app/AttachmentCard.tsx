import { X } from "lucide-react";
import type * as React from "react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/**
 * A card for something attached to a message, shown in a row above the text of the message box:
 * an audio file, or long text that was pasted. An icon tile, a title and one line of detail.
 * With `onOpen` the card is a button that opens it; `onRemove` adds a small remove button on its
 * corner, shown on hover and keyboard focus.
 */
export function AttachmentCard({
  icon,
  title,
  meta,
  tooltip,
  titleDir = "auto",
  onOpen,
  openLabel,
  onRemove,
  removeLabel,
  disabled = false,
  className,
}: {
  icon: React.ReactNode;
  title: React.ReactNode;
  meta?: React.ReactNode;
  /** The whole title (and size) when the card cuts it short. */
  tooltip?: React.ReactNode;
  titleDir?: "auto" | "ltr" | "rtl";
  onOpen?: () => void;
  /** Read by screen readers for the open button. */
  openLabel?: string;
  onRemove?: () => void;
  /** Tooltip and aria-label of the remove button. */
  removeLabel?: string;
  disabled?: boolean;
  className?: string;
}) {
  const body = (
    <>
      <span className="grid size-8 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground [&_svg]:size-4">
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col text-start">
        <span className="truncate text-xs font-medium text-foreground" dir={titleDir}>
          {title}
        </span>
        {meta && <span className="truncate text-xs text-muted-foreground">{meta}</span>}
      </span>
    </>
  );

  const surface =
    "flex h-14 w-full min-w-0 items-center gap-2 rounded-lg border border-border bg-background p-2 transition-colors duration-150 ease-out dark:bg-input/25";

  const card = onOpen ? (
    <button
      type="button"
      onClick={onOpen}
      aria-label={openLabel}
      className={cn(
        surface,
        "cursor-pointer outline-none hover:border-primary/30 hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring active:bg-accent/70",
      )}
    >
      {body}
    </button>
  ) : (
    <div className={surface}>{body}</div>
  );

  return (
    <div data-slot="attachment-card" className={cn("group/card relative w-48 min-w-0 shrink-0", className)}>
      {tooltip ? (
        <Tooltip>
          <TooltipTrigger asChild>{card}</TooltipTrigger>
          <TooltipContent side="top" align="start" collisionPadding={8}>
            {tooltip}
          </TooltipContent>
        </Tooltip>
      ) : (
        card
      )}
      {onRemove && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={onRemove}
              disabled={disabled}
              aria-label={removeLabel}
              className={cn(
                "absolute -top-2 -end-2 grid size-5 place-items-center rounded-full border border-border bg-popover text-muted-foreground outline-none transition-opacity duration-150 ease-out",
                "opacity-0 group-hover/card:opacity-100 group-focus-within/card:opacity-100 focus-visible:opacity-100",
                "hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:bg-accent disabled:hidden",
              )}
            >
              <X className="size-3" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">{removeLabel}</TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}
