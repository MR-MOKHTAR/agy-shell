import { ChevronDown, ChevronRight, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

import { AgyNotice } from "@/components/ProviderNotice";
import { ErrorDetails } from "@/components/app/ErrorDetails";
import { IconButton } from "@/components/app/IconButton";
import { SettingsRow, SettingsSection } from "@/components/app/Settings";
import { NONE } from "@/components/settings/shared";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { EFFORT_LIST } from "@/lib/models";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";

export function ModelTab() {
  const { t } = useTranslation();
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);
  const setSettingsTab = useApp((s) => s.setSettingsTab);
  const { models, modelsLoading, modelsError, loadModels } = useAgyStatus();
  const custom = settings.model && !models.some((m) => m.slug === settings.model);

  return (
    <SettingsSection>
      <AgyNotice inSettings />
      <SettingsRow
        label={t("settings.model.provider")}
        description={t("settings.model.hint")}
        control={
          <Button variant="outline" size="sm" onClick={() => setSettingsTab("agy")}>
            <bdi dir="ltr">Antigravity (agy)</bdi>
            <ChevronRight className="rtl:rotate-180" />
          </Button>
        }
      />
      <SettingsRow
        label={t("settings.model.defaultModel.label")}
        htmlFor="settings-default-model"
        description={!settings.model && t("settings.model.defaultModel.hint")}
        control={
          <div className="flex min-w-0 items-center gap-1">
            <Select
              value={settings.model || NONE}
              onValueChange={(v) => updateSettings({ model: v === NONE ? "" : v })}
            >
              <SelectTrigger id="settings-default-model" className="w-64 min-w-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value={NONE}>{t("settings.model.defaultModel.smartAuto")}</SelectItem>
                {custom && (
                  <SelectItem value={settings.model}>
                    <bdi dir="ltr" className="truncate">{settings.model}</bdi>
                  </SelectItem>
                )}
                {models.map((m) => (
                  <SelectItem key={m.slug} value={m.slug}>
                    <bdi dir="ltr" className="truncate">{m.label}</bdi>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <IconButton
              label={t("settings.model.defaultModel.refreshAria")}
              onClick={() => void loadModels(settings.bin)}
              disabled={modelsLoading}
            >
              <RefreshCw className={cn(modelsLoading && "animate-spin")} />
            </IconButton>
          </div>
        }
      >
        {modelsError && <ErrorDetails error={modelsError} />}
        <Collapsible defaultOpen={!!custom}>
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm" className="group px-0 text-muted-foreground">
              <ChevronDown className="transition-transform group-aria-expanded:rotate-180" />
              {t("settings.model.customModel.label")}
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-2">
            <Input
              id="settings-custom-model"
              aria-label={t("settings.model.customModel.label")}
              dir="ltr"
              className="font-mono text-xs placeholder:font-sans"
              placeholder={t("settings.model.customModel.placeholder")}
              value={settings.model}
              onChange={(e) => updateSettings({ model: e.target.value.trim() })}
            />
            <p className="mt-1 text-xs text-muted-foreground">{t("settings.model.customModel.hint")}</p>
          </CollapsibleContent>
        </Collapsible>
      </SettingsRow>
      <SettingsRow
        label={t("settings.model.defaultEffort.label")}
        htmlFor="settings-default-effort"
        description={t("settings.model.defaultEffort.hint")}
        control={
          <Select
            value={settings.effort || NONE}
            onValueChange={(v) => updateSettings({ effort: v === NONE ? "" : v })}
          >
            <SelectTrigger id="settings-default-effort" className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value={NONE}>{t("settings.model.defaultEffort.auto")}</SelectItem>
              {EFFORT_LIST.map((effort) => (
                <SelectItem key={effort.key} value={effort.key}>{effort.fa}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />
    </SettingsSection>
  );
}
