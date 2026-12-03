import { Download, RotateCcw, Upload } from "lucide-react";
import { useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { toast } from "sonner";

import { PageHeader } from "@/components/settings/shared";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
      const path = await saveTextAs(data, "agyshell-prompts.json");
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

      {/* Export JSON */}
      <div className="settings-card flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">{t("settings.backup.export.title")}</div>
          <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
            <Trans i18nKey="settings.backup.export.description" components={{ json: <bdi dir="ltr" /> }} />
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={() => void exportPresets()}>
          <Download data-icon="inline-start" />
          <Trans i18nKey="settings.backup.export.button" components={{ json: <bdi dir="ltr" /> }} />
        </Button>
      </div>

      {/* Import & replace */}
      <div className="settings-card flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">{t("settings.backup.import.title")}</div>
          <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
            <Trans i18nKey="settings.backup.import.description" components={{ json: <bdi dir="ltr" /> }} />
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={() => void importPresets()}>
          <Upload data-icon="inline-start" />
          {t("settings.backup.import.button")}
        </Button>
      </div>

      {/* Restore built-in prompts */}
      <div className="settings-card flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">{t("settings.backup.resetTasks.title")}</div>
          <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
            {t("settings.backup.resetTasks.description")}
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={() => setConfirmResetTasksOpen(true)}>
          <RotateCcw data-icon="inline-start" />
          {t("settings.backup.resetTasks.button")}
        </Button>
      </div>

      {/* Reset default settings */}
      <div className="settings-card flex flex-wrap items-center justify-between gap-4 border-destructive/25 p-4">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">{t("settings.backup.resetSettings.title")}</div>
          <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
            <Trans i18nKey="settings.backup.resetSettings.description" components={{ agy: <bdi dir="ltr" /> }} />
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="border-destructive/35 text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={() => setConfirmResetSettingsOpen(true)}
        >
          <RotateCcw data-icon="inline-start" />
          {t("settings.backup.resetSettings.button")}
        </Button>
      </div>

      {/* Confirm restore built-in prompts dialog */}
      <Dialog open={confirmResetTasksOpen} onOpenChange={setConfirmResetTasksOpen}>
        <DialogContent className="surface-dialog sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("settings.backup.resetTasks.dialogTitle")}</DialogTitle>
            <DialogDescription className="leading-6">
              {t("settings.backup.resetTasks.dialogDescription")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-start">
            <Button variant="destructive" onClick={handleResetAllTasks}>
              {t("settings.backup.resetTasks.dialogConfirm")}
            </Button>
            <Button variant="ghost" onClick={() => setConfirmResetTasksOpen(false)}>
              {t("common.cancel")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm reset default settings dialog */}
      <Dialog open={confirmResetSettingsOpen} onOpenChange={setConfirmResetSettingsOpen}>
        <DialogContent className="surface-dialog sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("settings.backup.resetSettings.dialogTitle")}</DialogTitle>
            <DialogDescription className="leading-6">
              <Trans
                i18nKey="settings.backup.resetSettings.dialogDescription"
                components={{ agy: <bdi dir="ltr" /> }}
              />
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-start">
            <Button variant="destructive" onClick={handleResetSettings}>
              {t("settings.backup.resetSettings.dialogConfirm")}
            </Button>
            <Button variant="ghost" onClick={() => setConfirmResetSettingsOpen(false)}>
              {t("common.cancel")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
