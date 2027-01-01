import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";

import { ErrorBoundary, SectionErrorFallback } from "@/components/app/ErrorBoundary";
import { LoadingState } from "@/components/app/states";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { focusInput, useApp } from "@/lib/store";

const SettingsPage = lazy(() =>
  import("@/components/settings/SettingsPage").then((m) => ({ default: m.SettingsPage })),
);

/**
 * Settings, in a large dialog over the chat, which stays as it was behind it.
 * Esc, the close button, Ctrl+, or a click outside closes it, after asking about unsaved changes.
 */
export function SettingsDialog() {
  const { t } = useTranslation();
  const open = useApp((s) => s.settingsOpen);
  const closeSettings = useApp((s) => s.closeSettings);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && closeSettings()}>
      <DialogContent
        size="window"
        aria-describedby={undefined}
        onOpenAutoFocus={(e) => {
          // Focus the dialog itself: focusing its first button would open that button's tooltip.
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus({ preventScroll: true });
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          focusInput();
        }}
      >
        <DialogHeader className="h-14 shrink-0 justify-center border-b border-border px-6">
          <DialogTitle>{t("settings.title")}</DialogTitle>
        </DialogHeader>
        <ErrorBoundary
          fallback={(caught) => (
            <SectionErrorFallback
              {...caught}
              onBack={() => {
                caught.reset();
                closeSettings();
              }}
            />
          )}
        >
          <Suspense fallback={<LoadingState variant="cards" className="w-full p-page" />}>
            <SettingsPage />
          </Suspense>
        </ErrorBoundary>
      </DialogContent>
    </Dialog>
  );
}
