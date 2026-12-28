import { Download, RotateCcw, Upload } from "lucide-react";
import { useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/app/ConfirmDialog";
import { SettingsRow, SettingsSection } from "@/components/app/Settings";
import { PageHeader } from "@/components/settings/shared";
import { Button } from "@/components/ui/button";
import { openJsonFile, saveTextAs } from "@/lib/io";
import { fa } from "@/lib/rtl";
import { useApp } from "@/lib/store";
import { DEFAULT_PREAMBLE, isLegacyPreamble, type TaskPreset } from "@/lib/tasks";

export function BackupTab() {
  const { t } = useTranslation();
  const tasks = useApp((s) => s.tasks);
  const preamble = useApp((s) => s.settings.preamble);
  const updateSettings = useApp((s) => s.updateSettings);
  const replaceTasks = useApp((s) => s.replaceTasks);
  const resetAllTasks = useApp((s) => s.resetAllTasks);
  const resetSettings = useApp((s) => s.resetSettings);

  const [confirmResetTasksOpen, setConfirmResetTasksOpen] = useState(false);
  const [confirmResetSettingsOpen, setConfirmResetSettingsOpen] = useState(false);

  const exportPresets = async () => {
    try {
      const data = JSON.stringify({ app: "agyshell", version: 1, preamble, tasks }, null, 2);
      const path = await saveTextAs(data, "scribely-studio-prompts.json");
      if (path) toast.success(t("settings.backup.toasts.exported"), { description: path });
    } catch (e) {
      toast.error(t("settings.backup.toasts.exportFailed"), { description: String(e) });
    }
  };

  const importPresets = async () => {
    try {
      const data = await openJsonFile<{ tasks?: TaskPreset[]; preamble?: string } | TaskPreset[]>();
      if (!data) return;
      const list = Array.isArray(data) ? data : data.tasks;
      if (!list?.length || !list.every((item) => item.id && item.name && typeof item.prompt === "string")) {
        throw new Error(t("settings.backup.toasts.invalidFormat"));
      }
      replaceTasks(list);
      if (!Array.isArray(data) && typeof data.preamble === "string") {
        updateSettings({ preamble: isLegacyPreamble(data.preamble) ? DEFAULT_PREAMBLE : data.preamble });
      }
      toast.success(t("settings.backup.toasts.imported", { count: list.length, n: fa(list.length) }));
    } catch (e) {
      toast.error(t("settings.backup.toasts.importFailed"), { description: String(e) });
    }
  };

  const handleResetAllTasks = () => {
    resetAllTasks();
    setConfirmResetTasksOpen(false);
    toast.success(t("settings.backup.toasts.tasksReset"));
  };

  const handleResetSettings = () => {
    resetSettings();
    setConfirmResetSettingsOpen(false);
    toast.success(t("settings.backup.toasts.settingsReset"));
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t("settings.backup.title")} hint={t("settings.backup.hint")} />

      <SettingsSection>
        <SettingsRow
          label={t("settings.backup.export.title")}
          description={<Trans i18nKey="settings.backup.export.description" components={{ json: <bdi dir="ltr" /> }} />}
          control={
            <Button size="sm" variant="outline" onClick={() => void exportPresets()}>
              <Download />
              <span><Trans i18nKey="settings.backup.export.button" components={{ json: <bdi dir="ltr" /> }} /></span>
            </Button>
          }
        />
        <SettingsRow
          label={t("settings.backup.import.title")}
          description={<Trans i18nKey="settings.backup.import.description" components={{ json: <bdi dir="ltr" /> }} />}
          control={
            <Button size="sm" variant="outline" onClick={() => void importPresets()}>
              <Upload />
              {t("settings.backup.import.button")}
            </Button>
          }
        />
      </SettingsSection>

      <SettingsSection>
        <SettingsRow
          label={t("settings.backup.resetTasks.title")}
          description={t("settings.backup.resetTasks.description")}
          control={
            <Button size="sm" variant="outline" onClick={() => setConfirmResetTasksOpen(true)}>
              <RotateCcw />
              {t("settings.backup.resetTasks.button")}
            </Button>
          }
        />
        <SettingsRow
          label={t("settings.backup.resetSettings.title")}
          description={<Trans i18nKey="settings.backup.resetSettings.description" components={{ agy: <bdi dir="ltr" /> }} />}
          control={
            <Button
              size="sm"
              variant="outline"
              className="border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => setConfirmResetSettingsOpen(true)}
            >
              <RotateCcw />
              {t("settings.backup.resetSettings.button")}
            </Button>
          }
        />
      </SettingsSection>

      <ConfirmDialog
        open={confirmResetTasksOpen}
        onOpenChange={setConfirmResetTasksOpen}
        icon={<RotateCcw />}
        tone="destructive"
        title={t("settings.backup.resetTasks.dialogTitle")}
        description={t("settings.backup.resetTasks.dialogDescription")}
        confirmLabel={t("settings.backup.resetTasks.dialogConfirm")}
        onConfirm={handleResetAllTasks}
      />

      <ConfirmDialog
        open={confirmResetSettingsOpen}
        onOpenChange={setConfirmResetSettingsOpen}
        icon={<RotateCcw />}
        tone="destructive"
        title={t("settings.backup.resetSettings.dialogTitle")}
        description={
          <Trans i18nKey="settings.backup.resetSettings.dialogDescription" components={{ agy: <bdi dir="ltr" /> }} />
        }
        confirmLabel={t("settings.backup.resetSettings.dialogConfirm")}
        onConfirm={handleResetSettings}
      />
    </div>
  );
}
