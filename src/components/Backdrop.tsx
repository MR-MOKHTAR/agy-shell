// Theme registry and document theme attribute synchronization.
// Palettes live in src/index.css under html[data-backdrop="…"] / .dark[data-backdrop="…"].

import { useEffect } from "react";

import { useApp, type BackgroundId } from "@/lib/store";

const VALID_IDS: ReadonlySet<string> = new Set<BackgroundId>([
  "github",
  "dracula",
  "catppuccin",
  "nord",
  "one",
  "neutral",
]);

export function normalizeBackdropId(id?: string): BackgroundId {
  if (id && VALID_IDS.has(id)) return id as BackgroundId;
  return "github";
}

export interface ThemeOption {
  id: BackgroundId;
  titleKey: `backdrop.${BackgroundId}.title`;
  hintKey: `backdrop.${BackgroundId}.hint`;
  /** [bg, accent, accent-2] for dark & light previews */
  swatches: {
    light: [string, string, string];
    dark: [string, string, string];
  };
}

export const BACKGROUNDS: ThemeOption[] = [
  {
    id: "github",
    titleKey: "backdrop.github.title",
    hintKey: "backdrop.github.hint",
    swatches: {
      light: ["#ffffff", "#0969da", "#1f883d"],
      dark: ["#0d1117", "#4493f8", "#3fb950"],
    },
  },
  {
    id: "dracula",
    titleKey: "backdrop.dracula.title",
    hintKey: "backdrop.dracula.hint",
    swatches: {
      light: ["#fffbeb", "#644ac9", "#a3144d"],
      dark: ["#282a36", "#bd93f9", "#ff79c6"],
    },
  },
  {
    id: "catppuccin",
    titleKey: "backdrop.catppuccin.title",
    hintKey: "backdrop.catppuccin.hint",
    swatches: {
      light: ["#eff1f5", "#8839ef", "#1e66f5"],
      dark: ["#1e1e2e", "#cba6f7", "#89b4fa"],
    },
  },
  {
    id: "nord",
    titleKey: "backdrop.nord.title",
    hintKey: "backdrop.nord.hint",
    swatches: {
      light: ["#eceff4", "#466894", "#5e81ac"],
      dark: ["#2e3440", "#88c0d0", "#81a1c1"],
    },
  },
  {
    id: "one",
    titleKey: "backdrop.one.title",
    hintKey: "backdrop.one.hint",
    swatches: {
      light: ["#fafafa", "#245ad6", "#a626a4"],
      dark: ["#282c34", "#61afef", "#c678dd"],
    },
  },
  {
    id: "neutral",
    titleKey: "backdrop.neutral.title",
    hintKey: "backdrop.neutral.hint",
    swatches: {
      light: ["#ffffff", "#18181b", "#71717a"],
      dark: ["#09090b", "#fafafa", "#a1a1aa"],
    },
  },
];

export function Backdrop() {
  const rawId = useApp((s) => s.settings.background);
  const id = normalizeBackdropId(rawId);

  useEffect(() => {
    document.documentElement.dataset.backdrop = id;
  }, [id]);

  return null;
}
