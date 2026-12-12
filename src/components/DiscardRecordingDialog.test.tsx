import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { DiscardRecordingDialog } from "./DiscardRecordingDialog";

function Harness({ onConfirm }: { onConfirm: () => void }) {
  const [open, setOpen] = useState(true);
  return <DiscardRecordingDialog open={open} onOpenChange={setOpen} seconds={47 * 60} onConfirm={onConfirm} />;
}

describe("DiscardRecordingDialog", () => {
  it("names the recorded length and focuses Cancel first", async () => {
    render(<Harness onConfirm={vi.fn()} />);
    expect(screen.getByRole("alertdialog").textContent).toContain("Delete this recording (47 minutes) and its text?");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" })));
  });

  it("deletes nothing on Cancel", async () => {
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("deletes on confirm", async () => {
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete recording" }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});
