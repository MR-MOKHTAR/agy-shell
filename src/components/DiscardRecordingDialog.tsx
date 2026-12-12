import { Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { ConfirmDialog } from "@/components/app/ConfirmDialog";
import { formatSeconds } from "@/lib/rtl";

export interface DiscardRecordingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** How long the recording is, in seconds, when the dialog opened. */
  seconds: number;
  onConfirm: () => void | Promise<void>;
}

/**
 * Asks before a running recording and its text are thrown away. There is no undo, so the
 * recorded length is in the question and Cancel has focus first.
 */
export function DiscardRecordingDialog({ open, onOpenChange, seconds, onConfirm }: DiscardRecordingDialogProps) {
  const { t } = useTranslation();
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      tone="destructive"
      icon={<Trash2 />}
      title={t("stt.record.discardConfirm.title", { length: formatSeconds(seconds) })}
      description={t("stt.record.discardConfirm.description")}
      confirmLabel={t("stt.record.discardConfirm.confirm")}
      onConfirm={onConfirm}
    />
  );
}
