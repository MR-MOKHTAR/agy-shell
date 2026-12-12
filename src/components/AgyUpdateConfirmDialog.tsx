import { ArrowUpCircle, HardDriveDownload } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";

import { ConfirmDialog } from "@/components/app/ConfirmDialog";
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
    <ConfirmDialog
      open={open}
      onOpenChange={(o) => !o && cancelUpdateRequest()}
      icon={<ArrowUpCircle />}
      title={<Trans i18nKey="setup.update.confirmTitle" components={{ agy: <bdi dir="ltr" /> }} />}
      description={
        <span className="flex flex-col gap-3">
          {(latest || sizeText) && (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
              {latest && <VersionChange from={current} to={latest} />}
              {sizeText && (
                <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs leading-none text-muted-foreground tabular-nums">
                  <HardDriveDownload className="size-4" />
                  <bdi dir="ltr">{sizeText}</bdi>
                </span>
              )}
            </span>
          )}
          <span>
            <Trans i18nKey="setup.update.confirmBody" components={{ agy: <bdi dir="ltr" /> }} />
          </span>
        </span>
      }
      confirmLabel={t("setup.update.confirmAction")}
      onConfirm={confirmUpdateRequest}
    />
  );
}
