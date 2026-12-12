import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const alertVariants = cva(
  [
    "group/alert relative grid w-full gap-1 rounded-lg border px-4 py-3 text-start text-sm",
    "has-[>svg]:grid-cols-[auto_1fr] has-[>svg]:gap-x-3 *:[svg]:row-span-2 *:[svg]:mt-0.5 *:[svg:not([class*='size-'])]:size-4",
    "has-data-[slot=alert-action]:pe-24",
  ],
  {
    variants: {
      variant: {
        default: "border-border bg-card text-card-foreground *:[svg]:text-muted-foreground",
        info: "border-info/30 bg-info/6 *:[svg]:text-info",
        success: "border-success/30 bg-success/6 *:[svg]:text-success",
        warning: "border-warning/35 bg-warning/8 *:[svg]:text-warning",
        destructive: "border-destructive/30 bg-destructive/6 *:[svg]:text-destructive",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Alert({ className, variant, ...props }: React.ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  return (
    <div
      data-slot="alert"
      data-variant={variant}
      role={variant === "destructive" || variant === "warning" ? "alert" : "status"}
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  )
}

function AlertTitle({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="alert-title" className={cn("font-medium text-foreground group-has-[>svg]/alert:col-start-2", className)} {...props} />
}

function AlertDescription({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-description"
      className={cn(
        "text-sm text-muted-foreground group-has-[>svg]/alert:col-start-2 [&_a]:underline [&_a]:underline-offset-4 [&_a]:hover:text-foreground [&_p:not(:last-child)]:mb-2",
        className
      )}
      {...props}
    />
  )
}

function AlertAction({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="alert-action" className={cn("absolute top-1/2 end-3 -translate-y-1/2", className)} {...props} />
}

export { Alert, AlertTitle, AlertDescription, AlertAction }
