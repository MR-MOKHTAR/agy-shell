import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { PromptsTab } from "@/components/settings/PromptsTab";
import { useApp } from "@/lib/store";
import { DEFAULT_TASKS, taskText } from "@/lib/tasks";
import { renderUi } from "@/test/render";

const first = DEFAULT_TASKS[0];
const second = DEFAULT_TASKS[1];

function editName(value: string) {
  fireEvent.change(screen.getByLabelText("Task name"), { target: { value } });
}

describe("unsaved prompt edits", () => {
  beforeEach(() => {
    useApp.setState({
      tasks: DEFAULT_TASKS.map((t) => ({ ...t })),
      settingsOpen: true,
      settingsTab: "prompts",
      editingTaskId: null,
      activeSessionId: null,
    });
  });

  it("switches tasks freely when nothing changed", () => {
    renderUi(<PromptsTab />);
    fireEvent.click(screen.getByRole("tab", { name: taskText(second, "name") }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("tab", { name: taskText(second, "name") }).getAttribute("aria-selected")).toBe("true");
  });

  it("asks before switching tasks, and Cancel keeps the edit", async () => {
    renderUi(<PromptsTab />);
    editName("Edited name");
    fireEvent.click(screen.getByRole("tab", { name: taskText(second, "name") }));
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect((screen.getByLabelText("Task name") as HTMLInputElement).value).toBe("Edited name");
  });

  it("Discard drops the edit and switches", async () => {
    renderUi(<PromptsTab />);
    editName("Edited name");
    fireEvent.click(screen.getByRole("tab", { name: taskText(second, "name") }));
    fireEvent.click(await screen.findByRole("button", { name: "Discard" }));
    await waitFor(() =>
      expect(screen.getByRole("tab", { name: taskText(second, "name") }).getAttribute("aria-selected")).toBe("true"),
    );
    expect(useApp.getState().tasks.find((t) => t.id === first.id)?.name).toBe(first.name);
  });

  it("Save keeps the edit and then closes Settings", async () => {
    renderUi(<PromptsTab />);
    editName("Edited name");
    act(() => useApp.getState().closeSettings());
    expect(useApp.getState().settingsOpen).toBe(true);
    fireEvent.click(await screen.findByRole("button", { name: "Save" }));
    await waitFor(() => expect(useApp.getState().settingsOpen).toBe(false));
    expect(useApp.getState().tasks.find((t) => t.id === first.id)?.name).toBe("Edited name");
  });

  it("guards switching sections and starting a new chat", async () => {
    renderUi(<PromptsTab />);
    editName("Edited name");
    act(() => useApp.getState().setSettingsTab("model"));
    expect(useApp.getState().settingsTab).toBe("prompts");
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    act(() => useApp.getState().newChat());
    expect(useApp.getState().settingsOpen).toBe(true);
    fireEvent.click(await screen.findByRole("button", { name: "Discard" }));
    await waitFor(() => expect(useApp.getState().settingsOpen).toBe(false));
  });
});

describe("openSettings", () => {
  it("reopens the section used last, and starts on Model", () => {
    useApp.setState({ settingsOpen: false, settingsTab: "model" });
    useApp.getState().openSettings();
    expect(useApp.getState().settingsTab).toBe("model");
    useApp.getState().setSettingsTab("stt");
    useApp.getState().closeSettings();
    useApp.getState().openSettings();
    expect(useApp.getState()).toMatchObject({ settingsOpen: true, settingsTab: "stt" });
    useApp.getState().openSettings("backup");
    expect(useApp.getState().settingsTab).toBe("backup");
  });
});

describe("sidebar while Settings is open", () => {
  it("shows the icon rail in Settings and brings the saved sidebar back on leaving", () => {
    useApp.setState({ settingsOpen: false, sidebarOpen: true, settingsRailOpen: true });
    useApp.getState().openSettings();
    // Opening Settings starts on the rail; the saved state is untouched.
    expect(useApp.getState()).toMatchObject({ settingsRailOpen: false, sidebarOpen: true });

    // Ctrl+B in Settings opens the rail for now, without changing the saved state.
    useApp.getState().toggleSidebar();
    expect(useApp.getState()).toMatchObject({ settingsRailOpen: true, sidebarOpen: true });
    useApp.getState().setSidebarOpen(false);
    expect(useApp.getState()).toMatchObject({ settingsRailOpen: false, sidebarOpen: true });

    useApp.getState().closeSettings();
    expect(useApp.getState()).toMatchObject({ settingsOpen: false, sidebarOpen: true });

    // A sidebar that was closed before stays closed after Settings.
    useApp.getState().setSidebarOpen(false);
    useApp.getState().openSettings();
    useApp.getState().closeSettings();
    expect(useApp.getState().sidebarOpen).toBe(false);
  });
});
