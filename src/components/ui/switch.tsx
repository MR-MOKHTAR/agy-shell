"use client"

import * as React from "react"
import { Switch as SwitchPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"
import { focusRing } from "@/components/ui/styles"

function Switch({
  className,
  size = "default",
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root> & { size?: "sm" | "default" }) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        "peer group/switch relative inline-flex shrink-0 items-center rounded-full border border-transparent transition-colors duration-150 ease-out",
        "after:absolute after:-inset-x-2 after:-inset-y-2",
        "data-[size=default]:h-5 data-[size=default]:w-9 data-[size=sm]:h-4 data-[size=sm]:w-7",
        "data-checked:bg-primary data-unchecked:bg-input hover:data-unchecked:bg-ring/40",
        "aria-invalid:ring-2 aria-invalid:ring-destructive/40",
        "data-disabled:cursor-not-allowed data-disabled:opacity-50",
        focusRing,
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          "pointer-events-none ms-0.5 block rounded-full bg-background transition-transform duration-150 ease-out",
          "group-data-[size=default]/switch:size-4 group-data-[size=sm]/switch:size-3",
          "data-unchecked:translate-x-0",
          "ltr:group-data-[size=default]/switch:data-checked:translate-x-4 rtl:group-data-[size=default]/switch:data-checked:-translate-x-4",
          "ltr:group-data-[size=sm]/switch:data-checked:translate-x-3 rtl:group-data-[size=sm]/switch:data-checked:-translate-x-3"
        )}
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
