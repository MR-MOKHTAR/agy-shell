import type * as React from "react";

import { Button, type ButtonProps } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * An icon-only button. It always has a tooltip and an aria-label, both from `label`.
 * Use this instead of a bare <Button size="icon">.
 */
export function IconButton({
  label,
  shortcut,
  side = "bottom",
  variant = "ghost",
  size = "icon",
  children,
  ...props
}: Omit<ButtonProps, "aria-label"> & {
  /** What the button does, in a few words. Shown in the tooltip and read by screen readers. */
  label: string;
  /** Keyboard shortcut to show in the tooltip, e.g. "Ctrl+B". */
  shortcut?: string;
  side?: React.ComponentProps<typeof TooltipContent>["side"];
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant={variant} size={size} aria-label={label} {...props}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side={side}>
        {label}
        {shortcut && <Kbd>{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  );
}
