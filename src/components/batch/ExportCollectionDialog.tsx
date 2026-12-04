import { Check, FileCode2, FileText, FileType2, FolderOutput, Loader2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { pickDirectory } from "@/lib/io";
import { type BatchExportFormat, exportCollection } from "@/lib/library/export";
import { fa } from "@/lib/rtl";
import { cn } from "@/lib/utils";

const FORMAT_OPTIONS = [
  { id: "docx" as BatchExportFormat, icon: FileType2, labelKey: "batch.exportDialog.formats.docx" as const },
  { id: "md" as BatchExportFormat, icon: FileCode2, labelKey: "batch.exportDialog.formats.md" as const },
  { id: "txt" as BatchExportFormat, icon: FileText, labelKey: "batch.exportDialog.formats.txt" as const },
];

export function ExportCollectionDialog({
  collectionId,
  open,
  onOpenChange,
}: {
  collectionId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const [format, setFormat] = useState<BatchExportFormat>("docx");
  const [exporting, setExporting] = useState(false);

  const handleExport = async () => {
    if (!collectionId || exporting) return;
    const folder = await pickDirectory("/mock/exports");
    if (!folder) return;

    setExporting(true);
    try {
      const res = await exportCollection(collectionId, folder, format);
      if (res.failed === 0 && res.written > 0) {
        toast.success(t("batch.exportDialog.successToast", { written: fa(res.written) }));
        onOpenChange(false);
      } else if (res.written > 0) {
        toast.warning(
          t("batch.exportDialog.partialToast", {
            written: fa(res.written),
            failed: fa(res.failed),
          }),
        );
        onOpenChange(false);
      } else {
        toast.error(t("batch.exportDialog.failedToast"), {
          description: res.errors[0]?.error,
        });
      }
    } catch (err) {
      toast.error(t("batch.exportDialog.failedToast"), { description: String(err) });
    } finally {
      setExporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !exporting && onOpenChange(next)}>
      <DialogContent className="surface-dialog sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("batch.exportDialog.title")}</DialogTitle>
          <DialogDescription>{t("batch.exportDialog.description")}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-2 py-1" role="radiogroup" aria-label={t("batch.exportDialog.formatLabel")}>
          {FORMAT_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = format === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={exporting}
                onClick={() => setFormat(opt.id)}
                className={cn(
                  "flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-start transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                  active
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border bg-card text-foreground/85 hover:bg-muted/70",
                )}
              >
                <span
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-lg",
                    active
                      ? "bg-primary-solid text-primary-foreground"
                      : "border border-border/75 bg-background text-muted-foreground",
                  )}
                >
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1 text-sm font-medium">{t(opt.labelKey)}</span>
                {active && <Check className="size-4 shrink-0 text-primary" />}
              </button>
            );
          })}
        </div>

        <DialogFooter>
          <Button variant="outline" disabled={exporting} onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button disabled={exporting || !collectionId} onClick={() => void handleExport()}>
            {exporting ? <Loader2 className="size-4 animate-spin" /> : <FolderOutput className="size-4" />}
            {exporting ? t("batch.exportDialog.exporting") : t("batch.exportDialog.chooseFolderAndExport")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
