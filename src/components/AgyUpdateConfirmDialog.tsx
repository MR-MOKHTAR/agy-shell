import { Trans, useTranslation } from "react-i18next";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            <Trans i18nKey="setup.update.confirmTitle" components={{ agy: <bdi dir="ltr" /> }} />
          </AlertDialogTitle>
          <AlertDialogDescription>
            {latest && current && sizeText ? (
              <Trans
                i18nKey="setup.update.confirmDescriptionWithSize"
                values={{ latest, current, size: sizeText }}
                components={{
                  agy: <bdi dir="ltr" />,
                  lat: <bdi dir="ltr" className="font-mono font-medium text-foreground" />,
                  cur: <bdi dir="ltr" className="font-mono font-medium text-foreground" />,
                }}
              />
            ) : latest && current ? (
              <Trans
                i18nKey="setup.update.confirmDescription"
                values={{ latest, current }}
                components={{
                  agy: <bdi dir="ltr" />,
                  lat: <bdi dir="ltr" className="font-mono font-medium text-foreground" />,
                  cur: <bdi dir="ltr" className="font-mono font-medium text-foreground" />,
                }}
              />
            ) : (
              <Trans i18nKey="setup.update.confirmDescriptionFallback" components={{ agy: <bdi dir="ltr" /> }} />
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
          <AlertDialogAction onClick={confirmUpdateRequest}>
            {t("setup.update.confirmAction")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
