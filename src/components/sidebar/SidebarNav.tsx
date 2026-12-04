import { FolderSync, SquarePen } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";

import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { compactCount, type SidebarNavItem, type SidebarSection } from "./types";

function MiniProgressRing({ percent, reducedMotion }: { percent: number; reducedMotion: boolean | null }) {
  const r = 5;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(8, Math.min(100, percent));
  const offset = c * (1 - clamped / 100);

  return (
    <span className="relative grid size-3.5 shrink-0 place-items-center" aria-hidden>
      <svg viewBox="0 0 14 14" className={cn("size-3.5 -rotate-90", !reducedMotion && "animate-pulse")}>
        <circle cx="7" cy="7" r={r} fill="none" strokeWidth="1.75" className="stroke-primary/25" />
        <circle
          cx="7"
          cy="7"
          r={r}
          fill="none"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          className="stroke-primary transition-[stroke-dashoffset] duration-300"
        />
      </svg>
    </span>
  );
}

export function SidebarNav({
  activeSection,
  items,
  tooltipSide,
  onPrimaryAction,
  onNavigate,
}: {
  activeSection: SidebarSection;
  items: SidebarNavItem[];
  tooltipSide: "left" | "right";
  onPrimaryAction: () => void;
  onNavigate: (section: SidebarSection) => void;
}) {
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();

  const isChats = activeSection === "chats";
  const PrimaryIcon = isChats ? SquarePen : FolderSync;
  const primaryLabel = isChats ? t("sidebar.newChat") : t("sidebar.newBatch");
  const primaryShortcut = isChats ? "Ctrl+N" : "Ctrl+Shift+B";

  return (
    <div className="shrink-0 px-3 pt-1">
      {/* Calm context-aware primary action button */}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={onPrimaryAction}
            className="flex h-9 w-full items-center gap-3 rounded-[0.5rem] border border-border/80 bg-foreground/[0.03] px-2.5 text-sm font-medium text-foreground transition-colors outline-none hover:border-border hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <PrimaryIcon className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate text-start leading-normal">{primaryLabel}</span>
          </button>
        </TooltipTrigger>
        <TooltipContent side={tooltipSide}>
          {primaryLabel} <Kbd dir="ltr">{primaryShortcut}</Kbd>
        </TooltipContent>
      </Tooltip>

      {/* Vertical 3-row navigation list */}
      <div
        role="tablist"
        aria-label={t("sidebar.sectionsAria")}
        className="mt-3 flex flex-col gap-0.5"
      >
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onNavigate(item.id)}
              className={cn(
                "flex h-9 w-full items-center gap-3 rounded-[0.5rem] px-2.5 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                isActive
                  ? "bg-accent font-medium text-accent-foreground"
                  : "font-normal text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
              )}
            >
              <Icon className={cn("size-4 shrink-0", isActive ? "text-foreground" : "text-muted-foreground")} />
              <span className="min-w-0 flex-1 truncate text-start leading-normal">{item.label}</span>
              {(item.running || item.count > 0) && (
                <span className="flex shrink-0 items-center gap-2">
                  {item.running && (
                    <MiniProgressRing percent={item.runningPercent ?? 0} reducedMotion={reducedMotion} />
                  )}
                  {item.count > 0 && (
                    <span className="text-xs font-normal text-muted-foreground tabular-nums">
                      {compactCount(item.count)}
                    </span>
                  )}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
