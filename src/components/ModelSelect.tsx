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
  groupModels,
  pickDefaultVariant,
  resolveControlledModel,
  resolveTaskModel,
  type ModelFamily,
  type ModelVariant,
  type ResolvedModel,
} from "@/lib/models";
import { useApp } from "@/lib/store";
import type { TaskPreset } from "@/lib/tasks";
import { cn } from "@/lib/utils";

export interface ModelValue {
  model: string;
  effort: string;
}

export interface ModelSelectProps {
  taskId?: string;
  value: ModelValue;
  onChange: (next: ModelValue) => void;
  /** Optional pre-resolved model info (used by ModelPicker to preserve global-default source/reason). */
  resolvedOverride?: ResolvedModel;
  /** Optional custom auto-selection handler (used by ModelPicker to also clear global default). */
  onSelectAuto?: () => void;
  /** Custom label for the first "Auto" option. Defaults to `models.picker.autoRecommended`. */
  autoLabel?: string;
  variant?: "chip" | "plain" | "field";
  side?: "top" | "bottom";
  align?: "start" | "end";
  disabled?: boolean;
  showSettingsFooter?: boolean;
  /** Tooltip rendered around the trigger; pass `null` to omit tooltip. */
  tooltip?: React.ReactNode | null;
  ariaLabel?: string;
  triggerClassName?: string;
  /** Passed to Radix DropdownMenu. Set `false` when nested inside a Popover. */
  modal?: boolean;
  onCloseAutoFocus?: (e: Event) => void;
}

/**
 * Controlled cascading model & thinking-effort selector shared by `ModelPicker`,
 * the batch wizard settings step, and the paused job model switcher.
 */
export const ModelSelect = memo(function ModelSelect({
  taskId,
  value,
  onChange,
  resolvedOverride,
  onSelectAuto,
  autoLabel,
  variant = "field",
  side = "bottom",
  align = "start",
  disabled = false,
  showSettingsFooter = false,
  tooltip = null,
  ariaLabel,
  triggerClassName,
  modal = true,
  onCloseAutoFocus,
}: ModelSelectProps) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const bin = useApp((s) => s.settings.bin);
  const openSettings = useApp((s) => s.openSettings);

  const models = useAgyStatus((s) => s.models);
  const modelsLoading = useAgyStatus((s) => s.modelsLoading);
  const modelsError = useAgyStatus((s) => s.modelsError);
  const loadModels = useAgyStatus((s) => s.loadModels);

  const [open, setOpen] = useState(false);

  const families = useMemo(() => groupModels(models), [models, lang]);

  const resolved = useMemo(
    () => resolvedOverride ?? resolveControlledModel(taskId, value, models),
    [resolvedOverride, taskId, value.model, value.effort, models, lang],
  );

  // What smart auto would pick for this task (for previewing in the Auto menu item)
  const autoPreview = useMemo(
    () =>
      resolveTaskModel(
        taskId ? ({ id: taskId, model: "", effort: "" } as TaskPreset) : undefined,
        { model: "", effort: "" },
        models,
      ),
    [taskId, models, lang],
  );

  const pickVariant = (fam: ModelFamily, chosen: ModelVariant) => {
    const nextModel = chosen.slug;
    const nextEffort = fam.embeddedEffort ? "" : (chosen.cliEffort ?? "");
    onChange({ model: nextModel, effort: nextEffort });
    setOpen(false);
  };

  const handleSelectAuto = () => {
    if (onSelectAuto) {
      onSelectAuto();
    } else {
      onChange({ model: "", effort: "" });
    }
    setOpen(false);
  };

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next && models.length === 0 && !modelsLoading && !modelsError) {
      void loadModels(bin);
    }
  };

  const isAuto = resolved.source === "auto";
  const resolvedAriaLabel = ariaLabel ?? t("models.picker.ariaLabel");

  const triggerNode =
    variant === "plain" ? (
      <button
        type="button"
        aria-label={resolvedAriaLabel}
        className={cn(
          "inline-flex h-7 max-w-64 shrink-0 items-center gap-1 rounded-lg px-1.5 text-xs text-muted-foreground transition-colors outline-none select-none",
          "hover:bg-foreground/6 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 aria-expanded:bg-foreground/6 aria-expanded:text-foreground",
          "disabled:pointer-events-none disabled:opacity-50",
          triggerClassName,
        )}
      >
        {modelsLoading && <Spinner className="size-3 shrink-0" />}
        <bdi dir="ltr" className="truncate font-medium text-foreground/85">
          {resolved.displayFamily}
        </bdi>
        {resolved.displayEffort && (
          <>
            <span className="opacity-50" aria-hidden="true">
              ·
            </span>
            <span className="shrink-0 font-normal text-muted-foreground">{resolved.displayEffort}</span>
          </>
        )}
        <ChevronDown className="size-3 shrink-0 opacity-60" />
      </button>
    ) : variant === "chip" ? (
      <Chip
        className={cn("max-w-68 gap-1.5 px-2.5 text-xs", triggerClassName)}
        aria-label={resolvedAriaLabel}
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
    ) : (
      <button
        type="button"
        aria-label={resolvedAriaLabel}
        className={cn(
          "flex h-10 w-full items-center justify-between gap-2 rounded-xl border border-input bg-background px-3 text-sm text-foreground transition-colors outline-none",
          "hover:bg-muted/50 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40",
          "disabled:pointer-events-none disabled:opacity-50",
          triggerClassName,
        )}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {modelsLoading ? (
            <Spinner className="size-3.5 shrink-0 text-muted-foreground" />
          ) : isAuto ? (
            <Sparkles className="size-3.5 shrink-0 text-primary" />
          ) : (
            <Cpu className="size-3.5 shrink-0 text-primary/80" />
          )}
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            {isAuto && (
              <span className="shrink-0 rounded-md bg-primary/12 px-1.5 py-0.5 text-[0.6875rem] leading-none font-semibold text-primary">
                {t("models.picker.autoBadge")}
              </span>
            )}
            <bdi dir="ltr" className="truncate text-xs font-semibold text-foreground sm:text-sm">
              {resolved.displayFamily}
            </bdi>
            {resolved.displayEffort && (
              <>
                <span className="text-muted-foreground/50" aria-hidden="true">
                  ·
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">{resolved.displayEffort}</span>
              </>
            )}
          </span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
      </button>
    );

  return (
    <DropdownMenu open={open} onOpenChange={handleOpenChange} modal={modal}>
      {tooltip ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild disabled={disabled}>
              {triggerNode}
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side={side} align={align} collisionPadding={8} className="max-w-xs">
            {tooltip}
          </TooltipContent>
        </Tooltip>
      ) : (
        <DropdownMenuTrigger asChild disabled={disabled}>
          {triggerNode}
        </DropdownMenuTrigger>
      )}

      <DropdownMenuContent
        side={side}
        align={align}
        sideOffset={8}
        collisionPadding={8}
        className="z-[60] w-80 p-1.5 [scrollbar-width:thin]"
        onCloseAutoFocus={onCloseAutoFocus}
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
                  void loadModels(bin);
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
          onSelect={handleSelectAuto}
          className={cn("gap-2.5 rounded-xl px-2.5 py-2", isAuto && "bg-primary/10")}
        >
          <Sparkles className={cn("size-3.5 shrink-0", isAuto ? "text-primary" : "text-muted-foreground")} />
          <span className="min-w-0 flex-1">
            <span className={cn("block text-[0.8125rem] font-medium", isAuto && "font-semibold text-primary")}>
              {autoLabel ?? t("models.picker.autoRecommended")}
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
          <div
            className="mx-1 mb-1.5 rounded-lg bg-destructive/8 px-2.5 py-2 text-[0.6875rem] leading-5 text-destructive"
            dir="auto"
          >
            {modelsError}
          </div>
        )}

        {!families.length && !modelsLoading && !modelsError && (
          <div className="px-2.5 py-2 text-xs text-muted-foreground">{t("models.picker.unavailableHint")}</div>
        )}

        {/* Grouped model families with separate cascading Thinking Effort submenu */}
        <div className="space-y-0.5">
          {families.map((fam) => {
            const isFamilyActive = resolved.familyId === fam.id;
            const defaultClickVariant = defaultEffortVariantForTask(fam, taskId);
            const rowVariant = isFamilyActive
              ? fam.variants.find(
                  (v) =>
                    v.slug === resolved.cliModel &&
                    (!fam.embeddedEffort ? (v.cliEffort ?? "") === (resolved.effortKey ?? "") : true),
                ) ?? pickDefaultVariant(fam, taskId, resolved.effortKey)
              : defaultClickVariant;

            const hasSubmenu = fam.variants.length > 1;

            if (!hasSubmenu) {
              const only = fam.variants[0];
              return (
                <DropdownMenuItem
                  key={fam.id}
                  onSelect={() => pickVariant(fam, only)}
                  className={cn("gap-2 rounded-xl px-2.5 py-2", isFamilyActive && "bg-primary/10")}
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

                <DropdownMenuSubContent sideOffset={20} alignOffset={-6} className="z-[60] min-w-48 p-1.5">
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
                        className={cn("gap-3 rounded-lg px-2.5 py-1.5", variantActive && "bg-primary/10")}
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

        {showSettingsFooter && (
          <>
            <DropdownMenuSeparator className="my-1.5" />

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
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
});
