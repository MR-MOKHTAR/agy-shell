import {
  Archive,
  ArrowUpCircle,
  AudioLines,
  FileText,
  MessageSquare,
  Mic,
  Monitor,
  ScrollText,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Terminal,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { Trans, useTranslation } from "react-i18next";

import { NavItem } from "@/components/app/NavItem";
import { AdvancedTab } from "@/components/settings/AdvancedTab";
import { AgyTab } from "@/components/settings/AgyTab";
import { AppearanceTab, ExportTab } from "@/components/settings/AppearanceTab";
import { BackupTab } from "@/components/settings/BackupTab";
import { ModelTab } from "@/components/settings/ModelTab";
import { PromptsTab } from "@/components/settings/PromptsTab";
import { RecordingTab, SttTab } from "@/components/settings/SttTab";
import { UpdatesTab } from "@/components/settings/UpdatesTab";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { useAppUpdate } from "@/hooks/use-app-update";
import { isRtlLang } from "@/i18n";
import { useApp, type SettingsTab } from "@/lib/store";

// Keep the original destinations so shortcuts can open a specific panel directly.
const SECTIONS = [
  { id: "model", icon: Sparkles, panels: ["model", "stt", "agy"] },
  { id: "record", icon: Mic, panels: ["record"] },
  { id: "prompts", icon: ScrollText, panels: ["prompts"] },
  { id: "appearance", icon: Settings2, panels: ["appearance", "export", "advanced"] },
  { id: "backup", icon: Archive, panels: ["backup"] },
] as const satisfies ReadonlyArray<{ id: SettingsTab; icon: typeof Sparkles; panels: readonly SettingsTab[] }>;

const GROUP_PANELS = {
  model: { icon: MessageSquare, content: ModelTab },
  stt: { icon: AudioLines, content: SttTab },
  agy: { icon: Terminal, content: AgyTab },
  appearance: { icon: Monitor, content: AppearanceTab },
  export: { icon: FileText, content: ExportTab },
  advanced: { icon: SlidersHorizontal, content: AdvancedTab },
};

/** The sections of Settings beside the open one. `SettingsDialog` shows it over the chat. */
export function SettingsPage() {
  const { t, i18n } = useTranslation();
  const isRtl = isRtlLang(i18n.language);
  const activeTab = useApp((s) => s.settingsTab);
  const setSettingsTab = useApp((s) => s.setSettingsTab);
  const updateAvailable = useAgyStatus((s) => !!s.info?.version && !s.info.error && !!s.update?.available);
  const currentAppVersion = useAppUpdate((s) => s.currentVersion);
  const availableAppVersion = useAppUpdate((s) => s.availableVersion);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [activeTab]);

  useEffect(() => {
    if (currentAppVersion === null) {
      void useAppUpdate.getState().loadCurrentVersion();
    }
  }, [currentAppVersion]);

  const section = SECTIONS.find(({ panels }) => panels.some((id) => id === activeTab));
  const group = section?.id === "model" || section?.id === "appearance" ? section : null;
  const appVersion = currentAppVersion || __APP_VERSION__;

  return (
    <div className="flex min-h-0 flex-1">
      <h2 className="sr-only">{t(`settings.tabs.${section?.id ?? "updates"}.label`)}</h2>
      <nav
        aria-label={t("settings.navAria")}
        className="flex w-52 shrink-0 flex-col gap-1 overflow-y-auto border-e border-border bg-sidebar/40 p-3"
      >
        {SECTIONS.map(({ id, icon: Icon }) => (
          <Tooltip key={id}>
            <TooltipTrigger asChild>
              <NavItem
                active={section?.id === id}
                icon={<Icon />}
                className="h-control"
                onClick={() => setSettingsTab(id)}
              >
                {t(`settings.tabs.${id}.label`)}
              </NavItem>
            </TooltipTrigger>
            <TooltipContent side={isRtl ? "left" : "right"}>{t(`settings.tabs.${id}.hint`)}</TooltipContent>
          </Tooltip>
        ))}
        <div className="mt-auto border-t pt-3">
          <NavItem
            active={activeTab === "updates"}
            icon={<ArrowUpCircle />}
            dot={updateAvailable || !!availableAppVersion}
            onClick={() => setSettingsTab("updates")}
          >
            {t("settings.tabs.updates.label")}
          </NavItem>
          <div className="px-2 pt-1 text-xs text-muted-foreground">
            {availableAppVersion ? (
              <Trans
                i18nKey="settings.updates.footerAvailable"
                values={{ version: availableAppVersion }}
                components={{ ver: <bdi dir="ltr" className="font-mono text-primary" /> }}
              />
            ) : (
              <bdi dir="ltr">Scribely Studio {appVersion}</bdi>
            )}
          </div>
        </div>
      </nav>

      {activeTab === "prompts" ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <PromptsTab />
        </div>
      ) : (
        <div ref={scrollRef} className="min-h-0 min-w-0 flex-1 overflow-y-auto scroll-gutter-stable">
          <div className="p-page">
            {group && (
              <Tabs value={activeTab} onValueChange={(value) => setSettingsTab(value as SettingsTab)}>
                <TabsList
                  variant="line"
                  aria-label={t(`settings.tabs.${group.id}.label`)}
                  className="w-full flex-wrap gap-x-5 gap-y-1"
                >
                  {group.panels.map((id) => {
                    const Icon = GROUP_PANELS[id].icon;
                    return (
                      <TabsTrigger key={id} value={id}>
                        <Icon />
                        {t(`settings.panels.${id}`)}
                      </TabsTrigger>
                    );
                  })}
                </TabsList>
                {group.panels.map((id) => {
                  const Content = GROUP_PANELS[id].content;
                  return (
                    <TabsContent key={id} value={id}>
                      <Content />
                    </TabsContent>
                  );
                })}
              </Tabs>
            )}
            {activeTab === "record" && <RecordingTab />}
            {activeTab === "backup" && <BackupTab />}
            {activeTab === "updates" && <UpdatesTab />}
          </div>
        </div>
      )}
    </div>
  );
}
