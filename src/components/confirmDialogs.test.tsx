import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { AgyUpdateConfirmDialog } from "@/components/AgyUpdateConfirmDialog";
import { LogoutConfirmDialog } from "@/components/LogoutConfirmDialog";
import { TaskPicker } from "@/components/TaskPicker";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { useApp } from "@/lib/store";
import { DEFAULT_TASKS, type TaskPreset } from "@/lib/tasks";
import { renderUi } from "@/test/render";

describe("confirmation dialogs open and close", () => {
  beforeEach(() => {
    useAgyStatus.setState({ logoutConfirmOpen: false, updateConfirmOpen: false });
  });

  it("sign-out confirmation", async () => {
    renderUi(<LogoutConfirmDialog />);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    useAgyStatus.setState({ logoutConfirmOpen: true });
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(useAgyStatus.getState().logoutConfirmOpen).toBe(false);
  });

  it("agy update confirmation", async () => {
    renderUi(<AgyUpdateConfirmDialog />);
    useAgyStatus.setState({ updateConfirmOpen: true });
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(useAgyStatus.getState().updateConfirmOpen).toBe(false);
  });

  it("deleting a custom task from the task picker", async () => {
    const custom: TaskPreset = { ...DEFAULT_TASKS[0], id: "custom-test", name: "My task", description: "" };
    useApp.setState({ tasks: [...DEFAULT_TASKS, custom], taskId: custom.id, running: null });
    renderUi(<TaskPicker />);
    fireEvent.keyDown(screen.getByRole("button", { name: /my task/i }), { key: "Enter" });
    fireEvent.click(await screen.findByLabelText("Delete task"));
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(useApp.getState().tasks.some((t) => t.id === custom.id)).toBe(true);
  });
});
