import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { AppHeader } from "@/components/AppHeader";
import { AppShell } from "@/components/app/AppShell";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { useApp } from "@/lib/store";
import { renderUi } from "@/test/render";
import { AppSidebar } from "./AppSidebar";

function renderShell(open: boolean) {
  renderUi(
    <AppShell
      titleBar={<AppHeader />}
      sidebar={<AppSidebar />}
      sidebarOpen={open}
      onSidebarOpenChange={useApp.getState().setSidebarOpen}
    >
      <div />
    </AppShell>,
  );
}

describe("desktop navigation", () => {
  beforeEach(() => {
    useApp.setState({ sessions: [], settingsOpen: false, settingsTab: "appearance" });
    useAgyStatus.setState({ info: { version: "1.0" }, update: null });
  });

  it.each([true, false])("offers a single Settings and New chat action (expanded = %s)", (open) => {
    renderShell(open);
    const settings = screen.getByRole("button", { name: "Settings" });
    const newChat = screen.getByRole("button", { name: "New chat" });
    fireEvent.click(settings);
    expect(useApp.getState().settingsTab).toBe("appearance");
    expect(settings.getAttribute("aria-current")).toBe("page");
    fireEvent.click(newChat);
    expect(useApp.getState().settingsOpen).toBe(false);
  });

  it("announces an available agy update on the rail and opens Updates", () => {
    useAgyStatus.setState({ update: { current: "1.0", latest: "1.1", available: true } });
    renderShell(false);
    fireEvent.click(screen.getByRole("button", { name: "Settings (agy update available)" }));
    expect(useApp.getState()).toMatchObject({ settingsOpen: true, settingsTab: "updates" });
  });
});
