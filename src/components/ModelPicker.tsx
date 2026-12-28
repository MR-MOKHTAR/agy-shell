import { memo, useMemo } from "react";
import { useTranslation } from "react-i18next";

import { ModelSelect, type ModelValue } from "@/components/ModelSelect";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { effortLabelFa, resolveTaskModel } from "@/lib/models";
import { focusInput, useActiveTask, useApp, activeRun } from "@/lib/store";
import { taskText } from "@/lib/tasks";

export const effortLabel = effortLabelFa;

/**
 * Composer model & thinking-effort picker backed by the shared `ModelSelect` component.
 * Reads and persists per-task / global defaults in `useApp`.
 */
export const ModelPicker = memo(function ModelPicker({
  variant = "chip", open, onOpenChange,
}: {
  variant?: "chip" | "plain";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);
  const upsertTask = useApp((s) => s.upsertTask);
  const busy = useApp((s) => !!activeRun(s));
  const task = useActiveTask();
  const models = useAgyStatus((s) => s.models);

  const resolved = useMemo(
    () => resolveTaskModel(task, settings, models),
    [task, settings.model, settings.effort, models, lang],
  );

  const value = useMemo<ModelValue>(
    () => ({
      model: task?.model?.trim() || settings.model.trim() || "",
      effort: task?.effort?.trim() || settings.effort.trim() || "",
    }),
    [task?.model, task?.effort, settings.model, settings.effort],
  );

  const handleChange = (next: ModelValue) => {
    if (task) {
      upsertTask({ ...task, model: next.model, effort: next.effort });
    } else {
      updateSettings({ model: next.model, effort: next.effort });
    }
  };

  const resetToAuto = () => {
    if (task && (task.model || task.effort)) {
      upsertTask({ ...task, model: "", effort: "" });
    }
    if (settings.model || settings.effort) {
      updateSettings({ model: "", effort: "" });
    }
  };

  const isAuto = resolved.source === "auto";
  const isPlain = variant === "plain";

  const tooltip = (
    <>
      <div className="font-medium">
        {isAuto
          ? t("models.picker.tooltipSmartFor", {
              task: task ? taskText(task, "name") : t("models.picker.thisTaskFallback"),
            })
          : resolved.source === "task"
            ? t("models.picker.tooltipManualFor", {
                task: task ? taskText(task, "name") : t("models.picker.thisTaskFallback"),
              })
            : t("models.reasons.globalDefault")}
      </div>
      <div className="mt-1 text-xs">{resolved.reason}</div>
    </>
  );

  return (
    <ModelSelect
      open={open}
      onOpenChange={onOpenChange}
      taskId={task?.id}
      value={value}
      onChange={handleChange}
      resolvedOverride={resolved}
      onSelectAuto={resetToAuto}
      autoLabel={t("models.picker.smartRecommended")}
      variant={variant}
      side="top"
      align={isPlain ? "end" : "start"}
      disabled={busy}
      showSettingsFooter
      tooltip={tooltip}
      onCloseAutoFocus={(e) => {
        e.preventDefault();
        focusInput();
      }}
    />
  );
});
