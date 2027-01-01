import type * as React from "react";

import { IconButton } from "@/components/app/IconButton";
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
