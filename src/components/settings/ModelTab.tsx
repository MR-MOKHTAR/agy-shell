import { SettingsRow } from "@/components/app/Settings";
import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

import { NONE, PageHeader } from "@/components/settings/shared";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { EFFORT_LIST } from "@/lib/models";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";
import { ErrorDetails } from "@/components/app/ErrorDetails";

export function ModelTab() {
  const { t } = useTranslation();
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);
  const { models, modelsLoading, modelsError, loadModels } = useAgyStatus();

  return (
    <div className="flex flex-col gap-section">
      <PageHeader title={t("settings.model.title")} hint={t("settings.model.hint")} />

      <div className="panel divide-y divide-border px-card">
        <div className="flex flex-col gap-3 py-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <Label htmlFor="settings-default-model" className="text-sm">
                {t("settings.model.defaultModel.label")}
              </Label>
              <p className="mt-1 text-sm text-muted-foreground">
                {t("settings.model.defaultModel.hint")}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={t("settings.model.defaultModel.refreshAria")}
              onClick={() => void loadModels(settings.bin)}
              disabled={modelsLoading}
            >
              <RefreshCw className={cn(modelsLoading && "animate-spin")} data-icon="inline-start" />
              {t("settings.model.defaultModel.refresh")}
            </Button>
          </div>

          <Select
            value={settings.model || NONE}
            onValueChange={(v) => updateSettings({ model: v === NONE ? "" : v })}
          >
            <SelectTrigger id="settings-default-model" className="w-full sm:max-w-md">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value={NONE}>{t("settings.model.defaultModel.smartAuto")}</SelectItem>
              {settings.model && !models.some((m) => m.slug === settings.model) && (
                <SelectItem value={settings.model}>
                  <bdi dir="ltr">{settings.model}</bdi>
                </SelectItem>
              )}
              {models.map((m) => (
                <SelectItem key={m.slug} value={m.slug}>
                  <bdi dir="ltr">{m.label}</bdi>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {modelsError && <ErrorDetails error={modelsError} />}
        </div>

        <SettingsRow
          flush
          label={t("settings.model.defaultEffort.label")}
          htmlFor="settings-default-effort"
          description={t("settings.model.defaultEffort.hint")}
          control={
            <>
              <Select
                value={settings.effort || NONE}
                onValueChange={(v) => updateSettings({ effort: v === NONE ? "" : v })}
              >
                <SelectTrigger id="settings-default-effort" className="min-w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  <SelectItem value={NONE}>{t("settings.model.defaultEffort.auto")}</SelectItem>
                  {EFFORT_LIST.map((e) => {
                    const label = e.fa;
                    return (
                      <SelectItem key={e.key} value={e.key}>
                        <span>{label}</span>
                        {label !== e.en && (
                          <bdi dir="ltr" className="text-xs text-muted-foreground">
                            {e.en}
                          </bdi>
                        )}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </>
          }
        />
      </div>
    </div>
  );
}
