import { Settings, SquarePen } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Logo } from "@/components/TaskIcon";
import { ChatsSidebarSection } from "@/components/sidebar/ChatsSidebarSection";
import { Kbd } from "@/components/ui/kbd";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useApp } from "@/lib/store";

/** The app's navigation: new chat, the chat list and settings. Collapses to icons (Ctrl+B). */
export function AppSidebar() {
  const { t } = useTranslation();
  const { open } = useSidebar();
  const newChat = useApp((s) => s.newChat);
  const openSettings = useApp((s) => s.openSettings);
  const settingsOpen = useApp((s) => s.settingsOpen);
  const toggleLabel = open ? t("sidebar.collapse") : t("sidebar.expand");

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="gap-2">
        <div className="flex h-8 items-center justify-between gap-2 group-data-[collapsible=icon]:justify-center">
          <div className="flex min-w-0 items-center gap-2 ps-1 group-data-[collapsible=icon]:hidden">
            <Logo className="size-6 rounded-md" />
            <bdi dir="ltr" className="truncate text-sm font-semibold text-foreground">
              AgyShell
            </bdi>
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <SidebarTrigger aria-label={toggleLabel} className="text-muted-foreground" />
            </TooltipTrigger>
            <TooltipContent>
              {toggleLabel} <Kbd dir="ltr">Ctrl+B</Kbd>
            </TooltipContent>
          </Tooltip>
        </div>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton variant="outline" tooltip={t("sidebar.newChat")} onClick={newChat}>
              <SquarePen />
              <span>{t("sidebar.newChat")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent className="group-data-[collapsible=icon]:hidden">
        <ChatsSidebarSection onNavigate={() => {}} />
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip={t("header.settings")}
              isActive={settingsOpen}
              aria-current={settingsOpen ? "page" : undefined}
              onClick={() => openSettings()}
            >
              <Settings />
              <span>{t("header.settings")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
