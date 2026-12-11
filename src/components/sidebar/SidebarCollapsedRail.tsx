import { PanelLeftOpen, PanelRightOpen, SquarePen } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** 56px rail shown while the sidebar is collapsed: expand toggle and "new chat". */
export function SidebarCollapsedRail({
  isRtl,
  tooltipSide,
  onExpand,
  onNewChat,
}: {
  isRtl: boolean;
  tooltipSide: "left" | "right";
  onExpand: () => void;
  onNewChat: () => void;
}) {
  const { t } = useTranslation();
  const ExpandIcon = isRtl ? PanelRightOpen : PanelLeftOpen;
  const newChatLabel = t("sidebar.newChat");

  return (
    <div className="flex h-full w-14 flex-col items-center py-2">
      <div className="flex flex-col items-center gap-1">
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

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={onNewChat}
              aria-label={newChatLabel}
              className="grid size-9 place-items-center rounded-[0.5rem] border border-border/80 bg-foreground/[0.03] text-foreground transition-colors outline-none hover:border-border hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <SquarePen className="size-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side={tooltipSide}>
            {newChatLabel} <Kbd dir="ltr">Ctrl+N</Kbd>
          </TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}
