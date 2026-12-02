import { useEffect } from "react"

import i18n from "@/i18n"

declare global {
  interface Window {
    __agySplashStart?: number
  }
}

// long enough that a fast start doesn't flash the splash, short enough not to keep anyone waiting
const MIN_SPLASH_MS = 450
const FALLBACK_REMOVE_MS = 550

/** Fades out the `#agyshell-splash` drawn by index.html. Returns a cleanup that cancels it. */
export function hideSplash(): () => void {
  const el = document.getElementById("agyshell-splash")
  if (!el) return () => {}
  el.setAttribute("aria-label", i18n.t("common.loadingApp"))

  let cancelled = false
  let removed = false
  let raf1 = 0
  let raf2 = 0
  let rafRemove = 0
  let tFallback: ReturnType<typeof setTimeout> | undefined

  const removeNow = () => {
    if (cancelled || removed) return
    removed = true
    el.removeEventListener("transitionend", onTransitionEnd)
    if (tFallback !== undefined) clearTimeout(tFallback)
    el.remove()
  }

  const onTransitionEnd = (e: TransitionEvent) => {
    if (e.target !== el || e.propertyName !== "opacity") return
    el.removeEventListener("transitionend", onTransitionEnd)
    // wait one frame after opacity reaches 0 so the final frame composites cleanly before removal
    rafRemove = requestAnimationFrame(removeNow)
  }

  const startFade = () => {
    if (cancelled || removed) return
    // wait two animation frames so the underlying app (including header) paints before uncovering
    raf1 = requestAnimationFrame(() => {
      if (cancelled || removed) return
      raf2 = requestAnimationFrame(() => {
        if (cancelled || removed) return
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
        if (reduced) {
          removeNow()
          return
        }
        el.addEventListener("transitionend", onTransitionEnd)
        el.classList.add("splash-exit")
        tFallback = setTimeout(removeNow, FALLBACK_REMOVE_MS)
      })
    })
  }

  const elapsed = Date.now() - (window.__agySplashStart ?? Date.now())
  const wait = Math.max(0, MIN_SPLASH_MS - elapsed)
  const tExit = setTimeout(startFade, wait)

  return () => {
    cancelled = true
    clearTimeout(tExit)
    if (tFallback !== undefined) clearTimeout(tFallback)
    cancelAnimationFrame(raf1)
    cancelAnimationFrame(raf2)
    cancelAnimationFrame(rafRemove)
    el.removeEventListener("transitionend", onTransitionEnd)
  }
}

export function SplashScreen({ ready }: { ready: boolean }) {
  useEffect(() => (ready ? hideSplash() : undefined), [ready])
  return null
}
