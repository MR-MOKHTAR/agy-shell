import type { LucideIcon } from "lucide-react";

import { fa } from "@/lib/rtl";
import type { GroupColor, MainView } from "@/lib/store";

export type SidebarSection = "chats" | "batch" | "library";

export interface SidebarNavItem {
  id: SidebarSection;
  label: string;
  icon: LucideIcon;
  count: number;
  shortcut?: string;
  running?: boolean;
  runningPercent?: number;
}

export function sectionOfMainView(mainView: MainView): SidebarSection {
  if (mainView === "batch-home" || mainView === "batch-new" || mainView === "job") return "batch";
  if (mainView === "library") return "library";
  return "chats";
}

export function compactCount(n: number): string {
  return n > 99 ? fa("99+") : fa(n);
}

export const GROUP_COLORS: { id: GroupColor; dot: string; labelKey: `sidebar.colors.${GroupColor}` }[] = [
  { id: "indigo", dot: "bg-indigo-500", labelKey: "sidebar.colors.indigo" },
  { id: "emerald", dot: "bg-emerald-500", labelKey: "sidebar.colors.emerald" },
  { id: "amber", dot: "bg-amber-500", labelKey: "sidebar.colors.amber" },
  { id: "rose", dot: "bg-rose-500", labelKey: "sidebar.colors.rose" },
  { id: "sky", dot: "bg-sky-500", labelKey: "sidebar.colors.sky" },
  { id: "violet", dot: "bg-violet-500", labelKey: "sidebar.colors.violet" },
];

export function colorMeta(color?: string) {
  return GROUP_COLORS.find((c) => c.id === color) ?? GROUP_COLORS[0];
}
