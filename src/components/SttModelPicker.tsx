import { Chip } from "@/components/app/Chip";
import { ChevronDown, Download, Settings2 } from "lucide-react";
import { memo, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { fa } from "@/lib/rtl";
import { focusInput, updateSttSettings, useApp, activeRun } from "@/lib/store";
import { needsLocalEngine, pickLocalEngine, selectedLocalModel } from "@/lib/stt/local";
import { COHERE_MODELS, GEMINI_MODELS, GROQ_MODELS, LOCAL_ENGINE_LABELS, LOCAL_MODEL_LABELS } from "@/lib/stt/catalog";
import { sttAvailable } from "@/lib/stt/api";
import { setupAction } from "@/lib/stt/setup";
import { useLocalStt } from "@/lib/stt/localStore";
import { cn } from "@/lib/utils";

const AUTO_ENGINE = "__auto__";

/**
 * Composer model picker for audio tasks run by Gemini, Groq, Cohere or the local engine:
 * sits where the agy model picker is, so the model in use is always visible.
 */
export const SttModelPicker = memo(function SttModelPicker() {
  const { t } = useTranslation();
  const stt = useApp((s) => s.settings.stt);
  const busy = useApp((s) => !!activeRun(s));
  const openSettings = useApp((s) => s.openSettings);
  const error = useLocalStt((s) => s.error);
  const catalog = useLocalStt((s) => s.catalog);
  const [open, setOpen] = useState(false);
  const engine = stt.engine;

  // The local list needs the catalog; settings may have just downloaded a model.
  useEffect(() => {
    if (open && engine === "local" && sttAvailable) void useLocalStt.getState().refresh();
  }, [engine, open]);

  if (engine === "agy") return null;

  const geminiChoice = GEMINI_MODELS.find((m) => m.id === stt.geminiModel);
  const installedEngines = catalog?.engines.filter((e) => e.installed) ?? [];
  const selected = catalog && selectedLocalModel(catalog, stt);
  const pickedModel = selected?.installed ? selected : null;
  const localModel = selected?.id;
  const localEngine = catalog ? pickLocalEngine(catalog, stt) : null;

  const label =
    engine === "groq"
      ? (GROQ_MODELS.find((m) => m.id === stt.groqModel)?.label ?? stt.groqModel)
      : engine === "cohere"
        ? (COHERE_MODELS.find((m) => m.id === stt.cohereModel)?.label ?? stt.cohereModel)
        : engine === "gemini"
          ? (geminiChoice?.label ?? t("stt.modelPicker.noneOn"))
          : localModel
            ? (LOCAL_MODEL_LABELS[localModel] ?? localModel)
            : t("stt.modelPicker.noModel");
  const ready = engine === "groq" || engine === "cohere" || (engine === "gemini" ? !!geminiChoice : !!pickedModel);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild disabled={busy}>
        <Chip aria-label={t("stt.modelPicker.aria")} className="max-w-64">
          <bdi dir="ltr" className={cn("truncate font-medium", ready ? "text-foreground" : "text-warning")}>
            {label}
          </bdi>
          <ChevronDown className="size-4" />
        </Chip>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="end"
        sideOffset={8}
        collisionPadding={8}
        className="w-72"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          focusInput();
        }}
      >
        <DropdownMenuLabel>{t(`stt.modelPicker.heading.${engine}`)}</DropdownMenuLabel>

        {engine === "groq" && (
          <DropdownMenuRadioGroup value={stt.groqModel} onValueChange={(v) => updateSttSettings({ groqModel: v })}>
            {GROQ_MODELS.map((m) => (
              <DropdownMenuRadioItem key={m.id} value={m.id} className="flex-col items-start gap-0">
                <bdi dir="ltr">{m.label}</bdi>
                <span className="text-xs text-muted-foreground">{t(`stt.modelPicker.groq.${m.id}` as "stt.modelPicker.groq.whisper-large-v3")}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        )}

        {engine === "cohere" && (
          <DropdownMenuRadioGroup value={stt.cohereModel} onValueChange={(v) => updateSttSettings({ cohereModel: v })}>
            {COHERE_MODELS.map((m) => (
              <DropdownMenuRadioItem key={m.id} value={m.id} className="flex-col items-start gap-0">
                <bdi dir="ltr">{m.label}</bdi>
                <span className="text-xs text-muted-foreground">
                  {t(`stt.modelPicker.cohere.${m.id}` as "stt.modelPicker.cohere.cohere-transcribe-2.0")}
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        )}

        {engine === "gemini" && (
          <>
            <DropdownMenuRadioGroup value={stt.geminiModel} onValueChange={(v) => updateSttSettings({ geminiModel: v })}>
              {GEMINI_MODELS.map((def) => (
                <DropdownMenuRadioItem key={def.id} value={def.id} className="flex-col items-start gap-0">
                  <bdi dir="ltr">{def.label}</bdi>
                  <span className="text-xs text-muted-foreground">
                    {def.api === "live" ? t("stt.gemini.liveNote") : t("stt.gemini.perDay", { n: fa(def.dailyLimit) })}
                  </span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <p className="px-2 pt-1 pb-2 text-xs leading-5 text-muted-foreground">{t("stt.modelPicker.geminiNote")}</p>
          </>
        )}

        {engine === "local" &&
          (!catalog?.supported ? (
            <p className="px-2 py-2 text-xs text-muted-foreground">
              {!sttAvailable ? t("stt.desktopOnly") : error ? t("stt.picker.missing.unavailable") :
                catalog ? t("stt.local.unsupported") : t("stt.local.loading")}
            </p>
          ) : (
            <>
              <DropdownMenuRadioGroup value={localModel ?? ""} onValueChange={(v) => updateSttSettings({ localModel: v, localModelPinned: true })}>
                {catalog.models.map((m) => (
                  <DropdownMenuRadioItem key={m.id} value={m.id}>
                    <bdi dir="ltr">{LOCAL_MODEL_LABELS[m.id] ?? m.id}</bdi>
                    {!m.installed && <Download className="ms-auto size-4" aria-label={t("stt.local.download")} />}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              {installedEngines.length > 1 && !!pickedModel && needsLocalEngine(pickedModel) && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>{t("stt.modelPicker.runsOn")}</DropdownMenuLabel>
                  <DropdownMenuRadioGroup
                    value={installedEngines.some((e) => e.id === stt.localEngine) ? stt.localEngine : AUTO_ENGINE}
                    onValueChange={(v) => updateSttSettings({ localEngine: v === AUTO_ENGINE ? "" : v })}
                  >
                    <DropdownMenuRadioItem value={AUTO_ENGINE} className="flex-col items-start gap-0">
                      <span>{t("stt.local.autoEngine")}</span>
                      {localEngine && (
                        <bdi dir="ltr" className="text-xs text-muted-foreground">
                          {LOCAL_ENGINE_LABELS[installedEngines.find((e) => e.id === localEngine)?.gpu ?? ""] ?? localEngine}
                        </bdi>
                      )}
                    </DropdownMenuRadioItem>
                    {installedEngines.map((e) => (
                      <DropdownMenuRadioItem key={e.id} value={e.id}>
                        <bdi dir="ltr">{LOCAL_ENGINE_LABELS[e.gpu] ?? e.id}</bdi>
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={setupAction("local", "model_missing").onClick}>
                <Download />
                {pickedModel ? t("stt.modelPicker.moreModels") : t("stt.modelPicker.downloadModel")}
              </DropdownMenuItem>
            </>
          ))}

        {engine !== "local" && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => openSettings("stt")}>
              <Settings2 />
              {t("stt.picker.settings")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
});
