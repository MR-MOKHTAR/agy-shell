import { Check, ChevronDown, Cpu, Info, RefreshCw, SlidersHorizontal, Sparkles } from "lucide-react";
import { memo, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { Chip } from "@/components/Chip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAgyStatus } from "@/hooks/use-agy-status";
import {
  defaultEffortVariantForTask,
  effortLabelFa,
  groupModels,
  pickDefaultVariant,
  resolveTaskModel,
  type ModelFamily,
  type ModelVariant,
} from "@/lib/models";
import { focusInput, useActiveTask, useApp } from "@/lib/store";
import { taskText } from "@/lib/tasks";
import { cn } from "@/lib/utils";

export const effortLabel = effortLabelFa;

/**
 * Cascading model & thinking-effort picker:
 * - Main menu lists grouped model families (showing the active effort, or the default effort clicking selects).
 * - Clicking a model family's name (or pressing Enter/Space when focused) immediately selects it with the
 *   task-appropriate default thinking effort (`low` in free chat, above `low` in all other tasks) and closes the menu.
 * - Hovering a model family (or using ArrowLeft/ArrowRight) reveals a separate floating submenu for picking
 *   a specific Thinking Effort level (or named variant).
 * - Defaults to smart per-task automatic selection (e.g. Neon/Carbon for correction, Medium for translation,
 *   Hydrogen Low for free Q&A) with automatic fallback when paid models aren't available.
 */
export const ModelPicker = memo(function ModelPicker({
  variant = "chip",
}: {
  variant?: "chip" | "plain";
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);
  const upsertTask = useApp((s) => s.upsertTask);
  const openSettings = useApp((s) => s.openSettings);
  const busy = useApp((s) => !!s.running);
  const task = useActiveTask();

  const models = useAgyStatus((s) => s.models);
  const modelsLoading = useAgyStatus((s) => s.modelsLoading);
  const modelsError = useAgyStatus((s) => s.modelsError);
  const loadModels = useAgyStatus((s) => s.loadModels);

  const [open, setOpen] = useState(false);

  const families = useMemo(() => groupModels(models), [models, lang]);

  const resolved = useMemo(
    () => resolveTaskModel(task, settings, models),
    [task, settings.model, settings.effort, models, lang],
  );

  // What smart auto would pick for this task (for previewing in the Auto menu item)
  const autoPreview = useMemo(
    () => resolveTaskModel(task ? { ...task, model: "", effort: "" } : undefined, { model: "", effort: "" }, models),
    [task, models, lang],
  );

  const pickVariant = (fam: ModelFamily, variant: ModelVariant) => {
    const nextModel = variant.slug;
    const nextEffort = fam.embeddedEffort ? "" : (variant.cliEffort ?? "");
    if (task) {
      upsertTask({ ...task, model: nextModel, effort: nextEffort });
    } else {
      updateSettings({ model: nextModel, effort: nextEffort });
    }
    setOpen(false);
  };

  const resetToAuto = () => {
    if (task && (task.model || task.effort)) {
      upsertTask({ ...task, model: "", effort: "" });
    }
    if (settings.model || settings.effort) {
      updateSettings({ model: "", effort: "" });
    }
    setOpen(false);
  };

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next && models.length === 0 && !modelsLoading && !modelsError) {
      void loadModels(settings.bin);
    }
  };

  const isAuto = resolved.source === "auto";
  const isPlain = variant === "plain";

  return (
    <DropdownMenu open={open} onOpenChange={handleOpenChange}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild disabled={busy}>
            {isPlain ? (
              <button
                type="button"
                aria-label={t("models.picker.ariaLabel")}
                className={cn(
                  "inline-flex h-7 max-w-64 shrink-0 items-center gap-1 rounded-lg px-1.5 text-xs text-muted-foreground transition-colors outline-none select-none",
                  "hover:bg-foreground/6 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 aria-expanded:bg-foreground/6 aria-expanded:text-foreground",
                  "disabled:pointer-events-none disabled:opacity-50",
                )}
              >
                {modelsLoading && <Spinner className="size-3 shrink-0" />}
                <bdi dir="ltr" className="truncate font-medium text-foreground/85">
                  {resolved.displayFamily}
                </bdi>
                {resolved.displayEffort && (
                  <>
                    <span className="opacity-50" aria-hidden="true">·</span>
                    <span className="shrink-0 font-normal text-muted-foreground">{resolved.displayEffort}</span>
                  </>
                )}
                <ChevronDown className="size-3 shrink-0 opacity-60" />
              </button>
            ) : (
              <Chip
                className="max-w-68 gap-1.5 px-2.5 text-xs"
                aria-label={t("models.picker.ariaLabel")}
              >
                {modelsLoading ? (
                  <Spinner className="size-3.5 shrink-0 text-muted-foreground" />
                ) : isAuto ? (
                  <Sparkles className="size-3.5 shrink-0 text-primary" />
                ) : (
                  <Cpu className="size-3.5 shrink-0 text-muted-foreground" />
                )}
                <bdi dir="ltr" className="truncate font-medium text-foreground">
                  {resolved.displayFamily}
                </bdi>
                {resolved.displayEffort && (
                  <span className="shrink-0 font-normal text-muted-foreground">{resolved.displayEffort}</span>
                )}
                <ChevronDown className="size-3 shrink-0 opacity-60" />
              </Chip>
            )}
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" align={isPlain ? "end" : "start"} collisionPadding={8} className="max-w-xs">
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
          <div className="mt-0.5 text-[0.6875rem] opacity-85">{resolved.reason}</div>
        </TooltipContent>
      </Tooltip>

      <DropdownMenuContent
        side="top"
        align={isPlain ? "end" : "start"}
        sideOffset={8}
        collisionPadding={8}
        className="w-80 p-1.5"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          focusInput();
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-2.5 pt-1 pb-1.5">
          <span className="text-xs font-semibold text-muted-foreground">{t("models.picker.heading")}</span>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                disabled={modelsLoading}
                aria-label={t("models.picker.refresh")}
                onClick={(e) => {
                  e.stopPropagation();
                  void loadModels(settings.bin);
                }}
                className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-foreground/6 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
              >
                <RefreshCw className={cn("size-3.5", modelsLoading && "animate-spin")} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">{t("models.picker.refresh")}</TooltipContent>
          </Tooltip>
        </div>

        {/* Smart per-task Auto option */}
        <DropdownMenuItem
          onSelect={resetToAuto}
          className={cn("gap-2.5 rounded-xl px-2.5 py-2", isAuto && "bg-primary/10")}
        >
          <Sparkles className={cn("size-3.5 shrink-0", isAuto ? "text-primary" : "text-muted-foreground")} />
          <span className="min-w-0 flex-1">
            <span className={cn("block text-[0.8125rem] font-medium", isAuto && "font-semibold text-primary")}>
              {t("models.picker.smartRecommended")}
            </span>
            <span className="mt-0.5 flex items-center gap-1.5 truncate text-[0.6875rem] text-muted-foreground">
              <bdi dir="ltr">{autoPreview.displayFamily}</bdi>
              {autoPreview.displayEffort && (
                <>
                  <span>·</span>
                  <span>{autoPreview.displayEffort}</span>
                </>
              )}
            </span>
          </span>
          {isAuto && <Check className="size-4 shrink-0 text-primary" />}
        </DropdownMenuItem>

        <DropdownMenuSeparator className="my-1.5" />

        {modelsError && (
          <div className="mx-1 mb-1.5 rounded-lg bg-destructive/8 px-2.5 py-2 text-[0.6875rem] leading-5 text-destructive" dir="auto">
            {modelsError}
          </div>
        )}

        {!families.length && !modelsLoading && !modelsError && (
          <div className="px-2.5 py-2 text-xs text-muted-foreground">
            {t("models.picker.unavailableHint")}
          </div>
        )}

        {/* Grouped model families with separate cascading Thinking Effort submenu */}
        <div className="max-h-72 space-y-0.5 overflow-y-auto">
          {families.map((fam) => {
            const isFamilyActive = resolved.familyId === fam.id;
            const defaultClickVariant = defaultEffortVariantForTask(fam, task?.id);
            const rowVariant = isFamilyActive
              ? fam.variants.find(
                  (v) =>
                    v.slug === resolved.cliModel &&
                    (!fam.embeddedEffort ? (v.cliEffort ?? "") === (resolved.effortKey ?? "") : true),
                ) ?? pickDefaultVariant(fam, task?.id, resolved.effortKey)
              : defaultClickVariant;

            const hasSubmenu = fam.variants.length > 1;

            if (!hasSubmenu) {
              const only = fam.variants[0];
              return (
                <DropdownMenuItem
                  key={fam.id}
                  onSelect={() => pickVariant(fam, only)}
                  className={cn(
                    "gap-2 rounded-xl px-2.5 py-2",
                    isFamilyActive && "bg-primary/10",
                  )}
                >
                  <bdi
                    dir="ltr"
                    className={cn(
                      "truncate text-[0.8125rem]",
                      isFamilyActive ? "font-semibold text-foreground" : "font-medium text-foreground/90",
                    )}
                  >
                    {fam.name}
                  </bdi>
                  {only.labelFa && only.rank !== 50 && (
                    <span className="shrink-0 text-xs text-muted-foreground">{only.labelFa}</span>
                  )}
                  {isFamilyActive && <Check className="ms-auto size-4 shrink-0 text-primary" />}
                </DropdownMenuItem>
              );
            }

            return (
              <DropdownMenuSub key={fam.id}>
                <DropdownMenuSubTrigger
                  onClick={(e) => {
                    e.preventDefault();
                    pickVariant(fam, defaultClickVariant);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      pickVariant(fam, defaultClickVariant);
                    }
                  }}
                  className={cn(
                    "gap-2 rounded-xl px-2.5 py-2 text-[0.8125rem]",
                    isFamilyActive && "bg-primary/10",
                  )}
                >
                  <span className="flex min-w-0 flex-1 items-baseline gap-2">
                    <bdi
                      dir="ltr"
                      className={cn(
                        "truncate",
                        isFamilyActive ? "font-semibold text-foreground" : "font-medium text-foreground/90",
                      )}
                    >
                      {fam.name}
                    </bdi>
                    <span className="shrink-0 text-xs text-muted-foreground">{rowVariant.labelFa}</span>
                  </span>
                  {isFamilyActive && <Check className="size-3.5 shrink-0 text-primary" />}
                </DropdownMenuSubTrigger>

                <DropdownMenuSubContent sideOffset={8} alignOffset={-6} className="min-w-48 p-1.5">
                  <div className="flex items-center justify-between gap-2 px-2.5 pt-1 pb-1.5">
                    <span className="text-xs font-semibold text-muted-foreground">
                      {fam.isEffortGroup ? t("models.picker.thinkingEffort") : t("models.picker.variant")}
                    </span>
                    {fam.isEffortGroup && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="cursor-help text-muted-foreground/75 hover:text-foreground">
                            <Info className="size-3.5" />
                          </span>
                        </TooltipTrigger>
                        <TooltipContent side="top" className="max-w-56">
                          {t("models.picker.thinkingHint")}
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </div>

                  {fam.variants.map((v) => {
                    const variantActive =
                      isFamilyActive &&
                      resolved.cliModel === v.slug &&
                      (!fam.embeddedEffort ? (resolved.effortKey ?? "") === (v.cliEffort ?? "") : true);
                    return (
                      <DropdownMenuItem
                        key={`${v.slug}:${v.cliEffort ?? ""}`}
                        onSelect={() => pickVariant(fam, v)}
                        className={cn(
                          "gap-3 rounded-lg px-2.5 py-1.5",
                          variantActive && "bg-primary/10",
                        )}
                      >
                        <span className="flex min-w-0 flex-1 items-baseline gap-2">
                          <span
                            className={cn(
                              "text-[0.8125rem]",
                              variantActive ? "font-semibold text-primary" : "font-medium text-foreground/90",
                            )}
                          >
                            {v.labelFa}
                          </span>
                          {fam.isEffortGroup && v.labelFa !== v.labelEn && (
                            <bdi dir="ltr" className="text-[0.6875rem] text-muted-foreground/75">
                              {v.labelEn}
                            </bdi>
                          )}
                        </span>
                        {variantActive && <Check className="size-3.5 shrink-0 text-primary" />}
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            );
          })}
        </div>

        <DropdownMenuSeparator className="my-1.5" />

        {/* Footer */}
        <DropdownMenuItem
          onSelect={() => {
            setOpen(false);
            openSettings("model");
          }}
          className="gap-2 rounded-xl px-2.5 py-1.5 text-xs text-muted-foreground"
        >
          <SlidersHorizontal className="size-3.5" />
          <span className="truncate">{t("models.picker.settingsAndCustom")}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
});
