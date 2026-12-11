import { AudioLines, ChevronDown, Settings2 } from "lucide-react";
import { memo, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Chip } from "@/components/Chip";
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
import { focusInput, updateSttSettings, useApp } from "@/lib/store";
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
    local,
  };
}

/** Composer chip for audio tasks: which engine writes the transcript. */
export const SttEnginePicker = memo(function SttEnginePicker() {
  const { t } = useTranslation();
  const engine = useApp((s) => s.settings.stt.engine);
  const busy = useApp((s) => !!s.running);
  const openSettings = useApp((s) => s.openSettings);
  const [open, setOpen] = useState(false);
  const missing = useMissing(open);
  const notReady = !!missing[engine];

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild disabled={busy}>
        <Chip
          className="h-7 rounded-lg px-2 text-xs text-muted-foreground hover:bg-foreground/6 hover:text-foreground aria-expanded:bg-foreground/6 aria-expanded:text-foreground"
          aria-label={t("stt.picker.aria")}
        >
          <AudioLines className={cn("size-3.5", notReady ? "text-amber-500" : "text-primary/90")} />
          <span className="truncate text-foreground/85">{t(`stt.engine.short.${engine}`)}</span>
          <ChevronDown className="size-3 opacity-55" />
        </Chip>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="start"
        sideOffset={8}
        collisionPadding={8}
        className="w-72"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          focusInput();
        }}
      >
        <DropdownMenuLabel>{t("stt.picker.heading")}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={engine} onValueChange={(v) => updateSttSettings({ engine: v as SttEngine })}>
          {STT_ENGINES.map((e) => (
            <DropdownMenuRadioItem key={e} value={e} className="flex-col items-start gap-0">
              <span>{t(`stt.engine.${e}`)}</span>
              <span className={cn("text-xs", missing[e] ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground")}>
                {missing[e] ? t(`stt.picker.missing.${missing[e]}` as "stt.picker.missing.no_keys") : t(`stt.picker.about.${e}`)}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => openSettings("stt")}>
          <Settings2 />
          {t("stt.picker.settings")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
});
