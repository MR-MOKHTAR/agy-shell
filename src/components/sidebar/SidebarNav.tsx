import { SquarePen } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** Calm primary action at the top of the open sidebar: start a new chat. */
export function SidebarNav({
  tooltipSide,
  onNewChat,
}: {
  tooltipSide: "left" | "right";
  onNewChat: () => void;
}) {
  const { t } = useTranslation();
  const label = t("sidebar.newChat");

  return (
    <div className="shrink-0 px-3 pt-1">
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={onNewChat}
            className="flex h-9 w-full items-center gap-3 rounded-[0.5rem] border border-border/80 bg-foreground/[0.03] px-2.5 text-sm font-medium text-foreground transition-colors outline-none hover:border-border hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <SquarePen className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate text-start leading-normal">{label}</span>
          </button>
        </TooltipTrigger>
        <TooltipContent side={tooltipSide}>
          {label} <Kbd dir="ltr">Ctrl+N</Kbd>
        </TooltipContent>
      </Tooltip>
    </div>
  );
}
