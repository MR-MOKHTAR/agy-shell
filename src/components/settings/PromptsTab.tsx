import { ListChecks, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import type * as React from "react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/app/ConfirmDialog";
import { IconButton } from "@/components/app/IconButton";
import { SettingsDetails, SettingsRow, SettingsSection } from "@/components/app/Settings";
import { EmptyState } from "@/components/app/states";
import { TaskEditor } from "@/components/settings/TaskEditor";
import { TaskIcon } from "@/components/TaskIcon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useApp } from "@/lib/store";
import { isBuiltinModified, isBuiltinTaskId, newCustomTask, taskText, type TaskPreset } from "@/lib/tasks";

/** What the restore dialog is about to put back: one built-in task, or all of them. */
type PendingReset = TaskPreset | "all";

/**
 * The task list. The user's own tasks come first; the built-in ones work as they are, so they
 * stay folded away and open for editing only from their Edit button.
 */
export function PromptsTab() {
  const { t } = useTranslation();
  const tasks = useApp((s) => s.tasks);
  const editingTaskId = useApp((s) => s.editingTaskId);
  const setApp = useApp((s) => s.set);
  const deleteTask = useApp((s) => s.deleteTask);
  const resetTask = useApp((s) => s.resetTask);
  const resetAllTasks = useApp((s) => s.resetAllTasks);

  const [openId, setOpenId] = useState<string | null>(editingTaskId);
  // A new task joins the list when it is saved, so leaving it again leaves nothing behind.
  const [draft, setDraft] = useState<TaskPreset | null>(null);
  // Coming back from a built-in task, the list still shows the group it was opened from.
  const [builtinShown, setBuiltinShown] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<TaskPreset | null>(null);
  const [pendingReset, setPendingReset] = useState<PendingReset | null>(null);
  // Part of the editor's key: restoring a default starts its form over.
  const [resetCount, setResetCount] = useState(0);

  useEffect(() => {
    if (!editingTaskId) return;
    setDraft(null);
    setOpenId(editingTaskId);
    setApp({ editingTaskId: null });
  }, [editingTaskId, setApp]);

  const open = draft ?? tasks.find((task) => task.id === openId);
  const builtin = tasks.filter((task) => isBuiltinTaskId(task.id));
  const custom = tasks.filter((task) => !isBuiltinTaskId(task.id));
  const anyModified = builtin.some(isBuiltinModified);

  const openTask = (task: TaskPreset) => {
    setDraft(null);
    setOpenId(task.id);
    setBuiltinShown(isBuiltinTaskId(task.id));
  };

  const backToList = () => {
    setDraft(null);
    setOpenId(null);
  };

  const confirmDelete = () => {
    if (!pendingDelete) return;
    deleteTask(pendingDelete.id);
    if (openId === pendingDelete.id) backToList();
    setPendingDelete(null);
    toast.success(t("settings.prompts.toasts.deleted"));
  };

  const confirmReset = () => {
    if (!pendingReset) return;
    if (pendingReset === "all") resetAllTasks();
    else resetTask(pendingReset.id);
    setResetCount((n) => n + 1);
    setPendingReset(null);
    toast.success(t(pendingReset === "all" ? "settings.prompts.toasts.resetAll" : "settings.prompts.toasts.reset"));
  };

  const createTask = () => {
    setDraft(newCustomTask());
    setBuiltinShown(false);
  };

  const newTaskButton = (
    <Button size="sm" onClick={createTask}>
      <Plus data-icon="inline-start" />
      {t("settings.prompts.newTask")}
    </Button>
  );

  const label = (task: TaskPreset, badge?: React.ReactNode) => (
    <span className="flex min-w-0 items-center gap-2">
      <TaskIcon icon={task.icon} id={task.id} className="size-4 shrink-0 text-primary" />
      <span className="truncate" dir="auto">
        {taskText(task, "name")}
      </span>
      {badge}
    </span>
  );

  const editButton = (task: TaskPreset) => (
    <Button
      size="sm"
      variant="outline"
      aria-label={t("settings.prompts.actions.editNamed", { name: taskText(task, "name") })}
      onClick={() => openTask(task)}
    >
      <Pencil data-icon="inline-start" />
      {t("settings.prompts.actions.edit")}
    </Button>
  );

  return (
    <>
      {open ? (
        <TaskEditor
          key={`${open.id}:${resetCount}`}
          task={open}
          isNew={!!draft}
          onBack={backToList}
          onSaved={openTask}
          onDuplicated={openTask}
          onReset={() => setPendingReset(open)}
          onDelete={() => setPendingDelete(open)}
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto scroll-gutter-stable p-page">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-section">
            <SettingsSection
              title={t("settings.prompts.custom.title")}
              description={t("settings.prompts.custom.description")}
              actions={custom.length > 0 && newTaskButton}
            >
              {custom.length > 0 ? (
                custom.map((task) => (
                  <SettingsRow
                    key={task.id}
                    label={label(task)}
                    description={taskText(task, "description")}
                    control={
                      <>
                        {editButton(task)}
                        <IconButton
                          size="icon-sm"
                          label={t("settings.prompts.actions.delete")}
                          aria-label={t("settings.prompts.actions.deleteNamed", { name: taskText(task, "name") })}
                          className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          onClick={() => setPendingDelete(task)}
                        >
                          <Trash2 />
                        </IconButton>
                      </>
                    }
                  />
                ))
              ) : (
                <EmptyState
                  icon={<ListChecks />}
                  title={t("settings.prompts.custom.emptyTitle")}
                  description={t("settings.prompts.custom.emptyDescription")}
                  action={newTaskButton}
                />
              )}
            </SettingsSection>

            <SettingsDetails title={t("settings.prompts.builtin.title")} defaultOpen={builtinShown}>
              <SettingsRow
                flush
                label={t("settings.prompts.builtin.resetAllLabel")}
                description={t("settings.prompts.builtin.description")}
                control={
                  <Button size="sm" variant="outline" disabled={!anyModified} onClick={() => setPendingReset("all")}>
                    <RotateCcw data-icon="inline-start" />
                    {t("settings.prompts.actions.resetAll")}
                  </Button>
                }
              />
              {builtin.map((task) => {
                const modified = isBuiltinModified(task);
                return (
                  <SettingsRow
                    key={task.id}
                    flush
                    label={label(
                      task,
                      modified && <Badge variant="info">{t("settings.prompts.builtin.modified")}</Badge>,
                    )}
                    description={taskText(task, "description")}
                    control={
                      <>
                        {modified && (
                          <IconButton
                            size="icon-sm"
                            label={t("settings.prompts.actions.resetDefault")}
                            aria-label={t("settings.prompts.actions.resetNamed", { name: taskText(task, "name") })}
                            onClick={() => setPendingReset(task)}
                          >
                            <RotateCcw />
                          </IconButton>
                        )}
                        {editButton(task)}
                      </>
                    }
                  />
                );
              })}
            </SettingsDetails>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(next) => !next && setPendingDelete(null)}
        icon={<Trash2 />}
        tone="destructive"
        title={t("settings.prompts.deleteDialog.title", { name: pendingDelete ? taskText(pendingDelete, "name") : "" })}
        description={t("settings.prompts.deleteDialog.description")}
        confirmLabel={t("settings.prompts.deleteDialog.confirm")}
        onConfirm={confirmDelete}
      />

      <ConfirmDialog
        open={pendingReset !== null}
        onOpenChange={(next) => !next && setPendingReset(null)}
        icon={<RotateCcw />}
        tone="destructive"
        title={
          pendingReset && pendingReset !== "all"
            ? t("settings.prompts.resetDialog.title", { name: taskText(pendingReset, "name") })
            : t("settings.prompts.resetDialog.titleAll")
        }
        description={
          pendingReset === "all"
            ? t("settings.prompts.resetDialog.descriptionAll")
            : t("settings.prompts.resetDialog.description")
        }
        confirmLabel={t("settings.prompts.resetDialog.confirm")}
        onConfirm={confirmReset}
      />
    </>
  );
}
