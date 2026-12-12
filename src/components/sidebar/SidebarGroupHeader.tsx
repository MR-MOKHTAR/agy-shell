import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

import { Chip } from "@/components/app/Chip";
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
    <div className="group/sec flex h-control-sm items-center gap-1 px-2">
      <Chip
        onClick={onToggle}
        aria-expanded={!collapsed}
        className="min-w-0 flex-1 justify-start px-0 text-start text-xs hover:bg-transparent active:bg-transparent aria-expanded:bg-transparent aria-expanded:text-muted-foreground"
      >
        {leading}
        <span className="truncate leading-normal">{label}</span>
        <ChevronDown
          className={cn(
            "size-3 shrink-0 opacity-0 transition-colors group-hover/sec:opacity-100 group-focus-within/sec:opacity-100",
            collapsed && (isRtl ? "rotate-90" : "-rotate-90"),
          )}
        />
      </Chip>
      {trailing}
    </div>
  );
}
