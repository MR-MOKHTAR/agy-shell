import type * as React from "react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Label of the button that does the thing, a verb ("Delete chat"). */
  confirmLabel: React.ReactNode;
  cancelLabel?: React.ReactNode;
  /** `destructive` for deleting or throwing work away. */
  tone?: "default" | "destructive";
  /** Optional icon shown beside the title. */
  icon?: React.ReactNode;
  /** Shows a spinner on the confirm button, for work the caller tracks itself. */
  loading?: boolean;
  /**
   * Runs on confirm. The dialog stays open with a spinner while a returned promise is
   * pending, then closes. Throw (or reject) to keep it open.
   */
  onConfirm: () => void | Promise<void>;
  /** A third choice between Cancel and confirm, such as "Save" in "Discard changes?". */
  secondaryAction?: { label: React.ReactNode; onSelect: () => void | Promise<void> };
}

/**
 * The one confirmation dialog. Use it for every "are you sure?" step: deleting, signing out,
 * throwing away edits, starting an update. Cancel has focus first, so Enter never destroys by accident.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  tone = "default",
  icon,
  loading = false,
  onConfirm,
  secondaryAction,
}: ConfirmDialogProps) {
  const { t } = useTranslation();
  const [pending, setPending] = useState<"confirm" | "secondary" | null>(null);
  const busy = loading || pending !== null;

  const run = async (which: "confirm" | "secondary", fn: () => void | Promise<void>) => {
    setPending(which);
    try {
      await fn();
      onOpenChange(false);
    } catch (err) {
      console.error("[Scribely Studio] confirm action failed", err);
    } finally {
      setPending(null);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          {icon && (
            <AlertDialogMedia
              className={
                tone === "destructive"
                  ? "size-control-lg bg-destructive/8 text-destructive"
                  : "size-control-lg bg-primary/10 text-primary"
              }
            >
              {icon}
            </AlertDialogMedia>
          )}
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description && <AlertDialogDescription>{description}</AlertDialogDescription>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{cancelLabel ?? t("common.cancel")}</AlertDialogCancel>
          {secondaryAction && (
            <Button
              variant="outline"
              loading={pending === "secondary"}
              disabled={busy && pending !== "secondary"}
              onClick={() => void run("secondary", secondaryAction.onSelect)}
            >
              {secondaryAction.label}
            </Button>
          )}
          <Button
            variant={tone === "destructive" ? "destructive" : "default"}
            loading={loading || pending === "confirm"}
            disabled={busy && pending !== "confirm" && !loading}
            onClick={() => void run("confirm", onConfirm)}
          >
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
