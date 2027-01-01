import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { SettingsDialog } from "@/components/settings/SettingsDialog";
import { useApp } from "@/lib/store";
import { setupAction } from "@/lib/stt/setup";
import { DEFAULT_TASKS } from "@/lib/tasks";
import { renderUi } from "@/test/render";

const isOpen = () => useApp.getState().settingsOpen;

/** Renders Settings over a stand-in for the chat and the window's title bar. */
async function show() {
  renderUi(
    <>
      <div data-window-chrome>
        <button type="button">minimize</button>
      </div>
      <p>the chat</p>
      <SettingsDialog />
    </>,
  );
  act(() => useApp.getState().openSettings("model"));
  const dialog = await screen.findByRole("dialog", { name: "Settings" });
  await within(dialog).findByRole("navigation", { name: "Settings sections" });
  // Radix starts listening for outside clicks a tick after the dialog opens.
  await act(() => new Promise((r) => setTimeout(r, 10)));
  return dialog;
}

const pressOutside = (el: Element) =>
  act(async () => {
    fireEvent.pointerDown(el, { button: 0, pointerType: "mouse" });
    fireEvent.click(el);
  });

describe("SettingsDialog", () => {
  beforeEach(() => {
    useApp.setState({ settingsOpen: false, settingsTab: "model", editingTaskId: null, tasks: DEFAULT_TASKS.map((t) => ({ ...t })) });
  });

  it("opens over the chat, which stays on the page", async () => {
    const dialog = await show();
    expect(screen.getByText("the chat")).toBeTruthy();
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.click(within(dialog).getByRole("button", { name: "Recording" }));
    expect(useApp.getState().settingsTab).toBe("record");
  });

  it("closes with Esc, the close button and a click outside", async () => {
    const dialog = await show();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(isOpen()).toBe(false);

    act(() => useApp.getState().openSettings());
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Close" }));
    expect(isOpen()).toBe(false);

    act(() => useApp.getState().openSettings());
    await screen.findByRole("dialog");
    await act(() => new Promise((r) => setTimeout(r, 10)));
    await pressOutside(screen.getByText("the chat"));
    expect(isOpen()).toBe(false);
  });

  it("puts the cursor in the key field when a provider's setup opens it", async () => {
    renderUi(<SettingsDialog />);
    act(() => setupAction("cohere", "rejected").onClick());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByPlaceholderText("API key")));
  });

  it("stays open while the window's own buttons are used", async () => {
    await show();
    await pressOutside(screen.getByText("minimize"));
    expect(isOpen()).toBe(true);
  });

  it("asks about unsaved changes before it closes", async () => {
    const dialog = await show();
    act(() => useApp.getState().openSettings("prompts", DEFAULT_TASKS[0].id));
    fireEvent.change(await within(dialog).findByLabelText("Task name"), { target: { value: "Edited" } });
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(isOpen()).toBe(true);
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(isOpen()).toBe(false));
  });
});
