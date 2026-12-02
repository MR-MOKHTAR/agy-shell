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

export function LogoutConfirmDialog() {
  const { t } = useTranslation();
  const open = useAgyStatus((s) => s.logoutConfirmOpen);
  const cancelLogoutRequest = useAgyStatus((s) => s.cancelLogoutRequest);
  const confirmLogoutRequest = useAgyStatus((s) => s.confirmLogoutRequest);

  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && cancelLogoutRequest()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("setup.logout.confirmTitle")}</AlertDialogTitle>
          <AlertDialogDescription>
            <Trans i18nKey="setup.logout.confirmDescription" components={{ agy: <bdi dir="ltr" /> }} />
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={confirmLogoutRequest}>
            {t("setup.actions.signOut")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
