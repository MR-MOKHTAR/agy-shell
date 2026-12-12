import type { GroupColor } from "@/lib/store";

export const GROUP_COLORS: { id: GroupColor; dot: string; labelKey: `sidebar.colors.${GroupColor}` }[] = [
  { id: "indigo", dot: "bg-tag-indigo", labelKey: "sidebar.colors.indigo" },
  { id: "emerald", dot: "bg-tag-emerald", labelKey: "sidebar.colors.emerald" },
  { id: "amber", dot: "bg-tag-amber", labelKey: "sidebar.colors.amber" },
  { id: "rose", dot: "bg-tag-rose", labelKey: "sidebar.colors.rose" },
  { id: "sky", dot: "bg-tag-sky", labelKey: "sidebar.colors.sky" },
  { id: "violet", dot: "bg-tag-violet", labelKey: "sidebar.colors.violet" },
];

export function colorMeta(color?: string) {
  return GROUP_COLORS.find((c) => c.id === color) ?? GROUP_COLORS[0];
}
