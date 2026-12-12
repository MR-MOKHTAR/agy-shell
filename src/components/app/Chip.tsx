import { cva, type VariantProps } from "class-variance-authority"
import type * as React from "react"

import { cn } from "@/lib/utils"

const chipVariants = cva(
  [
    "inline-flex h-control-sm max-w-full shrink-0 items-center gap-2 rounded-md px-2 text-sm font-medium whitespace-nowrap transition-colors duration-150 ease-out outline-none select-none",
    "focus-visible:ring-2 focus-visible:ring-ring active:bg-accent/70",
    "disabled:pointer-events-none disabled:opacity-50 [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  ],
  {
    variants: {
      tone: {
        default:
          "text-muted-foreground hover:bg-accent hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground",
        primary: "bg-primary/10 text-primary hover:bg-primary/15 aria-expanded:bg-primary/15",
      },
      shape: {
        default: "",
        icon: "size-control-sm justify-center px-0",
      },
    },
    defaultVariants: { tone: "default", shape: "default" },
  },
)

/**
 * A quiet button for toolbars, like the pickers under the message box (task, language, model).
 * It reads as text until hovered. For an icon-only chip, give it an aria-label and a tooltip.
 */
export function Chip({
  className,
  tone,
  shape,
  type = "button",
  ...props
}: React.ComponentProps<"button"> & VariantProps<typeof chipVariants>) {
  return <button type={type} data-slot="chip" className={cn(chipVariants({ tone, shape }), className)} {...props} />
}
