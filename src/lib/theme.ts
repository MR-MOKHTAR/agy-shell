import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { inTauri } from "@/lib/agy";
import { useApp } from "@/lib/store";

const media = () => window.matchMedia("(prefers-color-scheme: dark)");

/** "light" | "dark" after resolving the "system" setting. */
export function useResolvedTheme(): "light" | "dark" {
  const theme = useApp((s) => s.settings.theme);
  const [systemDark, setSystemDark] = useState(() => media().matches);
  useEffect(() => {
    const m = media();
    const on = () => setSystemDark(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return theme === "dark" || (theme === "system" && systemDark) ? "dark" : "light";
}

/** Applies the System / Light / Dark theme and the UI scale to <html>. */
export function useApplyTheme() {
  const resolved = useResolvedTheme();
  const theme = useApp((s) => s.settings.theme);
  const scale = useApp((s) => s.settings.uiScale);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", resolved === "dark");
  }, [resolved]);

  // Keep the native window (title bar on some platforms, scrollbars, menus) in step.
  useEffect(() => {
    if (!inTauri) return;
    getCurrentWindow()
      .setTheme(theme === "system" ? null : theme)
      .catch(() => {
        /* not supported on this platform */
      });
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem("agyshell.theme", theme);
    } catch {
      /* ignore */
    }
  }, [theme]);

  useEffect(() => {
    const pct = Math.min(140, Math.max(85, scale || 100));
    document.documentElement.style.fontSize = `${(16 * pct) / 100}px`;
  }, [scale]);
}
