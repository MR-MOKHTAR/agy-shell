import { ArrowUpCircle, HardDriveDownload } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { VersionChange } from "@/components/update/UpdateParts";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { formatSize } from "@/lib/rtl";

export function AgyUpdateConfirmDialog() {
  const { t } = useTranslation();
  const open = useAgyStatus((s) => s.updateConfirmOpen);
  const update = useAgyStatus((s) => s.update);
  const info = useAgyStatus((s) => s.info);
  const cancelUpdateRequest = useAgyStatus((s) => s.cancelUpdateRequest);
  const confirmUpdateRequest = useAgyStatus((s) => s.confirmUpdateRequest);

  const current = update?.current || info?.version || null;
  const latest = update?.latest || null;
  const sizeText = typeof update?.size === "number" && update.size > 0 ? formatSize(update.size) : null;

  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && cancelUpdateRequest()}>
      <AlertDialogContent className="rounded-2xl p-5">
        <AlertDialogHeader>
          <AlertDialogMedia className="size-11 rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/20 ring-inset">
            <ArrowUpCircle className="size-5" />
          </AlertDialogMedia>
          <AlertDialogTitle>
            <Trans i18nKey="setup.update.confirmTitle" components={{ agy: <bdi dir="ltr" /> }} />
          </AlertDialogTitle>
          <AlertDialogDescription className="flex flex-col gap-3 leading-6">
            {(latest || sizeText) && (
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                {latest && <VersionChange from={current} to={latest} />}
                {sizeText && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-foreground/7 px-1.5 py-1 text-[0.72rem] leading-none text-muted-foreground tabular-nums">
                    <HardDriveDownload className="size-3.5" />
                    <bdi dir="ltr">{sizeText}</bdi>
                  </span>
                )}
              </span>
            )}
            <span>
              <Trans i18nKey="setup.update.confirmBody" components={{ agy: <bdi dir="ltr" /> }} />
            </span>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
          <AlertDialogAction onClick={confirmUpdateRequest}>{t("setup.update.confirmAction")}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
