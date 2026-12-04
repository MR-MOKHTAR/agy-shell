import { Archive, Layers, Paintbrush, ScrollText, SlidersHorizontal, Sparkles, Terminal, X } from "lucide-react";
import { useEffect } from "react";
import { Trans, useTranslation } from "react-i18next";

import { AdvancedTab } from "@/components/settings/AdvancedTab";
import { AgyTab } from "@/components/settings/AgyTab";
import { AppearanceTab } from "@/components/settings/AppearanceTab";
import { BackupTab } from "@/components/settings/BackupTab";
import { BatchTab } from "@/components/settings/BatchTab";
import { ModelTab } from "@/components/settings/ModelTab";
import { PromptsTab } from "@/components/settings/PromptsTab";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { useAppUpdate } from "@/hooks/use-app-update";
import { isRtlLang } from "@/i18n";
import { useApp, type SettingsTab } from "@/lib/store";
import { cn } from "@/lib/utils";

interface TabDef {
  id: SettingsTab;
  icon: React.ReactNode;
  trans?: boolean;
}

const TABS: TabDef[] = [
  { id: "model", icon: <Sparkles className="size-4 shrink-0" /> },
  { id: "agy", icon: <Terminal className="size-4 shrink-0" />, trans: true },
  { id: "appearance", icon: <Paintbrush className="size-4 shrink-0" /> },
  { id: "prompts", icon: <ScrollText className="size-4 shrink-0" /> },
  { id: "batch", icon: <Layers className="size-4 shrink-0" /> },
  { id: "backup", icon: <Archive className="size-4 shrink-0" /> },
  { id: "advanced", icon: <SlidersHorizontal className="size-4 shrink-0" /> },
];

export function SettingsDialog() {
  const { t, i18n } = useTranslation();
  const isRtl = isRtlLang(i18n.language);
  const open = useApp((s) => s.settingsOpen);
  const activeTab = useApp((s) => s.settingsTab);
  const set = useApp((s) => s.set);
  const updateAvailable = useAgyStatus((s) => !!s.info?.version && !s.info.error && !!s.update?.available);
  const currentAppVersion = useAppUpdate((s) => s.currentVersion);
  const availableAppVersion = useAppUpdate((s) => s.availableVersion);
  const openAppUpdateDialog = useAppUpdate((s) => s.openDialog);

  useEffect(() => {
    if (currentAppVersion === null) {
      void useAppUpdate.getState().loadCurrentVersion();
    }
  }, [currentAppVersion]);

  const appVersion = currentAppVersion || __APP_VERSION__;

  return (
    <Dialog open={open} onOpenChange={(o) => set({ settingsOpen: o })}>
      <DialogContent
        className="surface-dialog flex h-[min(800px,88vh)] w-[min(1180px,92vw)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none"
        showCloseButton={false}
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <DialogHeader className="shrink-0 flex-row items-center justify-between space-y-0 border-b border-border bg-sidebar px-5 py-3">
          <DialogTitle className="text-base font-semibold">{t("settings.title")}</DialogTitle>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="icon-sm"
                variant="ghost"
                className="rounded-lg text-muted-foreground hover:bg-foreground/8 hover:text-foreground"
                aria-label={t("settings.close")}
                onClick={() => set({ settingsOpen: false })}
              >
                <X className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {t("settings.close")} <Kbd dir="ltr">Esc</Kbd>
            </TooltipContent>
          </Tooltip>
        </DialogHeader>

        <div className="flex min-h-0 flex-1">
          <nav
            aria-label={t("settings.navAria")}
            className="flex w-56 shrink-0 flex-col gap-1 border-e border-border bg-sidebar p-3"
          >
            {TABS.map((tab) => {
              const active = activeTab === tab.id;
              const label = tab.trans ? (
                <Trans i18nKey={`settings.tabs.${tab.id}.label`} components={{ agy: <bdi dir="ltr" /> }} />
              ) : (
                t(`settings.tabs.${tab.id}.label`)
              );
              const hint = tab.trans ? (
                <Trans i18nKey={`settings.tabs.${tab.id}.hint`} components={{ agy: <bdi dir="ltr" /> }} />
              ) : (
                t(`settings.tabs.${tab.id}.hint`)
              );
              return (
                <Tooltip key={tab.id}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-current={active ? "page" : undefined}
                      onClick={() => set({ settingsTab: tab.id })}
                      className={cn(
                        "flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                        active
                          ? "bg-muted font-semibold text-foreground ring-1 ring-primary/35"
                          : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                      )}
                    >
                      {tab.icon}
                      <span className="truncate">{label}</span>
                      {tab.id === "agy" && updateAvailable && (
                        <span
                          aria-hidden="true"
                          className="ms-auto size-2 shrink-0 rounded-full bg-primary"
                        />
                      )}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side={isRtl ? "left" : "right"}>{hint}</TooltipContent>
                </Tooltip>
              );
            })}
            <DialogDescription
              className="mt-auto flex flex-wrap items-center gap-x-1.5 gap-y-0.5 border-t border-border px-3 pt-2.5 pb-1 text-xs text-muted-foreground"
              dir="ltr"
            >
              <span>AgyShell {appVersion}</span>
              {availableAppVersion && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={openAppUpdateDialog}
                      aria-label={t("appUpdate.toastAvailable", { version: availableAppVersion })}
                      className="cursor-pointer rounded text-primary/85 transition-colors outline-none hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
                    >
                      → {availableAppVersion}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side={isRtl ? "left" : "right"}>
                    <Trans
                      i18nKey="appUpdate.headerTooltip"
                      values={{ version: availableAppVersion }}
                      components={{
                        brand: <bdi dir="ltr" />,
                        ver: <bdi dir="ltr" className="font-mono" />,
                      }}
                    />
                  </TooltipContent>
                </Tooltip>
              )}
            </DialogDescription>
          </nav>

          {activeTab === "prompts" ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <PromptsTab />
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-5">
              {activeTab === "model" && <ModelTab />}
              {activeTab === "agy" && <AgyTab open={open} />}
              {activeTab === "appearance" && <AppearanceTab />}
              {activeTab === "batch" && <BatchTab />}
              {activeTab === "backup" && <BackupTab />}
              {activeTab === "advanced" && <AdvancedTab />}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
