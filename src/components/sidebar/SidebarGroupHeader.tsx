import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function SidebarGroupHeader({
  label,
  collapsed,
  isRtl,
  leading,
  trailing,
  onToggle,
}: {
  label: string;
  collapsed: boolean;
  isRtl: boolean;
  leading?: ReactNode;
  trailing?: ReactNode;
  onToggle: () => void;
}) {
  return (
    <div className="group/sec flex h-7 items-center gap-1 px-2">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={!collapsed}
        className="flex min-w-0 flex-1 items-center gap-2 text-start text-xs font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:text-foreground"
      >
        {leading}
        <span className="truncate leading-normal">{label}</span>
        <ChevronDown
          className={cn(
            "size-3 shrink-0 opacity-0 transition-colors group-hover/sec:opacity-100 group-focus-within/sec:opacity-100",
            collapsed && (isRtl ? "rotate-90" : "-rotate-90"),
          )}
        />
      </button>
      {trailing}
    </div>
  );
}
