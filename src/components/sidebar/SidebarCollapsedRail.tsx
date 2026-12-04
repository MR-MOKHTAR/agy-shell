import { FolderSync, PanelLeftOpen, PanelRightOpen, SquarePen } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";

import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Job } from "@/lib/jobs/types";
import { fa } from "@/lib/rtl";
import { cn } from "@/lib/utils";
import type { SidebarNavItem, SidebarSection } from "./types";

export function SidebarCollapsedRail({
  isRtl,
  tooltipSide,
  activeSection,
  items,
  runningJob,
  runningJobPct,
  onExpand,
  onPrimaryAction,
  onNavigate,
  onOpenRunningJob,
}: {
  isRtl: boolean;
  tooltipSide: "left" | "right";
  activeSection: SidebarSection;
  items: SidebarNavItem[];
  runningJob?: Job;
  runningJobPct: number;
  onExpand: () => void;
  onPrimaryAction: () => void;
  onNavigate: (section: SidebarSection) => void;
  onOpenRunningJob: (jobId: string) => void;
}) {
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();
  const ExpandIcon = isRtl ? PanelRightOpen : PanelLeftOpen;
  const isChats = activeSection === "chats";
  const PrimaryIcon = isChats ? SquarePen : FolderSync;
  const primaryLabel = isChats ? t("sidebar.newChat") : t("sidebar.newBatch");
  const primaryShortcut = isChats ? "Ctrl+N" : "Ctrl+Shift+B";

  return (
    <div className="flex h-full w-14 flex-col items-center py-2">
      <div className="flex flex-col items-center gap-1">
        {/* Expand toggle */}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={onExpand}
              aria-label={t("sidebar.expand")}
              className="grid size-9 place-items-center rounded-[0.5rem] text-muted-foreground transition-colors outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <ExpandIcon className="size-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side={tooltipSide}>
            {t("sidebar.expand")} <Kbd dir="ltr">Ctrl+B</Kbd>
          </TooltipContent>
        </Tooltip>

        {/* Primary contextual action */}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={onPrimaryAction}
              aria-label={primaryLabel}
              className="grid size-9 place-items-center rounded-[0.5rem] border border-border/80 bg-foreground/[0.03] text-foreground transition-colors outline-none hover:border-border hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <PrimaryIcon className="size-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side={tooltipSide}>
            {primaryLabel} <Kbd dir="ltr">{primaryShortcut}</Kbd>
          </TooltipContent>
        </Tooltip>
      </div>

      <div className="my-2 h-px w-6 bg-border/60" aria-hidden />

      {/* Three navigation icons */}
      <div
        role="tablist"
        aria-label={t("sidebar.sectionsAria")}
        className="flex flex-col items-center gap-1"
      >
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <Tooltip key={item.id}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={item.label}
                  onClick={() => onNavigate(item.id)}
                  className={cn(
                    "relative grid size-9 place-items-center rounded-[0.5rem] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                    isActive
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
                  )}
                >
                  <Icon className="size-4" />
                  {item.running && (
                    <span
                      className={cn(
                        "absolute top-1.5 end-1.5 size-2 rounded-full bg-primary ring-2 ring-sidebar",
                        !reducedMotion && "animate-pulse",
                      )}
                      aria-hidden
                    />
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent side={tooltipSide}>
                {item.label}
                {item.count > 0 && ` (${fa(item.count)})`}
                {item.shortcut && (
                  <>
                    {" "}
                    <Kbd dir="ltr">{item.shortcut}</Kbd>
                  </>
                )}
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>

      {/* Bottom running-job indicator */}
      {runningJob && (
        <div className="mt-auto pt-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => onOpenRunningJob(runningJob.id)}
                aria-label={t("sidebar.jobsSection.runningTooltip", { title: runningJob.title })}
                className="grid size-9 place-items-center rounded-[0.5rem] border border-border/80 bg-muted/50 text-primary transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <span
                  className={cn(
                    "size-4 rounded-full border-2 border-primary/25 border-t-primary",
                    !reducedMotion && "animate-spin",
                  )}
                />
              </button>
            </TooltipTrigger>
            <TooltipContent side={tooltipSide}>
              {t("sidebar.jobsSection.runningTooltip", { title: runningJob.title })} ·{" "}
              {t("common.percent", { value: fa(runningJobPct) })}
            </TooltipContent>
          </Tooltip>
        </div>
      )}
    </div>
  );
}
