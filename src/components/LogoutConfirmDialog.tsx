import { LogOut } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";

import { ConfirmDialog } from "@/components/app/ConfirmDialog";
import { useAgyStatus } from "@/hooks/use-agy-status";

export function LogoutConfirmDialog() {
  const { t } = useTranslation();
  const open = useAgyStatus((s) => s.logoutConfirmOpen);
  const cancelLogoutRequest = useAgyStatus((s) => s.cancelLogoutRequest);
  const confirmLogoutRequest = useAgyStatus((s) => s.confirmLogoutRequest);

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(o) => !o && cancelLogoutRequest()}
      icon={<LogOut />}
      tone="destructive"
      title={t("setup.logout.confirmTitle")}
      description={<Trans i18nKey="setup.logout.confirmDescription" components={{ agy: <bdi dir="ltr" /> }} />}
      confirmLabel={t("setup.actions.signOut")}
      onConfirm={confirmLogoutRequest}
    />
  );
}
