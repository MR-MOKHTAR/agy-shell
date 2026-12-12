import type * as React from "react";
import { useTranslation } from "react-i18next";

import { WindowControls } from "@/components/WindowControls";
import { isRtlLang } from "@/i18n";
import { cn } from "@/lib/utils";

/**
 * The window's own title bar (the window has no system frame). The whole bar is a
 * drag region; `start` and `end` follow the UI direction, while the window buttons
 * always stay in the physical top-right corner, as the OS draws them.
 */
export function TitleBar({
  start,
  center,
  end,
  className,
}: {
  start?: React.ReactNode;
  center?: React.ReactNode;
  end?: React.ReactNode;
  className?: string;
}) {
  const { i18n } = useTranslation();
  const uiDir = isRtlLang(i18n.language) ? "rtl" : "ltr";

  return (
    <div
      data-slot="title-bar"
      dir="ltr"
      data-tauri-drag-region
      className={cn("flex h-10 shrink-0 items-center border-b bg-sidebar select-none", className)}
    >
      <div
        dir={uiDir}
        data-tauri-drag-region
        className="flex h-full min-w-0 flex-1 items-center gap-2 px-2"
      >
        <div className="flex shrink-0 items-center gap-1">{start}</div>
        <div data-tauri-drag-region className="flex min-w-0 flex-1 items-center justify-center gap-2">
          {center}
        </div>
        <div className="flex shrink-0 items-center gap-1">{end}</div>
      </div>
      <WindowControls />
    </div>
  );
}
