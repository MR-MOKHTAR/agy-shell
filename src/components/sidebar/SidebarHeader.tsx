import { PanelLeftClose, PanelRightClose } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Logo } from "@/components/TaskIcon";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export function SidebarHeader({
  isRtl,
  tooltipSide,
  onCollapse,
}: {
  isRtl: boolean;
  tooltipSide: "left" | "right";
  onCollapse: () => void;
}) {
  const { t } = useTranslation();
  const CollapseIcon = isRtl ? PanelRightClose : PanelLeftClose;

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-2 px-3">
      <div className="flex min-w-0 items-center gap-2">
        <Logo className="size-6 rounded-[0.5rem] shadow-none" />
        <bdi dir="ltr" className="truncate text-sm font-semibold tracking-tight text-foreground">
          AgyShell
        </bdi>
      </div>

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={onCollapse}
            aria-label={t("sidebar.collapse")}
            className="grid size-8 shrink-0 place-items-center rounded-[0.5rem] text-muted-foreground transition-colors outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <CollapseIcon className="size-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent side={tooltipSide}>
          {t("sidebar.collapse")} <Kbd dir="ltr">Ctrl+B</Kbd>
        </TooltipContent>
      </Tooltip>
    </header>
  );
}
