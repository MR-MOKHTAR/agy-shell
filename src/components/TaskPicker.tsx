import { ChevronDown, Pencil, Trash2 } from "lucide-react";
import { memo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Chip } from "@/components/Chip";
import { TaskIcon } from "@/components/TaskIcon";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
import { focusInput, useActiveTask, useApp } from "@/lib/store";
import { isBuiltinTaskId, taskText, type TaskPreset } from "@/lib/tasks";
import { cn } from "@/lib/utils";

/** Task preset picker chip in the composer toolbar. */
export const TaskPicker = memo(function TaskPicker() {
  const { t } = useTranslation();
  const tasks = useApp((s) => s.tasks);
  const busy = useApp((s) => !!s.running);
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
          <Chip className="h-7 rounded-lg px-2 text-xs text-muted-foreground hover:bg-foreground/6 hover:text-foreground aria-expanded:bg-foreground/6 aria-expanded:text-foreground">
            <TaskIcon icon={task.icon} id={task.id} className="size-3.5 text-primary/90" />
            <span className="truncate text-foreground/85">{taskText(task, "name")}</span>
            <ChevronDown className="size-3 opacity-55" />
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
                className={cn("gap-3 py-2", active && "bg-primary/8")}
              >
                <span
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-lg",
                    active ? "bg-primary-solid text-primary-foreground" : "bg-muted text-primary",
                  )}
                >
                  <TaskIcon icon={item.icon} id={item.id} className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{taskText(item, "name")}</span>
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
                  <button
                    type="button"
                    title={t("settings.prompts.actions.delete")}
                    aria-label={t("settings.prompts.actions.delete")}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      skipFocusRef.current = true;
                      setMenuOpen(false);
                      setPendingDelete(item);
                    }}
                    className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring/40"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                )}
              </DropdownMenuItem>
            );
          })}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => {
              skipFocusRef.current = true;
              openSettings("prompts", task.id);
            }}
            className="gap-2.5 py-1.5 text-xs text-muted-foreground"
          >
            <Pencil className="size-3.5" />
            {t("composer.taskPicker.managePrompts")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Only user-created tasks can be deleted; built-in tasks can only be reset in settings. */}
      <AlertDialog open={!!pendingDelete} onOpenChange={(o) => !o && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("settings.prompts.deleteDialog.title", { name: pendingDelete ? taskText(pendingDelete, "name") : "" })}
            </AlertDialogTitle>
            <AlertDialogDescription>{t("settings.prompts.deleteDialog.description")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmDelete}>
              {t("settings.prompts.deleteDialog.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
});
