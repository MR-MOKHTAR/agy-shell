import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

import i18n from "@/i18n";

// Match the named spacing tokens in tokens.css so overrides such as h-auto replace h-control.
const twMerge = extendTailwindMerge({
  extend: { theme: { spacing: ["page", "section", "card", "control", "control-sm", "control-lg"] } },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

function numberLocale(): string {
  const lang = i18n.language || "fa";
  if (lang.startsWith("en")) return "en-US";
  if (lang.startsWith("ar")) return "ar-EG";
  return "fa-IR";
}

export const faNum = (n: number) => new Intl.NumberFormat(numberLocale()).format(n);

export function countWords(text: string) {
  const t = text.trim();
  return t ? t.split(/\s+/u).length : 0;
}

export function formatDuration(seconds: number) {
  if (seconds < 60) {
    const rounded = Math.round(seconds * 10) / 10;
    return i18n.t("units.second", { count: rounded, n: faNum(rounded) });
  }
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  const minutes = i18n.t("units.minute", { count: m, n: faNum(m) });
  const secs = i18n.t("units.second", { count: s, n: faNum(s) });
  return i18n.t("units.minutesAndSeconds", { minutes, seconds: secs });
}

export function relativeTime(ts: number) {
  const rtf = new Intl.RelativeTimeFormat(i18n.language || "fa", { numeric: "auto" });
  const diff = (ts - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), "second");
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  return rtf.format(Math.round(diff / 86400), "day");
}

export function basename(p: string) {
  return p.split(/[\\/]/).pop() ?? p;
}
