import { CircleAlert, Copy, MessageSquare, RotateCcw } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { copyText } from "@/lib/io";
import { cn } from "@/lib/utils";

export interface CaughtError {
  error: Error;
  componentStack?: string;
}

/** Plain-text report of a caught error, for "Copy details". */
export function errorDetails({ error, componentStack }: CaughtError): string {
  const lines = [`${error.name}: ${error.message}`];
  if (error.stack) lines.push("", error.stack);
  if (componentStack) lines.push("", "Component stack:", componentStack.trim());
  if (typeof navigator !== "undefined") lines.push("", navigator.userAgent);
  return lines.join("\n");
}

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

type FallbackRender = (props: CaughtError & { reset: () => void }) => React.ReactNode;

interface ErrorBoundaryProps {
  /** What to show in place of the broken children. */
  fallback: FallbackRender;
  /** When any of these change, a caught error is cleared and the children render again. */
  resetKeys?: readonly unknown[];
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  caught: CaughtError | null;
}

/**
 * Catches a render error below it so the rest of the window keeps working.
 * Wrap the whole app (page fallback), each page or dialog (section fallback) and each chat
 * message (inline card), so one broken part never leaves a blank window.
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { caught: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { caught: { error: toError(error) } };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error("[Scribely Studio] render error", error, info.componentStack);
    this.setState({ caught: { error: toError(error), componentStack: info.componentStack ?? undefined } });
  }

  componentDidUpdate(prev: ErrorBoundaryProps) {
    if (!this.state.caught) return;
    const a = prev.resetKeys ?? [];
    const b = this.props.resetKeys ?? [];
    if (a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]))) this.reset();
  }

  reset = () => this.setState({ caught: null });

  render() {
    const { caught } = this.state;
    if (caught) return this.props.fallback({ ...caught, reset: this.reset });
    return this.props.children;
  }
}

function useCopyDetails(caught: CaughtError) {
  const { t } = useTranslation();
  return () =>
    copyText(errorDetails(caught))
      .then(() => toast.success(t("errorBoundary.copied")))
      .catch((err) => toast.error(t("common.toasts.copyFailed"), { description: String(err) }));
}

/** Whole-window fallback: what happened, Reload, Copy details. */
export function ErrorFallback({ className, ...caught }: CaughtError & { className?: string }) {
  const { t } = useTranslation();
  const copy = useCopyDetails(caught);
  return (
    <div role="alert" className={cn("flex min-h-dvh w-full items-center justify-center bg-background p-page", className)}>
      <Empty className="max-w-md">
        <EmptyHeader>
          <EmptyMedia variant="icon" className="border-destructive/30 bg-destructive/8 text-destructive">
            <CircleAlert />
          </EmptyMedia>
          <EmptyTitle>{t("errorBoundary.title")}</EmptyTitle>
          <EmptyDescription>{t("errorBoundary.description")}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="flex-row justify-center">
          <Button onClick={() => location.reload()}>
            <RotateCcw />
            {t("errorBoundary.reload")}
          </Button>
          <Button variant="outline" onClick={copy}>
            <Copy />
            {t("errorBoundary.copyDetails")}
          </Button>
        </EmptyContent>
      </Empty>
    </div>
  );
}

/** Fallback for one page (Settings): stay in the app and go back to the chat. */
export function SectionErrorFallback({
  onBack,
  className,
  ...caught
}: CaughtError & { onBack: () => void; className?: string }) {
  const { t } = useTranslation();
  const copy = useCopyDetails(caught);
  return (
    <div role="alert" className={cn("flex min-h-0 flex-1 items-center justify-center p-page", className)}>
      <Empty className="max-w-md">
        <EmptyHeader>
          <EmptyMedia variant="icon" className="border-destructive/30 bg-destructive/8 text-destructive">
            <CircleAlert />
          </EmptyMedia>
          <EmptyTitle>{t("errorBoundary.sectionTitle")}</EmptyTitle>
          <EmptyDescription>{t("errorBoundary.sectionDescription")}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="flex-row justify-center">
          <Button onClick={onBack}>
            <MessageSquare />
            {t("errorBoundary.backToChat")}
          </Button>
          <Button variant="outline" onClick={copy}>
            <Copy />
            {t("errorBoundary.copyDetails")}
          </Button>
        </EmptyContent>
      </Empty>
    </div>
  );
}

/** Fallback for a dialog: the same message, inside a dialog, so it shows where the dialog was. */
export function DialogErrorFallback({ onBack, ...caught }: CaughtError & { onBack: () => void }) {
  const { t } = useTranslation();
  const copy = useCopyDetails(caught);
  return (
    <Dialog open onOpenChange={(open) => !open && onBack()}>
      <DialogContent role="alertdialog">
        <DialogHeader>
          <DialogTitle>{t("errorBoundary.sectionTitle")}</DialogTitle>
          <DialogDescription>{t("errorBoundary.sectionDescription")}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={copy}>
            <Copy />
            {t("errorBoundary.copyDetails")}
          </Button>
          <Button onClick={onBack}>
            <MessageSquare />
            {t("errorBoundary.backToChat")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Small card in place of one chat message that failed to render. */
export function MessageErrorCard({ className, ...caught }: CaughtError & { className?: string }) {
  const { t } = useTranslation();
  const copy = useCopyDetails(caught);
  return (
    <div
      role="alert"
      className={cn(
        "flex items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/8 p-3 text-sm text-foreground",
        className,
      )}
    >
      <CircleAlert className="size-4 shrink-0 text-destructive" aria-hidden />
      <span className="min-w-0 flex-1">{t("errorBoundary.messageFailed")}</span>
      <Button variant="ghost" size="sm" onClick={copy}>
        <Copy />
        {t("errorBoundary.copyDetails")}
      </Button>
    </div>
  );
}
