import { CircleCheck, CircleDashed, CircleX, Info, LoaderCircle, TriangleAlert } from "lucide-react";
import type * as React from "react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type Status = "success" | "warning" | "info" | "error" | "neutral" | "running";

const STATUS: Record<Status, { variant: React.ComponentProps<typeof Badge>["variant"]; icon: React.ElementType }> = {
  success: { variant: "success", icon: CircleCheck },
  warning: { variant: "warning", icon: TriangleAlert },
  info: { variant: "info", icon: Info },
  error: { variant: "destructive", icon: CircleX },
  neutral: { variant: "secondary", icon: CircleDashed },
  running: { variant: "info", icon: LoaderCircle },
};

/** A small pill that says how something stands, always with an icon and words (never color alone). */
export function StatusBadge({
  status,
  children,
  className,
}: {
  status: Status;
  children: React.ReactNode;
  className?: string;
}) {
  const { variant, icon: Icon } = STATUS[status];
  return (
    <Badge variant={variant} data-status={status} className={className}>
      <Icon data-icon="inline-start" className={cn(status === "running" && "animate-spin motion-reduce:animate-none")} />
      {children}
    </Badge>
  );
}
