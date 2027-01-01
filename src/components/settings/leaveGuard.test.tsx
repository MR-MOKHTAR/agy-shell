import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { PromptsTab } from "@/components/settings/PromptsTab";
import { useApp } from "@/lib/store";
import { DEFAULT_TASKS, type TaskPreset } from "@/lib/tasks";
import { renderUi } from "@/test/render";

const first = DEFAULT_TASKS[0];
const mine: TaskPreset = { ...first, id: "custom-mine", name: "My task", builtin: false };

function editName(value: string) {
  fireEvent.change(screen.getByLabelText("Task name"), { target: { value } });
}

/** Opens the editor of the user's own task from the list. */
function openMine() {
  renderUi(<PromptsTab />);
  fireEvent.click(screen.getByRole("button", { name: "Edit My task" }));
}

const backToList = () => fireEvent.click(screen.getByRole("button", { name: "All tasks" }));
const nameOf = (id: string) => useApp.getState().tasks.find((t) => t.id === id)?.name;

describe("unsaved prompt edits", () => {
  beforeEach(() => {
    useApp.setState({
      tasks: [...DEFAULT_TASKS.map((t) => ({ ...t })), { ...mine }],
      settingsOpen: true,
      settingsTab: "prompts",
      editingTaskId: null,
      activeSessionId: null,
    });
  });

  it("goes back to the list freely when nothing changed", () => {
    openMine();
    backToList();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("heading", { name: "My tasks" })).toBeTruthy();
  });

  it("asks before going back to the list, and Cancel keeps the edit", async () => {
    openMine();
    editName("Edited name");
    backToList();
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect((screen.getByLabelText("Task name") as HTMLInputElement).value).toBe("Edited name");
  });

  it("Discard drops the edit and goes back", async () => {
    openMine();
    editName("Edited name");
    backToList();
    fireEvent.click(await screen.findByRole("button", { name: "Discard" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "My tasks" })).toBeTruthy());
    expect(nameOf(mine.id)).toBe("My task");
  });

  it("Save keeps the edit and then closes Settings", async () => {
    openMine();
    editName("Edited name");
    act(() => useApp.getState().closeSettings());
    expect(useApp.getState().settingsOpen).toBe(true);
    fireEvent.click(await screen.findByRole("button", { name: "Save" }));
    await waitFor(() => expect(useApp.getState().settingsOpen).toBe(false));
    expect(nameOf(mine.id)).toBe("Edited name");
  });

  it("guards switching sections and starting a new chat", async () => {
    openMine();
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
