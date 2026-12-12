import * as React from "react"

import { cn } from "@/lib/utils"
import { Label } from "@/components/ui/label"

/** A form field: label, control, optional description and error. */
function Field({
  className,
  orientation = "vertical",
  ...props
}: React.ComponentProps<"div"> & { orientation?: "vertical" | "horizontal" }) {
  return (
    <div
      data-slot="field"
      data-orientation={orientation}
      role="group"
      className={cn(
        "group/field flex w-full gap-2 data-[orientation=vertical]:flex-col data-[orientation=horizontal]:items-center data-[orientation=horizontal]:justify-between",
        "data-[invalid=true]:text-destructive",
        className
      )}
      {...props}
    />
  )
}

function FieldGroup({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="field-group" className={cn("flex w-full flex-col gap-6", className)} {...props} />
}

function FieldLabel({ className, ...props }: React.ComponentProps<typeof Label>) {
  return <Label data-slot="field-label" className={cn("text-foreground", className)} {...props} />
}

function FieldDescription({ className, ...props }: React.ComponentProps<"p">) {
  return <p data-slot="field-description" className={cn("text-xs text-muted-foreground", className)} {...props} />
}

function FieldError({ className, children, ...props }: React.ComponentProps<"p">) {
  if (!children) return null
  return (
    <p data-slot="field-error" role="alert" className={cn("text-xs font-medium text-destructive", className)} {...props}>
      {children}
    </p>
  )
}

export { Field, FieldGroup, FieldLabel, FieldDescription, FieldError }
