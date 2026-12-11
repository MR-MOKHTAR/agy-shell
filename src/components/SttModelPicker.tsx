import { ChevronDown, Download, Settings2 } from "lucide-react";
import { memo, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { fa } from "@/lib/rtl";
import { focusInput, updateSttSettings, useApp } from "@/lib/store";
import { pickLocalEngine } from "@/lib/stt/local";
import { GEMINI_LIVE_MODEL, GEMINI_MODELS, GROQ_MODELS, LOCAL_ENGINE_LABELS, LOCAL_MODEL_LABELS } from "@/lib/stt/catalog";
import { useLocalStt } from "@/lib/stt/localStore";
import { cn } from "@/lib/utils";

const AUTO_ENGINE = "__auto__";

/**
 * Composer model picker for audio tasks run by Gemini, Groq or the local engine:
 * sits where the agy model picker is, so the model in use is always visible.
 */
export const SttModelPicker = memo(function SttModelPicker() {
  const { t } = useTranslation();
  const stt = useApp((s) => s.settings.stt);
  const busy = useApp((s) => !!s.running);
  const openSettings = useApp((s) => s.openSettings);
  const settingsOpen = useApp((s) => s.settingsOpen);
  const catalog = useLocalStt((s) => s.catalog);
  const [open, setOpen] = useState(false);
  const engine = stt.engine;

  // The local list needs the catalog; settings may have just downloaded a model.
  useEffect(() => {
    if (engine === "local") void useLocalStt.getState().refresh();
  }, [engine, open, settingsOpen]);

  if (engine === "agy") return null;

  // Gemini walks the enabled models top to bottom, so the first enabled one is "the" model.
  const geminiFirst = stt.geminiModels.find((p) => p.enabled)?.id;
  const installedModels = catalog?.models.filter((m) => m.installed) ?? [];
  const installedEngines = catalog?.engines.filter((e) => e.installed) ?? [];
  const localModel = (installedModels.find((m) => m.id === stt.localModel) ?? installedModels[0])?.id;
  const localEngine = catalog ? pickLocalEngine(catalog, stt) : null;

  const label =
    engine === "groq"
      ? (GROQ_MODELS.find((m) => m.id === stt.groqModel)?.label ?? stt.groqModel)
      : engine === "gemini"
        ? (GEMINI_MODELS.find((m) => m.id === geminiFirst)?.label ?? t("stt.modelPicker.noneOn"))
        : localModel
          ? (LOCAL_MODEL_LABELS[localModel] ?? localModel)
          : t("stt.modelPicker.noModel");
  const ready = engine === "groq" || (engine === "gemini" ? !!geminiFirst : !!localModel);

  /** Picking a Gemini model makes it the first one tried (and turns it on); the rest keep their order. */
  const pickGemini = (id: string) => {
    const rest = stt.geminiModels.filter((p) => p.id !== id);
    updateSttSettings({ geminiModels: [{ id, enabled: true }, ...rest] });
  };

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild disabled={busy}>
        <button
          type="button"
          aria-label={t("stt.modelPicker.aria")}
          className={cn(
            "inline-flex h-7 max-w-64 shrink-0 items-center gap-1 rounded-lg px-1.5 text-xs text-muted-foreground transition-colors outline-none select-none",
            "hover:bg-foreground/6 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 aria-expanded:bg-foreground/6 aria-expanded:text-foreground",
            "disabled:pointer-events-none disabled:opacity-50",
          )}
        >
          <bdi dir="ltr" className={cn("truncate font-medium", ready ? "text-foreground/85" : "text-amber-600 dark:text-amber-400")}>
            {label}
          </bdi>
          <ChevronDown className="size-3 shrink-0 opacity-60" />
        </button>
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

        {engine === "gemini" && (
          <>
            <DropdownMenuRadioGroup value={geminiFirst ?? ""} onValueChange={pickGemini}>
              {stt.geminiModels.map((p) => {
                const def = GEMINI_MODELS.find((m) => m.id === p.id);
                if (!def) return null;
                return (
                  <DropdownMenuRadioItem key={p.id} value={p.id} className="flex-col items-start gap-0">
                    <bdi dir="ltr" className={cn(!p.enabled && "text-muted-foreground")}>
                      {def.label}
                    </bdi>
                    <span className="text-xs text-muted-foreground">
                      {p.enabled
                        ? t("stt.gemini.perDay", { n: fa(def.dailyLimit) })
                        : t("stt.modelPicker.geminiOff")}
                    </span>
                  </DropdownMenuRadioItem>
                );
              })}
            </DropdownMenuRadioGroup>
            <p className="px-2 pt-1 pb-1.5 text-xs leading-5 text-muted-foreground">{t("stt.modelPicker.geminiNote")}</p>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem
              checked={stt.liveRecording}
              onCheckedChange={(v) => updateSttSettings({ liveRecording: !!v })}
              onSelect={(e) => e.preventDefault()}
              className="flex-col items-start gap-0"
            >
              <span>{t("stt.record.liveToggle")}</span>
              <span className="text-xs text-muted-foreground">
                <bdi dir="ltr">{GEMINI_LIVE_MODEL.label}</bdi> · {t("stt.record.liveToggleHint")}
              </span>
            </DropdownMenuCheckboxItem>
          </>
        )}

        {engine === "local" &&
          (!catalog ? (
            <p className="px-2 py-1.5 text-xs text-muted-foreground">{t("stt.local.loading")}</p>
          ) : !installedModels.length ? (
            <DropdownMenuItem onSelect={() => openSettings("stt")}>
              <Download />
              {t("stt.modelPicker.downloadModel")}
            </DropdownMenuItem>
          ) : (
            <>
              <DropdownMenuRadioGroup value={localModel ?? ""} onValueChange={(v) => updateSttSettings({ localModel: v })}>
                {installedModels.map((m) => (
                  <DropdownMenuRadioItem key={m.id} value={m.id}>
                    <bdi dir="ltr">{LOCAL_MODEL_LABELS[m.id] ?? m.id}</bdi>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
              {installedEngines.length > 1 && (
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
              <DropdownMenuItem onSelect={() => openSettings("stt")}>
                <Download />
                {t("stt.modelPicker.moreModels")}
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
