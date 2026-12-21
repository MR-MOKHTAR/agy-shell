import { ChevronDown, Settings2 } from "lucide-react";
import { memo, useState } from "react";
import { useTranslation } from "react-i18next";

import { Chip } from "@/components/app/Chip";
import { ENGINE_ICON } from "@/components/sttEngineIcons";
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
import { useSttSetup } from "@/hooks/use-stt-setup";
import { focusInput, updateSttSettings, useApp, activeRun } from "@/lib/store";
import { type SttEngine, STT_ENGINES } from "@/lib/stt/catalog";
import { cn } from "@/lib/utils";

/** Composer chip for audio tasks: which engine writes the transcript. */
export const SttEnginePicker = memo(function SttEnginePicker() {
  const { t } = useTranslation();
  const engine = useApp((s) => s.settings.stt.engine);
  const busy = useApp((s) => !!activeRun(s));
  const openSettings = useApp((s) => s.openSettings);
  const [open, setOpen] = useState(false);
  const { missing } = useSttSetup(open);
  const notReady = !!missing[engine];
  const EngineIcon = ENGINE_ICON[engine];

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild disabled={busy}>
        <Chip aria-label={t("stt.picker.aria")}>
          <EngineIcon className={cn("size-4", notReady ? "text-warning" : "text-primary")} />
          <span className="truncate text-foreground">{t(`stt.engine.short.${engine}`)}</span>
          <ChevronDown className="size-4" />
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
