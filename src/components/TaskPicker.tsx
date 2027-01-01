import { IconButton } from "@/components/app/IconButton";
import { ChevronDown, Pencil, Trash2 } from "lucide-react";
import { memo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Chip } from "@/components/app/Chip";
import { ConfirmDialog } from "@/components/app/ConfirmDialog";
import { TaskIcon } from "@/components/TaskIcon";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { fa } from "@/lib/rtl";
import { focusInput, useActiveTask, useApp, activeRun } from "@/lib/store";
import { isBuiltinTaskId, taskText, type TaskPreset } from "@/lib/tasks";
import { cn } from "@/lib/utils";

/** Task preset picker chip in the composer toolbar. */
export const TaskPicker = memo(function TaskPicker() {
  const { t } = useTranslation();
  const tasks = useApp((s) => s.tasks);
  const busy = useApp((s) => !!activeRun(s));
  const selectTask = useApp((s) => s.selectTask);
  const openSettings = useApp((s) => s.openSettings);
  const deleteTask = useApp((s) => s.deleteTask);
  const task = useActiveTask();
  const skipFocusRef = useRef(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<TaskPreset | null>(null);

  if (!task) return null;

  const confirmDelete = () => {
    if (!pendingDelete || isBuiltinTaskId(pendingDelete.id)) return;
    deleteTask(pendingDelete.id);
    setPendingDelete(null);
    toast.success(t("settings.prompts.toasts.deleted"));
  };

  return (
    <>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild disabled={busy}>
          <Chip>
            <TaskIcon icon={task.icon} id={task.id} className="size-4 text-primary" />
            <span className="truncate text-foreground">{taskText(task, "name")}</span>
            <ChevronDown className="size-4" />
          </Chip>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={8}
          className="w-80"
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (skipFocusRef.current) {
              skipFocusRef.current = false;
              return;
            }
            focusInput();
          }}
        >
          <DropdownMenuLabel>{t("composer.taskPicker.heading")}</DropdownMenuLabel>
          {tasks.map((item, i) => {
            const active = item.id === task.id;
            return (
              <DropdownMenuItem
                key={item.id}
                onSelect={() => selectTask(item.id)}
                className={cn("gap-3 py-2", active && "bg-primary/10")}
              >
                <span
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-lg",
                    active ? "bg-primary text-primary-foreground" : "bg-muted text-primary",
                  )}
                >
                  <TaskIcon icon={item.icon} id={item.id} className="size-4 text-inherit" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{taskText(item, "name")}</span>
                  {taskText(item, "description") && (
                    <span className="block truncate text-xs text-muted-foreground">{taskText(item, "description")}</span>
                  )}
                </span>
                {i < 9 && (
                  <Kbd dir="ltr" className="bg-transparent">
                    Ctrl+{fa(i + 1)}
                  </Kbd>
                )}
                {!isBuiltinTaskId(item.id) && (
                  <IconButton
                    label={t("settings.prompts.actions.delete")}
                    side="top"
                    size="icon-sm"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      skipFocusRef.current = true;
                      setMenuOpen(false);
                      setPendingDelete(item);
                    }}
                    className="size-6 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  >
                    <Trash2 />
                  </IconButton>
                )}
              </DropdownMenuItem>
            );
          })}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => {
              skipFocusRef.current = true;
              // Straight to the user's own task; a built-in one opens for editing only from the list.
              openSettings("prompts", isBuiltinTaskId(task.id) ? null : task.id);
            }}
            className="gap-2 py-2 text-xs text-muted-foreground"
          >
            <Pencil className="size-4" />
            {t("composer.taskPicker.managePrompts")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Only user-created tasks can be deleted; built-in tasks can only be reset in settings. */}
      <ConfirmDialog
        open={!!pendingDelete}
        onOpenChange={(o) => !o && setPendingDelete(null)}
        icon={<Trash2 />}
        tone="destructive"
        title={t("settings.prompts.deleteDialog.title", { name: pendingDelete ? taskText(pendingDelete, "name") : "" })}
        description={t("settings.prompts.deleteDialog.description")}
        confirmLabel={t("settings.prompts.deleteDialog.confirm")}
        onConfirm={confirmDelete}
      />
    </>
  );
});
