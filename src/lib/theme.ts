import { useEffect, useState } from "react";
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

/** Applies the colour theme and UI scale to <html> (matching Paik). */
export function useApplyTheme() {
  const resolved = useResolvedTheme();
  const theme = useApp((s) => s.settings.theme);
  const scale = useApp((s) => s.settings.uiScale);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", resolved === "dark");
    document.documentElement.style.colorScheme = resolved;
  }, [resolved]);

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
