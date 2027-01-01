import { getCurrentWindow } from "@tauri-apps/api/window"
import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { isRtlLang } from "@/i18n"
import { inTauri } from "@/lib/agy"
import { useApp } from "@/lib/store"
import { cn } from "@/lib/utils"

// The window has no system title bar (`decorations: false`), so the header draws these itself.

function currentWindow() {
  return getCurrentWindow()
}

const BUTTON =
  "grid h-full w-12 place-items-center text-muted-foreground transition-colors duration-150 ease-out outline-none hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground active:bg-accent/70"

export function WindowControls() {
  const { t, i18n } = useTranslation()
  const uiDir: "rtl" | "ltr" = isRtlLang(i18n.language) ? "rtl" : "ltr"
  const closeToTray = useApp((s) => s.settings.closeToTray)
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    if (!inTauri) return
    let alive = true
    let unlisten: (() => void) | undefined
    void (async () => {
      const w = currentWindow()
      const sync = async () => {
        const m = await w.isMaximized()
        if (alive) setMaximized(m)
      }
      await sync()
      const off = await w.onResized(() => void sync())
      if (alive) unlisten = off
      else off()
    })()
    return () => {
      alive = false
      unlisten?.()
    }
  }, [])

  if (!inTauri) return null

  const closeLabel = closeToTray ? t("windowControls.closeToTray") : t("windowControls.close")

  return (
    // physical order like Windows: minimise, maximise, close (close in the top-right corner)
    // window chrome sized and coloured like the OS caption buttons, so it does not use the kit
    // above an open dialog's backdrop, so the window can always be minimised, resized and closed
    <div dir="ltr" data-tauri-drag-region data-window-chrome className="pointer-events-auto relative z-60 flex h-full shrink-0">
      <span aria-hidden className="pointer-events-none ms-1 me-3 h-5 w-px self-center bg-foreground/20" />
      <button // ui-lint-allow: window caption button
        type="button"
        className={BUTTON}
        aria-label={t("windowControls.minimize")}
        onClick={() => void currentWindow().minimize()}
      >
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
          <path d="M0 5.5h10" stroke="currentColor" />
        </svg>
      </button>
      <button // ui-lint-allow: window caption button
        type="button"
        className={BUTTON}
        aria-label={maximized ? t("windowControls.restore") : t("windowControls.maximize")}
        onClick={() => void currentWindow().toggleMaximize()}
      >
        {maximized ? (
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" aria-hidden>
            <rect x="0.5" y="2.5" width="7" height="7" rx="1" />
            <path d="M2.5 2.5v-1a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1" />
          </svg>
        ) : (
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" aria-hidden>
            <rect x="0.5" y="0.5" width="9" height="9" rx="1" />
          </svg>
        )}
      </button>
      <Tooltip>
        <TooltipTrigger asChild>
          <button // ui-lint-allow: window caption button
            type="button"
            className={cn(BUTTON, "hover:bg-destructive hover:text-destructive-foreground focus-visible:bg-destructive focus-visible:text-destructive-foreground")}
            aria-label={closeLabel}
            onClick={() => void currentWindow().close()}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" aria-hidden>
              <path d="M.5.5l9 9m0-9l-9 9" />
            </svg>
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom" align="end" collisionPadding={8} dir={uiDir}>
          {closeLabel}
        </TooltipContent>
      </Tooltip>
    </div>
  )
}
