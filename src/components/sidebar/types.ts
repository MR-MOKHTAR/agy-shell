import type { GroupColor } from "@/lib/store";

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
