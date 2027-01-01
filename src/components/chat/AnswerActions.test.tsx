import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AnswerActions } from "@/components/chat/AnswerActions";
import * as agy from "@/lib/agy";
import { INPUT_ID, useApp, type ChatMessage } from "@/lib/store";
import { renderUi } from "@/test/render";

vi.mock("@/lib/agy", async (original) => ({
  ...(await original<typeof import("@/lib/agy")>()),
  runQuickAction: vi.fn(),
  retryMessage: vi.fn(),
}));

const answer = (patch: Partial<ChatMessage> = {}): ChatMessage => ({
  id: "a1",
  role: "assistant",
  text: "a finished transcript",
  taskId: "transcribe",
  status: "done",
  timestamp: 0,
  ...patch,
});

function show(props: Partial<React.ComponentProps<typeof AnswerActions>> = {}) {
  return renderUi(<AnswerActions sessionId="s1" msg={answer()} isLatest getDoc={() => null} {...props} />);
}

const rowButtons = () => screen.getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent);
const open = (name: string) => {
  fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });
  return screen.getByRole("menu");
};
const items = (menu: HTMLElement) => within(menu).getAllByRole("menuitem").map((i) => i.textContent);

describe("AnswerActions", () => {
  beforeEach(() => {
    vi.mocked(agy.runQuickAction).mockClear();
    useApp.setState({ runs: {} });
    useApp.getState().updateSettings({ quickTranslateLanguage: "", lastExportFormat: "docx" });
  });

  it("keeps the row to Copy, Save and one Actions menu", () => {
    const off = { on: false, toggle: vi.fn() };
    show({ diff: off, details: off });
    expect(rowButtons()).toEqual(["Copy", "Save & export options", "Actions"]);
  });

  it("puts every other action in the menu, next steps first", () => {
    const off = { on: false, toggle: vi.fn() };
    show({ diff: off, details: off });
    expect(items(open("Actions"))).toEqual([
      "Bookish correction",
      "Translate",
      "Summarize",
      "Compare with original",
      "Regenerate",
      "Send response to input",
      "Send to another task",
      "CLI details",
      "Delete this exchange",
    ]);
  });

  it("leaves out what does not apply to the answer", () => {
    show({ msg: answer({ taskId: "free", text: "short" }), isLatest: false });
    expect(items(open("Actions"))).toEqual(["Send response to input", "Send to another task", "Delete this exchange"]);
  });

  it("runs a next step on this answer", () => {
    show();
    fireEvent.click(within(open("Actions")).getByRole("menuitem", { name: "Bookish correction" }));
    expect(agy.runQuickAction).toHaveBeenCalledWith("s1", "a1", "correct");
  });

  it("lists the last translation language first and remembers a new one", () => {
    useApp.getState().updateSettings({ quickTranslateLanguage: "English" });
    show();
    const translate = within(open("Actions")).getByRole("menuitem", { name: "Translate" });
    fireEvent.keyDown(translate, { key: "ArrowRight" });
    const languages = screen.getAllByRole("menu").at(-1)!;
    expect(items(languages)[0]).toBe("English");
    fireEvent.click(within(languages).getByRole("menuitem", { name: "German" }));
    expect(agy.runQuickAction).toHaveBeenCalledWith("s1", "a1", "translate", "Deutsch");
    expect(useApp.getState().settings.quickTranslateLanguage).toBe("Deutsch");
  });

  it("disables what needs a new run while the chat is busy", () => {
    useApp.setState({ runs: { s1: { runId: "r", sessionId: "s1", messageId: "other", startedAt: 0 } } });
    show();
    const disabled = within(open("Actions"))
      .getAllByRole("menuitem")
      .filter((i) => i.hasAttribute("data-disabled"))
      .map((i) => i.textContent);
    expect(disabled).toEqual(["Bookish correction", "Translate", "Summarize", "Regenerate"]);
  });

  it("shows a button to leave a view that is on", () => {
    const toggle = vi.fn();
    show({ diff: { on: true, toggle } });
    expect(rowButtons()).toEqual(["Copy", "Save & export options", "Actions", "Normal view"]);
    fireEvent.click(screen.getByRole("button", { name: "Normal view" }));
    expect(toggle).toHaveBeenCalledOnce();
  });

  it("marks the format Ctrl+S saves in", () => {
    useApp.getState().updateSettings({ lastExportFormat: "pdf" });
    show();
    expect(items(open("Save & export options"))).toEqual([
      "Word (.docx)",
      "PDFCtrl+S",
      "Plain text (.txt)",
      "Markdown (.md)",
      "Open in Word",
    ]);
  });

  it("leaves the caret in the message box after sending the answer there", async () => {
    const input = document.createElement("textarea");
    input.id = INPUT_ID;
    document.body.appendChild(input);
    show();
    const item = within(open("Actions")).getByRole("menuitem", { name: "Send response to input" });
    await act(async () => {
      fireEvent.click(item);
    });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(document.activeElement).toBe(input);
    input.remove();
  });
});
