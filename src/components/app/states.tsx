import { CircleAlert, RotateCcw } from "lucide-react";
import type * as React from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * Nothing to show yet. Say what goes here and offer the one action that fills it.
 */
export function EmptyState({
  icon,
  title,
  description,
  action,
  secondaryAction,
  className,
}: {
  icon?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  secondaryAction?: React.ReactNode;
  className?: string;
}) {
  return (
    <Empty className={className}>
      <EmptyHeader>
        {icon && <EmptyMedia variant="icon">{icon}</EmptyMedia>}
        <EmptyTitle>{title}</EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {(action || secondaryAction) && (
        <EmptyContent className="flex-row justify-center">
          {action}
          {secondaryAction}
        </EmptyContent>
      )}
    </Empty>
  );
}

/**
 * Something failed. `description` should say what to do next; `onRetry` adds a "Try again" button.
 */
export function ErrorState({
  title,
  description,
  onRetry,
  retrying = false,
  action,
  className,
}: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  onRetry?: () => void;
  retrying?: boolean;
  action?: React.ReactNode;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <Empty role="alert" className={className}>
      <EmptyHeader>
        <EmptyMedia variant="icon" className="border-destructive/30 bg-destructive/8 text-destructive">
          <CircleAlert />
        </EmptyMedia>
        <EmptyTitle>{title ?? t("states.errorTitle")}</EmptyTitle>
        {description && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {(onRetry || action) && (
        <EmptyContent className="flex-row justify-center">
          {onRetry && (
            <Button variant="outline" onClick={onRetry} loading={retrying}>
              <RotateCcw />
              {t("common.retry")}
            </Button>
          )}
          {action}
        </EmptyContent>
      )}
    </Empty>
  );
}

/** Placeholder while data loads. Pick the shape closest to what will appear. */
export function LoadingState({
  variant = "list",
  rows = 3,
  className,
}: {
  variant?: "list" | "cards" | "text";
  rows?: number;
  className?: string;
}) {
  const { t } = useTranslation();
  const items = Array.from({ length: rows }, (_, i) => i);
  return (
    <div role="status" aria-label={t("common.loading")} className={cn("flex w-full flex-col gap-3", className)}>
      {variant === "list" &&
        items.map((i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="size-8 shrink-0 rounded-lg" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-3 w-2/5" />
              <Skeleton className="h-3 w-4/5" />
            </div>
          </div>
        ))}
      {variant === "cards" &&
        items.map((i) => (
          <div key={i} className="flex flex-col gap-3 rounded-lg border border-border p-card">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        ))}
      {variant === "text" &&
        items.map((i) => <Skeleton key={i} className={cn("h-3", i === rows - 1 ? "w-3/5" : "w-full")} />)}
    </div>
  );
}
