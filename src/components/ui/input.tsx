import * as React from "react"

import { cn } from "@/lib/utils"
import { fieldBase } from "@/components/ui/styles"

function Input({
  className,
  type,
  size = "default",
  ...props
}: Omit<React.ComponentProps<"input">, "size"> & { size?: "sm" | "default" | "lg" }) {
  return (
    <input
      type={type}
      data-slot="input"
      data-size={size}
      className={cn(
        fieldBase,
        "h-control px-3 py-1 data-[size=lg]:h-control-lg data-[size=sm]:h-control-sm data-[size=sm]:px-2.5",
        "file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground",
        className
      )}
      {...props}
    />
  )
}

export { Input }
