import type * as React from "react";

import { IconButton } from "@/components/app/IconButton";
import type { ButtonProps } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * An icon-only action under a chat message (copy, save, compare, retry …).
 * Quiet until hovered, with a tooltip and an aria-label from `label`.
 * `active` marks a toggle that is on, such as the compare view.
 */
export function MessageAction({
  active,
  className,
  ...props
}: Omit<React.ComponentProps<typeof IconButton>, "variant" | "size"> & { active?: boolean }) {
  return (
    <IconButton
      variant="ghost"
      size="icon-sm"
      side="top"
      aria-pressed={active}
      className={cn(
        "text-muted-foreground hover:text-foreground",
        active && "bg-primary/10 text-primary hover:text-primary",
        className,
      )}
      {...props}
    />
  );
}

/**
 * Two actions that share one quiet control: the main action and a menu beside it,
 * like "Save as Word" with a chevron that opens the other formats.
 * Put two `SplitActionPart`s inside, with a `SplitActionDivider` between them.
 */
export function SplitAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="split-action"
      className={cn(
        "inline-flex h-control-sm items-center overflow-hidden rounded-lg text-sm text-muted-foreground",
        "has-[button:disabled]:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

/** One half of a `SplitAction`. Takes `asChild`-free button props; works as a menu or tooltip trigger. */
export function SplitActionPart({
  className,
  type = "button",
  ...props
}: Omit<ButtonProps, "variant" | "size" | "asChild" | "loading">) {
  return (
    <button
      type={type}
      data-slot="split-action-part"
      className={cn(
        "inline-flex h-full items-center gap-2 px-2 transition-colors duration-150 ease-out outline-none",
        "hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground",
        "data-[state=open]:bg-accent data-[state=open]:text-foreground disabled:pointer-events-none",
        "[&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    />
  );
}

export function SplitActionDivider() {
  return <span className="h-4 w-px bg-border" aria-hidden />;
}
