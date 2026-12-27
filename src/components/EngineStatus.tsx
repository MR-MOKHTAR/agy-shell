import { AlertTriangle, CheckCircle2, Settings2 } from "lucide-react";
import { memo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { AgyStatusChip } from "@/components/AgyStatusChip";
import { ENGINE_ICON } from "@/components/sttEngineIcons";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { useSttSetup, type SttMissing } from "@/hooks/use-stt-setup";
import { isRtlLang } from "@/i18n";
import { quotaPercent, quotaTone } from "@/lib/quota";
import { fa } from "@/lib/rtl";
import { useActiveTask, useApp } from "@/lib/store";
import type { KeyList } from "@/lib/stt/api";
import {
  COHERE_MODELS,
  GEMINI_MODELS,
  GROQ_MODELS,
  LOCAL_ENGINE_LABELS,
  LOCAL_MODEL_LABELS,
  type SttEngine,
  type SttSettings,
} from "@/lib/stt/catalog";
import { needsLocalEngine, pickLocalEngine, pickLocalModel } from "@/lib/stt/local";
import { useLocalStt } from "@/lib/stt/localStore";
import { pacificDay, useSttUsage } from "@/lib/stt/usage";
import { taskUsesAgy } from "@/lib/tasks";
import { cn } from "@/lib/utils";

/**
 * The header's engine status. agy's chip (connection and quota) shows only while the current
 * task runs on agy; an audio task sent to Gemini, Groq, Cohere or the local engine shows that
 * engine's own status instead.
 */
export const EngineStatus = memo(function EngineStatus() {
  const task = useActiveTask();
  const engine = useApp((s) => s.settings.stt.engine);
  const audioElsewhere = task?.input === "audio" && engine !== "agy";
  return audioElsewhere ? <SttEngineChip engine={engine} /> : <AgyStatusChip />;
});

/** Today's Gemini requests for one model across the saved keys, as the app counts them. */
function useGeminiToday(keys: KeyList | null, modelId: string) {
  const usage = useSttUsage();
  const model = GEMINI_MODELS.find((m) => m.id === modelId);
  if (!model || !keys?.gemini.length) return null;
  const sameDay = usage.day === pacificDay();
  const valid = keys.gemini.filter((k) => !usage.invalid[k.id]);
  const limit = model.dailyLimit * valid.length;
  let used = 0;
  for (const k of valid) {
    const pair = `${k.id}|${model.id}`;
    used += sameDay && usage.spent[pair] ? model.dailyLimit : Math.min(model.dailyLimit, sameDay ? (usage.counts[pair] ?? 0) : 0);
  }
  const remaining = limit > 0 ? Math.max(0, (limit - used) / limit) : 0;
  return { used, limit, remaining };
}

function modelLabel(engine: SttEngine, stt: SttSettings, installedLocal: string[]): string | null {
  switch (engine) {
    case "gemini":
      return GEMINI_MODELS.find((m) => m.id === stt.geminiModel)?.label ?? null;
    case "groq":
      return GROQ_MODELS.find((m) => m.id === stt.groqModel)?.label ?? stt.groqModel;
    case "cohere":
      return COHERE_MODELS.find((m) => m.id === stt.cohereModel)?.label ?? stt.cohereModel;
    case "local": {
      const id = installedLocal.includes(stt.localModel) ? stt.localModel : installedLocal[0];
      return id ? (LOCAL_MODEL_LABELS[id] ?? id) : null;
    }
    default:
      return null;
  }
}

/** Status chip for an audio task that Gemini, Groq, Cohere or the local engine transcribes. */
const SttEngineChip = memo(function SttEngineChip({ engine }: { engine: SttEngine }) {
  const { t, i18n } = useTranslation();
  const uiDir: "rtl" | "ltr" = isRtlLang(i18n.language) ? "rtl" : "ltr";
  const [open, setOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  const stt = useApp((s) => s.settings.stt);
  const openSettings = useApp((s) => s.openSettings);
  const task = useActiveTask();
  const catalog = useLocalStt((s) => s.catalog);
  const { keys, missing: allMissing } = useSttSetup(open);
  const agyReady = useAgyStatus((s) => !!s.info?.version && !s.info.error && s.signedIn !== false);

  const Icon = ENGINE_ICON[engine];
  const installedLocal = catalog?.models.filter((m) => m.installed).map((m) => m.id) ?? [];
  const model = modelLabel(engine, stt, installedLocal);
  const missing: SttMissing | "no_model" | null =
    allMissing[engine] ?? (engine === "gemini" && !model ? "no_model" : null);
  const gemini = useGeminiToday(engine === "gemini" ? keys : null, stt.geminiModel);
  const tone = gemini ? quotaTone(gemini.remaining) : "normal";
  const keyCount = engine === "gemini" || engine === "groq" || engine === "cohere" ? keys?.[engine].length : undefined;
  const localModel = engine === "local" && catalog ? pickLocalModel(catalog, stt) : null;
  const localEngine =
    localModel && !needsLocalEngine(localModel)
      ? "cpu"
      : engine === "local" && catalog
        ? pickLocalEngine(catalog, stt)
        : null;
  const autoCorrect = !!task?.autoCorrect && taskUsesAgy(task, stt.engine);

  const missingText = missing
    ? missing === "no_model"
      ? t("stt.modelPicker.noneOn")
      : t(`stt.picker.missing.${missing}` as "stt.picker.missing.no_keys")
    : null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            {/* ui-lint-allow: status trigger that takes the engine's state and daily-usage tone */}
            <button
              type="button"
              dir={uiDir}
              aria-label={t("engineStatus.stt.aria", { engine: t(`stt.engine.short.${engine}`) })}
              className={cn(
                "inline-flex h-control-sm items-center justify-center gap-2 rounded-md px-2 text-xs font-medium transition-colors duration-150 ease-out outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:opacity-80",
                missing
                  ? "bg-warning/10 text-warning hover:bg-warning/15"
                  : tone === "exhausted"
                    ? "bg-destructive/10 text-destructive hover:bg-destructive/15"
                    : tone === "warning"
                      ? "bg-warning/10 text-warning hover:bg-warning/15"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              <Icon className={cn("size-4 shrink-0", !missing && tone === "normal" && "text-primary")} />
              <span>{t(`stt.engine.short.${engine}`)}</span>
              {!missing && gemini && (
                <span className="tabular-nums">
                  {tone === "exhausted" ? t("quota.exhausted") : t("common.percent", { value: fa(quotaPercent(gemini.remaining)) })}
                </span>
              )}
              {missing && <AlertTriangle className="size-4 shrink-0" />}
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent
          side="bottom"
          align="start"
          collisionPadding={8}
          dir={uiDir}
          className="max-w-xs flex-col items-start gap-1 whitespace-pre-line"
        >
          <span className="font-semibold">{t(`stt.engine.${engine}`)}</span>
          {missingText ? (
            <span className="opacity-90">{missingText}</span>
          ) : (
            <>
              {model && (
                <bdi dir="ltr" className="opacity-90">
                  {model}
                </bdi>
              )}
              {gemini && (
                <span className="opacity-85">
                  {t("engineStatus.stt.usageToday", { used: fa(gemini.used), limit: fa(gemini.limit) })}
                </span>
              )}
            </>
          )}
        </TooltipContent>
      </Tooltip>

      <PopoverContent
        ref={contentRef}
        tabIndex={-1}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          contentRef.current?.focus({ preventScroll: true });
        }}
        side="bottom"
        align="start"
        sideOffset={8}
        collisionPadding={8}
        dir={uiDir}
        className="w-80 gap-3 p-3"
      >
        {/* Header */}
        <div className="flex min-w-0 items-start gap-2">
          <Icon className="mt-1 size-4 shrink-0 text-primary" aria-hidden />
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-sm font-semibold text-foreground">{t(`stt.engine.${engine}`)}</span>
            <span className="text-xs text-muted-foreground">{t(`stt.picker.about.${engine}`)}</span>
          </div>
        </div>

        {/* Body */}
        {missingText ? (
          <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs leading-5 text-foreground">
            <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden />
            <span>{missingText}</span>
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-xs text-foreground">
            <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden />
            <span>{t("engineStatus.stt.ready")}</span>
          </div>
        )}

        <div className="flex flex-col gap-2 text-xs">
          {model && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">{t("engineStatus.stt.model")}</span>
              <bdi dir="ltr" className="truncate font-medium text-foreground">
                {model}
              </bdi>
            </div>
          )}
          {localEngine && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">{t("engineStatus.stt.device")}</span>
              <bdi dir="ltr" className="truncate font-medium text-foreground">
                {LOCAL_ENGINE_LABELS[localEngine] ?? localEngine}
              </bdi>
            </div>
          )}
          {keyCount !== undefined && keyCount > 0 && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">{t("engineStatus.stt.keys")}</span>
              <span className="font-medium text-foreground tabular-nums">{fa(keyCount)}</span>
            </div>
          )}
          {gemini && (
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{t("engineStatus.stt.today")}</span>
                <span
                  className={cn(
                    "font-medium tabular-nums",
                    tone === "normal" && "text-foreground",
                    tone === "warning" && "text-warning",
                    tone === "exhausted" && "text-destructive",
                  )}
                >
                  {t("engineStatus.stt.usageToday", { used: fa(gemini.used), limit: fa(gemini.limit) })}
                </span>
              </div>
              <Progress
                value={Math.round(gemini.remaining * 100)}
                tone={tone === "exhausted" ? "destructive" : tone === "warning" ? "warning" : "primary"}
                aria-label={t("engineStatus.stt.today")}
              />
              <span className="text-muted-foreground">
                {tone === "exhausted" ? t("engineStatus.stt.allSpent") : t("engineStatus.stt.usageReset")}
              </span>
            </div>
          )}
          {autoCorrect && (
            <div
              className={cn(
                "flex items-start gap-2 leading-5",
                agyReady ? "text-muted-foreground" : "text-warning",
              )}
            >
              {!agyReady && <AlertTriangle className="mt-1 size-3 shrink-0" aria-hidden />}
              <span>
                <Trans
                  i18nKey={agyReady ? "engineStatus.stt.autoCorrect" : "engineStatus.stt.autoCorrectAgyMissing"}
                  components={{ agy: <bdi dir="ltr" /> }}
                />
              </span>
            </div>
          )}
        </div>

        {/* Footer */}
        <Separator />
        <div className="flex items-center justify-start">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setOpen(false);
              openSettings("stt");
            }}
          >
            <Settings2 data-icon="inline-start" />
            {t("stt.picker.settings")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
});
