import type * as React from "react"
import { cn } from "@/lib/utils"

/** Small rounded button used in the composer's toolbar (task, fields, model…), like the pickers in chat apps. */
export function Chip({ className, ...props }: React.ComponentProps<"button">) {
  return (
    <button
      type="button"
      data-slot="chip"
      className={cn(
        "inline-flex h-8 max-w-full shrink-0 items-center gap-1.5 rounded-full px-3 text-[0.8125rem] font-medium whitespace-nowrap text-foreground/80 transition-colors outline-none select-none",
        "hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/40 aria-expanded:bg-muted aria-expanded:text-foreground",
        "disabled:pointer-events-none disabled:opacity-50 [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    />
  )
}
