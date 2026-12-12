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
  "aria-label": ariaLabel,
  ...rest
}: ButtonProps & {
  /**
   * What the button does, in a few words. Shown in the tooltip and read by screen readers.
   * When the tooltip needs markup, pass a node here and the plain text as `aria-label`.
   */
  label: React.ReactNode;
  /** Keyboard shortcut to show in the tooltip, e.g. "Ctrl+B". */
  shortcut?: string;
  side?: React.ComponentProps<typeof TooltipContent>["side"];
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant={variant}
          size={size}
          aria-label={ariaLabel ?? (typeof label === "string" ? label : undefined)}
          {...rest}
        >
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
