import {
  Archive,
  ArrowUpCircle,
  AudioLines,
  Paintbrush,
  ScrollText,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  ArrowLeft,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { Trans, useTranslation } from "react-i18next";

import { AdvancedTab } from "@/components/settings/AdvancedTab";
import { AgyTab } from "@/components/settings/AgyTab";
import { AppearanceTab } from "@/components/settings/AppearanceTab";
import { BackupTab } from "@/components/settings/BackupTab";
import { ModelTab } from "@/components/settings/ModelTab";
import { PromptsTab } from "@/components/settings/PromptsTab";
import { SttTab } from "@/components/settings/SttTab";
import { UpdatesTab } from "@/components/settings/UpdatesTab";
import { Button } from "@/components/ui/button";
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
  { id: "model", icon: <Sparkles className="" /> },
  { id: "stt", icon: <AudioLines className="" /> },
  { id: "agy", icon: <Terminal className="" />, trans: true },
  { id: "appearance", icon: <Paintbrush className="" /> },
  { id: "prompts", icon: <ScrollText className="" /> },
  { id: "backup", icon: <Archive className="" /> },
  { id: "updates", icon: <ArrowUpCircle className="" /> },
  { id: "advanced", icon: <SlidersHorizontal className="" /> },
];

/** Settings, shown in place of the chat. Esc or the Back button returns to the chat. */
export function SettingsPage() {
  const { t, i18n } = useTranslation();
  const isRtl = isRtlLang(i18n.language);
  const open = useApp((s) => s.settingsOpen);
  const activeTab = useApp((s) => s.settingsTab);
  const closeSettings = useApp((s) => s.closeSettings);
  const setSettingsTab = useApp((s) => s.setSettingsTab);
  const updateAvailable = useAgyStatus((s) => !!s.info?.version && !s.info.error && !!s.update?.available);
  const currentAppVersion = useAppUpdate((s) => s.currentVersion);
  const availableAppVersion = useAppUpdate((s) => s.availableVersion);
  const backRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (currentAppVersion === null) {
      void useAppUpdate.getState().loadCurrentVersion();
    }
  }, [currentAppVersion]);

  // Move focus into the page when it opens, so the keyboard starts here.
  useEffect(() => {
    backRef.current?.focus();
  }, []);

  // Esc closes the page, unless a menu, list or dialog above it takes the key first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) return;
      closeSettings();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [closeSettings]);

  const appVersion = currentAppVersion || __APP_VERSION__;
  const close = closeSettings;

  return (
    <div className="flex min-h-0 flex-1" aria-label={t("settings.title")} role="region">
      <nav
        aria-label={t("settings.navAria")}
        className="flex w-56 shrink-0 flex-col gap-1 overflow-y-auto border-e border-border p-2"
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <Button ref={backRef} variant="ghost" size="sm" onClick={close} className="mb-2 justify-start">
              <ArrowLeft className="rtl:rotate-180" />
              {t("settings.close")}
            </Button>
          </TooltipTrigger>
          <TooltipContent side={isRtl ? "left" : "right"}>
            {t("settings.close")} <Kbd dir="ltr">Esc</Kbd>
          </TooltipContent>
        </Tooltip>
        <h2 className="px-2 pb-1 text-xs font-medium text-muted-foreground">{t("settings.title")}</h2>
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
                  onClick={() => setSettingsTab(tab.id)}
                  className={cn(
                    "flex h-control-sm items-center gap-2 rounded-md px-2 text-sm transition-colors duration-150 ease-out outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4 [&_svg]:shrink-0",
                    active
                      ? "bg-accent font-medium text-foreground [&_svg]:text-primary"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground active:bg-accent/70",
                  )}
                >
                  {tab.icon}
                  <span className="truncate">{label}</span>
                  {((tab.id === "agy" && updateAvailable) ||
                    (tab.id === "updates" && (updateAvailable || !!availableAppVersion))) && (
                    <span aria-hidden="true" className="ms-auto size-2 shrink-0 rounded-full bg-primary" />
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent side={isRtl ? "left" : "right"}>{hint}</TooltipContent>
            </Tooltip>
          );
        })}
        <button
          type="button"
          onClick={() => setSettingsTab("updates")}
          className="mt-auto flex w-full flex-col items-start gap-1 rounded-md border-t border-border px-2 py-2 text-start text-xs text-muted-foreground transition-colors duration-150 ease-out outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <bdi dir="ltr">AgyShell {appVersion}</bdi>
          <span className="font-medium text-primary">
            {availableAppVersion ? (
              <Trans
                i18nKey="settings.updates.footerAvailable"
                values={{ version: availableAppVersion }}
                components={{ ver: <bdi dir="ltr" className="font-mono" /> }}
              />
            ) : (
              t("settings.updates.footerCheck")
            )}
          </span>
        </button>
      </nav>

      {activeTab === "prompts" ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <PromptsTab />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto scroll-gutter-stable">
          <div className="mx-auto w-full max-w-3xl p-page">
            {activeTab === "model" && <ModelTab />}
            {activeTab === "stt" && <SttTab />}
            {activeTab === "agy" && <AgyTab open={open} />}
            {activeTab === "appearance" && <AppearanceTab />}
            {activeTab === "backup" && <BackupTab />}
            {activeTab === "updates" && <UpdatesTab />}
            {activeTab === "advanced" && <AdvancedTab />}
          </div>
        </div>
      )}
    </div>
  );
}
