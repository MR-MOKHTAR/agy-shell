import * as React from "react"
import { Progress as ProgressPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

/**
 * Progress bar. Pass `value` (0–100) for a known amount, or `value={null}`
 * for work whose length is unknown (an animated bar).
 */
function Progress({
  className,
  value,
  tone = "primary",
  ...props
}: React.ComponentProps<typeof ProgressPrimitive.Root> & {
  tone?: "primary" | "success" | "warning" | "destructive" | "muted"
}) {
  const indeterminate = value === null || value === undefined
  const pct = Math.max(0, Math.min(100, value ?? 0))
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      data-tone={tone}
      value={indeterminate ? null : pct}
      className={cn(
        "relative flex h-1.5 w-full items-center overflow-hidden rounded-full bg-muted",
        "data-[tone=primary]:text-primary data-[tone=success]:text-success data-[tone=warning]:text-warning data-[tone=destructive]:text-destructive data-[tone=muted]:text-muted-foreground/50",
        indeterminate && "progress-indeterminate",
        className
      )}
      {...props}
    >
      {!indeterminate && (
        <ProgressPrimitive.Indicator
          data-slot="progress-indicator"
          className="h-full rounded-full bg-current transition-[width] duration-200 ease-out"
          // The width is data, so it cannot be a utility class.
          style={{ width: `${pct}%` }}
        />
      )}
    </ProgressPrimitive.Root>
  )
}

export { Progress }
