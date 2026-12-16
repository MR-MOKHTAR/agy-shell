import { AudioLines, ChevronDown, Cpu, Settings2, Sparkles, SquareTerminal, Zap, type LucideIcon } from "lucide-react";
import { memo, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Chip } from "@/components/app/Chip";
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
import { focusInput, updateSttSettings, useApp, activeRun } from "@/lib/store";
import { listKeys, sttAvailable, type KeyList } from "@/lib/stt/api";
import { type SttEngine, STT_ENGINES } from "@/lib/stt/catalog";
import { useLocalStt } from "@/lib/stt/localStore";
import { cn } from "@/lib/utils";

/** What still has to be set up before an engine can run, or null when it can. */
function useMissing(open: boolean): Record<SttEngine, string | null> {
  const catalog = useLocalStt((s) => s.catalog);
  const settingsOpen = useApp((s) => s.settingsOpen);
  const [keys, setKeys] = useState<KeyList | null>(null);
  useEffect(() => {
    if (!sttAvailable) return;
    void listKeys()
      .then(setKeys)
      .catch(() => setKeys(null));
    void useLocalStt.getState().refresh();
    // Settings may have just added a key or a model.
  }, [open, settingsOpen]);
  const local = !catalog
    ? null
    : !catalog.supported
      ? "unsupported"
      : !catalog.engines.some((e) => e.installed)
        ? "engine_missing"
        : !catalog.models.some((m) => m.installed)
          ? "model_missing"
          : null;
  return {
    agy: null,
    gemini: keys && !keys.gemini.length ? "no_keys" : null,
    groq: keys && !keys.groq.length ? "no_keys" : null,
    cohere: keys && !keys.cohere.length ? "no_keys" : null,
    local,
  };
}

/**
 * Each engine has its own icon, so the chip never looks like the Transcribe task chip next
 * to it: agy is a CLI, Gemini Google's model, Groq the fast cloud service, Cohere a speech model,
 * local runs on device.
 */
const ENGINE_ICON: Record<SttEngine, LucideIcon> = {
  agy: SquareTerminal,
  gemini: Sparkles,
  groq: Zap,
  cohere: AudioLines,
  local: Cpu,
};

/** Composer chip for audio tasks: which engine writes the transcript. */
export const SttEnginePicker = memo(function SttEnginePicker() {
  const { t } = useTranslation();
  const engine = useApp((s) => s.settings.stt.engine);
  const busy = useApp((s) => !!activeRun(s));
  const openSettings = useApp((s) => s.openSettings);
  const [open, setOpen] = useState(false);
  const missing = useMissing(open);
  const notReady = !!missing[engine];
  const EngineIcon = ENGINE_ICON[engine];

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild disabled={busy}>
        <Chip aria-label={t("stt.picker.aria")}>
          <EngineIcon className={cn("size-4", notReady ? "text-warning" : "text-primary")} />
          <span className="truncate text-foreground">{t(`stt.engine.short.${engine}`)}</span>
          <ChevronDown className="size-3 opacity-60" />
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
          focusInput();
        }}
      >
        <DropdownMenuLabel className="ps-2 pb-2 text-xs font-normal text-muted-foreground">{t("stt.picker.heading")}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={engine} onValueChange={(v) => updateSttSettings({ engine: v as SttEngine })}>
          {STT_ENGINES.map((e) => {
            const Icon = ENGINE_ICON[e];
            return (
              <DropdownMenuRadioItem key={e} value={e} className="items-start py-2 ps-2">
                <Icon className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="flex min-w-0 flex-1 flex-col items-start gap-1 text-start">
                  <span className="text-sm leading-5 font-medium text-foreground">{t(`stt.picker.title.${e}`)}</span>
                  <span
                    className={cn(
                      "text-xs leading-5",
                      missing[e] ? "text-warning" : "text-muted-foreground",
                    )}
                  >
                    {missing[e] ? t(`stt.picker.missing.${missing[e]}` as "stt.picker.missing.no_keys") : t(`stt.picker.about.${e}`)}
                  </span>
                </span>
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator className="my-2" />
        <DropdownMenuItem onSelect={() => openSettings("stt")} className="py-2 ps-2 text-muted-foreground">
          <Settings2 />
          {t("stt.picker.settings")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
});
