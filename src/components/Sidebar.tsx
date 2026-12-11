import { useTranslation } from "react-i18next";
import { useReducedMotion } from "motion/react";

import { ChatsSidebarSection } from "@/components/sidebar/ChatsSidebarSection";
import { SidebarCollapsedRail } from "@/components/sidebar/SidebarCollapsedRail";
import { SidebarHeader } from "@/components/sidebar/SidebarHeader";
import { SidebarNav } from "@/components/sidebar/SidebarNav";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { isRtlLang } from "@/i18n";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";

export function Sidebar() {
  const { i18n } = useTranslation();
  const isRtl = isRtlLang(i18n.language);
  const reducedMotion = useReducedMotion();
  const tooltipSide = isRtl ? "left" : "right";

  const sidebarOpen = useApp((s) => s.sidebarOpen);
  const setSidebarOpen = useApp((s) => s.setSidebarOpen);
  const newChat = useApp((s) => s.newChat);
  const narrow = useMediaQuery("(max-width: 899px)");

  const close = () => setSidebarOpen(false);
  const closeIfNarrow = () => {
    if (narrow) close();
  };

  const handleNewChat = () => {
    newChat();
    closeIfNarrow();
  };

  return (
    <>
      {narrow && sidebarOpen && (
        <div
          className="absolute inset-0 z-30 bg-background/60 backdrop-blur-[2px] animate-in fade-in-0"
          onClick={close}
          aria-hidden
        />
      )}

      <aside
        className={cn(
          "sidebar-panel flex h-full shrink-0 flex-col overflow-hidden select-none",
          !reducedMotion && "transition-[width] duration-200 ease-out",
          sidebarOpen ? "w-68" : "w-14",
          narrow && sidebarOpen ? "absolute inset-y-0 start-0 z-40 shadow-2xl" : "relative border-e",
        )}
      >
        {!sidebarOpen ? (
          <SidebarCollapsedRail
            isRtl={isRtl}
            tooltipSide={tooltipSide}
            onExpand={() => setSidebarOpen(true)}
            onNewChat={handleNewChat}
          />
        ) : (
          <div className="flex min-h-0 w-68 flex-1 flex-col overflow-hidden">
            <SidebarHeader isRtl={isRtl} tooltipSide={tooltipSide} onCollapse={close} />

            <SidebarNav tooltipSide={tooltipSide} onNewChat={handleNewChat} />

            <div className="mx-3 mt-4 shrink-0 border-t border-border/60" aria-hidden />

            <div className="mt-3 flex min-h-0 flex-1 flex-col overflow-hidden">
              <ChatsSidebarSection onNavigate={closeIfNarrow} />
            </div>
          </div>
        )}
      </aside>
    </>
  );
}
