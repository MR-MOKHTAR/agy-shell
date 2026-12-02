import { Download, LogIn } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { cn } from "@/lib/utils";

interface AgySetupCardProps {
  mode: "install" | "login";
  variant?: "chat" | "settings";
  className?: string;
}

export function AgySetupCard({ mode, variant = "chat", className }: AgySetupCardProps) {
  const { t } = useTranslation();
  const openSetupDialog = useAgyStatus((s) => s.openSetupDialog);

  const isInstall = mode === "install";

  return (
    <div
      className={cn(
        variant === "chat"
          ? "glass-strong rounded-2xl p-4 sm:p-5"
          : "settings-card rounded-2xl p-4",
        isInstall ? "border-destructive/30" : "border-amber-500/35",
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-3.5">
        <div
          className={cn(
            "grid size-10 shrink-0 place-items-center rounded-xl",
            isInstall
              ? "bg-destructive/12 text-destructive"
              : "bg-amber-500/14 text-amber-600 dark:text-amber-400",
          )}
        >
          {isInstall ? <Download className="size-5" /> : <LogIn className="size-5" />}
        </div>

        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="text-sm font-semibold text-foreground">
            {isInstall ? (
              <Trans i18nKey="setup.cards.notInstalledTitle" components={{ agy: <bdi dir="ltr" /> }} />
            ) : (
              <Trans i18nKey="setup.cards.notSignedInTitle" components={{ google: <bdi dir="ltr" /> }} />
            )}
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            {isInstall ? (
              <Trans i18nKey="setup.cards.notInstalledHint" components={{ agy: <bdi dir="ltr" /> }} />
            ) : (
              <Trans
                i18nKey="setup.cards.notSignedInHint"
                components={{ agy: <bdi dir="ltr" />, google: <bdi dir="ltr" /> }}
              />
            )}
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          onClick={() => openSetupDialog(mode)}
          className="shrink-0"
        >
          {isInstall ? <Download data-icon="inline-start" /> : <LogIn data-icon="inline-start" />}
          {isInstall ? (
            <Trans i18nKey="setup.actions.installAgy" components={{ agy: <bdi dir="ltr" /> }} />
          ) : (
            t("setup.actions.connectAccount")
          )}
        </Button>
      </div>
    </div>
  );
}
