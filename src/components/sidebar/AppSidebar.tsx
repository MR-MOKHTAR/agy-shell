import { Settings, SquarePen } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";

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
import { useAgyStatus } from "@/hooks/use-agy-status";
import { useApp } from "@/lib/store";

/** The app's navigation: new chat, the chat list and settings. Collapses to icons (Ctrl+B). */
export function AppSidebar() {
  const { t } = useTranslation();
  const { open } = useSidebar();
  const newChat = useApp((s) => s.newChat);
  const openSettings = useApp((s) => s.openSettings);
  const settingsOpen = useApp((s) => s.settingsOpen);
  const updateAvailable = useAgyStatus((s) => !!s.info?.version && !s.info.error && !!s.update?.available);
  const settingsLabel = updateAvailable ? t("header.settingsUpdateAria") : t("header.settings");
  const toggleLabel = open ? t("sidebar.collapse") : t("sidebar.expand");

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="gap-2">
        <div className="flex h-8 items-center justify-between gap-2 group-data-[collapsible=icon]:justify-center">
          <div className="flex min-w-0 items-center gap-2 ps-1 group-data-[collapsible=icon]:hidden">
            <Logo className="size-6 rounded-md" />
            <bdi dir="ltr" className="font-semibold">Scribely Studio</bdi>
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
          <SidebarMenuItem className="group-data-[collapsible=icon]:self-center">
            <SidebarMenuButton
              variant="outline"
              aria-label={t("sidebar.newChat")}
              tooltip={{ children: <>{t("sidebar.newChat")} <Kbd>Ctrl+N</Kbd></> }}
              onClick={newChat}
            >
              <SquarePen />
              <span className="flex-1 truncate group-data-[collapsible=icon]:hidden">{t("sidebar.newChat")}</span>
              <Kbd className="group-data-[collapsible=icon]:hidden">Ctrl+N</Kbd>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent className="group-data-[collapsible=icon]:hidden">
        <ChatsSidebarSection />
      </SidebarContent>

      <SidebarFooter className="mt-auto border-t border-sidebar-border">
        <SidebarMenu>
          <SidebarMenuItem className="group-data-[collapsible=icon]:self-center">
            <SidebarMenuButton
              aria-label={settingsLabel}
              tooltip={{
                hidden: open && !updateAvailable,
                children: (
                  <>
                    {updateAvailable ? (
                      <Trans i18nKey="header.settingsUpdateTooltip" components={{ agy: <bdi dir="ltr" /> }} />
                    ) : settingsLabel}
                    <Kbd>Ctrl+,</Kbd>
                  </>
                ),
              }}
              className="relative data-active:bg-primary/10 data-active:text-primary"
              isActive={settingsOpen}
              aria-current={settingsOpen ? "page" : undefined}
              onClick={() => openSettings(updateAvailable ? "updates" : undefined)}
            >
              <Settings />
              <span className="truncate group-data-[collapsible=icon]:hidden">{t("header.settings")}</span>
              {updateAvailable && (
                <span
                  aria-hidden
                  className="size-2 shrink-0 rounded-full bg-primary group-data-[collapsible=icon]:absolute group-data-[collapsible=icon]:top-0 group-data-[collapsible=icon]:end-0"
                />
              )}
              <span className="ms-auto flex group-data-[collapsible=icon]:hidden">
                <Kbd>Ctrl+,</Kbd>
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
