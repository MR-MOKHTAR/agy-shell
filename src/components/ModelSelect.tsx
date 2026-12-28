import { IconButton } from "@/components/app/IconButton";
import { Check, ChevronDown, Cpu, Info, RefreshCw, SlidersHorizontal, Sparkles } from "lucide-react";
import { memo, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { Chip } from "@/components/app/Chip";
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
import { findQuotaGroupForModel, groupRemaining } from "@/lib/quota";
import { agyErrorMessage } from "@/lib/agyErrors";

export interface ModelValue {
  model: string;
  effort: string;
}

export interface ModelSelectProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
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
 * Controlled cascading model & thinking-effort selector used by `ModelPicker` in the composer.
 */
export const ModelSelect = memo(function ModelSelect({
  open: controlledOpen,
  onOpenChange,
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
  const quota = useAgyStatus((s) => s.apiKeyMode || s.quotaError ? null : s.quota);
  const modelsLoading = useAgyStatus((s) => s.modelsLoading);
  const modelsError = useAgyStatus((s) => s.modelsError);
  const loadModels = useAgyStatus((s) => s.loadModels);

  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  const setOpen = onOpenChange ?? setLocalOpen;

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
      <Chip aria-label={resolvedAriaLabel} className={cn("max-w-64", triggerClassName)}>
        {modelsLoading && <Spinner className="size-3 shrink-0" />}
        <bdi dir="ltr" className="flex min-w-0 items-center gap-2">
          <span className="truncate text-foreground">{resolved.displayFamily}</span>
          {resolved.displayEffort && (
            <>
              <span aria-hidden="true">·</span>
              <span className="shrink-0 font-normal">{resolved.displayEffort}</span>
            </>
          )}
        </bdi>
        <ChevronDown className="size-4" />
      </Chip>
    ) : variant === "chip" ? (
      <Chip
        className={cn("max-w-68", triggerClassName)}
        aria-label={resolvedAriaLabel}
      >
        {modelsLoading ? (
          <Spinner className="size-4 shrink-0 text-muted-foreground" />
        ) : isAuto ? (
          <Sparkles className="size-4 shrink-0 text-primary" />
        ) : (
          <Cpu className="size-4 shrink-0 text-muted-foreground" />
        )}
        <bdi dir="ltr" className="truncate font-medium text-foreground">
          {resolved.displayFamily}
        </bdi>
        {resolved.displayEffort && (
          <span className="shrink-0 font-normal text-muted-foreground">{resolved.displayEffort}</span>
        )}
        <ChevronDown className="size-4" />
      </Chip>
    ) : (
      // ui-lint-allow: a form-field trigger styled like the kit SelectTrigger, for a dropdown menu
      <button
        type="button"
        aria-label={resolvedAriaLabel}
        className={cn(
          "flex h-control w-full items-center justify-between gap-2 rounded-lg border border-input bg-background px-3 text-sm text-foreground transition-colors duration-150 ease-out outline-none",
          "hover:border-ring/60 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 aria-expanded:border-ring",
          "disabled:pointer-events-none disabled:opacity-50",
          triggerClassName,
        )}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          {modelsLoading ? (
            <Spinner className="size-4 shrink-0 text-muted-foreground" />
          ) : isAuto ? (
            <Sparkles className="size-4 shrink-0 text-primary" />
          ) : (
            <Cpu className="size-4 shrink-0 text-muted-foreground" />
          )}
          <span className="flex min-w-0 items-center gap-2 truncate">
            {isAuto && (
              <span className="shrink-0 inline-flex h-5 items-center rounded-md bg-primary/10 px-2 text-xs leading-none font-medium text-primary">
                {t("models.picker.autoBadge")}
              </span>
            )}
            <bdi dir="ltr" className="truncate text-sm font-medium text-foreground">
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
        className="z-60 w-80 p-2 scrollbar-thin"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-2 pt-1 pb-2">
          <span className="text-xs font-semibold text-muted-foreground">{t("models.picker.heading")}</span>
          <IconButton
            label={t("models.picker.refresh")}
            side="top"
            size="icon-sm"
            disabled={modelsLoading}
            onClick={(e) => {
              e.stopPropagation();
              void loadModels(bin);
            }}
            className="size-6 text-muted-foreground"
          >
            <RefreshCw className={cn(modelsLoading && "animate-spin")} />
          </IconButton>
        </div>

        {/* Smart per-task Auto option */}
        <DropdownMenuItem
          onSelect={handleSelectAuto}
          className={cn("gap-2 rounded-lg px-2 py-2", isAuto && "bg-primary/10")}
        >
          <Sparkles className={cn("size-4 shrink-0", isAuto ? "text-primary" : "text-muted-foreground")} />
          <span className="min-w-0 flex-1">
            <span className={cn("block text-sm font-medium", isAuto && "font-semibold text-primary")}>
              {autoLabel ?? t("models.picker.autoRecommended")}
            </span>
            <bdi dir="ltr" className="mt-1 flex w-fit max-w-full items-center gap-2 text-xs text-muted-foreground">
              <span className="truncate">{autoPreview.displayFamily}</span>
              {autoPreview.displayEffort && (
                <>
                  <span>·</span>
                  <span>{autoPreview.displayEffort}</span>
                </>
              )}
            </bdi>
          </span>
          {isAuto && <Check className="size-4 shrink-0 text-primary" />}
        </DropdownMenuItem>

        <DropdownMenuSeparator className="my-2" />

        {modelsError && (
          <div
            className="mx-1 mb-2 rounded-lg bg-destructive/10 px-2 py-2 text-xs leading-5 text-destructive"
            dir="auto"
          >
            {agyErrorMessage(modelsError)}
          </div>
        )}

        {!families.length && !modelsLoading && !modelsError && (
          <div className="px-2 py-2 text-xs text-muted-foreground">{t("models.picker.unavailableHint")}</div>
        )}

        {/* Grouped model families with separate cascading Thinking Effort submenu */}
        <div className="space-y-1">
          {families.map((fam) => {
            const isFamilyActive = !isAuto && resolved.familyId === fam.id;
            const defaultClickVariant = defaultEffortVariantForTask(fam, taskId);
            const rowVariant = isFamilyActive
              ? fam.variants.find(
                  (v) =>
                    v.slug === resolved.cliModel &&
                    (!fam.embeddedEffort ? (v.cliEffort ?? "") === (resolved.effortKey ?? "") : true),
                ) ?? pickDefaultVariant(fam, taskId, resolved.effortKey)
              : defaultClickVariant;

            const group = findQuotaGroupForModel(quota, fam.name);
            const exhausted = group && groupRemaining(group).remaining === 0 && (
              <span className="shrink-0 text-xs text-warning">{t("quota.exhausted")}</span>
            );
            const hasSubmenu = fam.variants.length > 1;

            if (!hasSubmenu) {
              const only = fam.variants[0];
              return (
                <DropdownMenuItem
                  key={fam.id}
                  onSelect={() => pickVariant(fam, only)}
                  className={cn("gap-2 rounded-lg px-2 py-2", isFamilyActive && "bg-primary/10")}
                >
                  <bdi
                    dir="ltr"
                    className={cn(
                      "truncate text-sm",
                      isFamilyActive ? "font-semibold text-foreground" : "font-medium text-foreground",
                    )}
                  >
                    {fam.name}
                  </bdi>
                  {exhausted}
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
                    "gap-2 rounded-lg px-2 py-2 text-sm",
                    isFamilyActive && "bg-primary/10",
                  )}
                >
                  <span className="flex min-w-0 flex-1 items-baseline gap-2">
                    <bdi
                      dir="ltr"
                      className={cn(
                        "truncate",
                        isFamilyActive ? "font-semibold text-foreground" : "font-medium text-foreground",
                      )}
                    >
                      {fam.name}
                    </bdi>
                    {exhausted || <span className="shrink-0 text-xs text-muted-foreground">{rowVariant.labelFa}</span>}
                  </span>
                  {isFamilyActive && <Check className="size-4 shrink-0 text-primary" />}
                </DropdownMenuSubTrigger>

                <DropdownMenuSubContent sideOffset={20} alignOffset={-6} className="z-60 min-w-48 p-2">
                  <div className="flex items-center justify-between gap-2 px-2 pt-1 pb-2">
                    <span className="text-xs font-semibold text-muted-foreground">
                      {fam.isEffortGroup ? t("models.picker.thinkingEffort") : t("models.picker.variant")}
                    </span>
                    {fam.isEffortGroup && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="cursor-help text-muted-foreground hover:text-foreground">
                            <Info className="size-4" />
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
                        className={cn("gap-3 rounded-lg px-2 py-2", variantActive && "bg-primary/10")}
                      >
                        <span className="flex min-w-0 flex-1 items-baseline gap-2">
                          <span
                            className={cn(
                              "text-sm",
                              variantActive ? "font-semibold text-primary" : "font-medium text-foreground",
                            )}
                          >
                            {v.labelFa}
                          </span>
                          {fam.isEffortGroup && v.labelFa !== v.labelEn && (
                            <bdi dir="ltr" className="text-xs text-muted-foreground">
                              {v.labelEn}
                            </bdi>
                          )}
                        </span>
                        {variantActive && <Check className="size-4 shrink-0 text-primary" />}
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
            <DropdownMenuSeparator className="my-2" />

            <DropdownMenuItem
              onSelect={() => {
                setOpen(false);
                openSettings("model");
              }}
              className="gap-2 rounded-lg px-2 py-2 text-xs text-muted-foreground"
            >
              <SlidersHorizontal className="size-4" />
              <span className="truncate">{t("models.picker.settingsAndCustom")}</span>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
});
