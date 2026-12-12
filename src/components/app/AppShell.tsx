import type * as React from "react";

import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";

/**
 * The window layout: a title bar across the top, then a collapsible sidebar at the
 * inline start and the page beside it. Every screen renders inside `children`.
 *
 * ┌──────────────────────── titleBar ────────────────────────┐
 * │ sidebar │ children (PageHeader + page body)               │
 * └─────────┴──────────────────────────────────────────────────┘
 */
export function AppShell({
  titleBar,
  sidebar,
  sidebarOpen,
  onSidebarOpenChange,
  className,
  children,
}: {
  titleBar?: React.ReactNode;
  sidebar: React.ReactNode;
  sidebarOpen: boolean;
  onSidebarOpenChange: (open: boolean) => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div data-slot="app-shell" className={cn("flex h-full flex-col bg-background text-foreground", className)}>
      {titleBar}
      <SidebarProvider open={sidebarOpen} onOpenChange={onSidebarOpenChange} className="min-h-0 flex-1">
        {sidebar}
        <SidebarInset className="min-h-0 min-w-0 overflow-hidden">{children}</SidebarInset>
      </SidebarProvider>
    </div>
  );
}
