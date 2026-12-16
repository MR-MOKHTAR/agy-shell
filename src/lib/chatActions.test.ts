import { beforeEach, describe, expect, it, vi } from "vitest";

const toastMock = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: Object.assign(toastMock, { error: vi.fn(), info: vi.fn(), success: vi.fn() }) }));

import { deleteChatWithUndo, deleteExchangeWithUndo } from "./chatActions";
import { useApp, type ChatMessage, type ChatSession } from "./store";

function msg(id: string, role: ChatMessage["role"]): ChatMessage {
  return { id, role, text: id, timestamp: 1 };
}

function chat(id: string, messages: ChatMessage[]): ChatSession {
  return { id, title: id, taskId: "t", createdAt: 1, updatedAt: 1, messages };
}

function undoLastToast() {
  const options = toastMock.mock.calls.at(-1)?.[1] as { action: { onClick: () => void } };
  options.action.onClick();
}

describe("delete with undo", () => {
  beforeEach(() => {
    toastMock.mockClear();
    useApp.setState({
      sessions: [chat("a", [msg("a1", "user"), msg("a2", "assistant")]), chat("b", [msg("b1", "user")]), chat("c", [])],
      activeSessionId: "b",
      runs: {},
    });
  });

  it("puts a deleted chat back at its old place", async () => {
    await deleteChatWithUndo("b");
    expect(useApp.getState().sessions.map((s) => s.id)).toEqual(["a", "c"]);
    expect(useApp.getState().activeSessionId).toBeNull();
    undoLastToast();
    expect(useApp.getState().sessions.map((s) => s.id)).toEqual(["a", "b", "c"]);
    expect(useApp.getState().activeSessionId).toBe("b");
  });

  it("stops a running answer before deleting its chat", async () => {
    useApp.getState().startRun({ runId: "r", sessionId: "a", messageId: "a2", startedAt: 1 });
    // In the browser preview a cancel ends the run through the mock; here we end it by hand.
    setTimeout(() => useApp.getState().endRun("r"), 10);
    await deleteChatWithUndo("a");
    expect(useApp.getState().runs).toEqual({});
    expect(useApp.getState().sessions.some((s) => s.id === "a")).toBe(false);
  });

  it("leaves an answer in another chat running", async () => {
    useApp.getState().startRun({ runId: "r", sessionId: "a", messageId: "a2", startedAt: 1 });
    await deleteChatWithUndo("b");
    expect(useApp.getState().runs.a?.runId).toBe("r");
    expect(useApp.getState().sessions.some((s) => s.id === "a")).toBe(true);
  });

  it("puts a deleted exchange back in place", async () => {
    useApp.setState({
      sessions: [chat("a", [msg("u1", "user"), msg("r1", "assistant"), msg("u2", "user"), msg("r2", "assistant")])],
    });
    await deleteExchangeWithUndo("a", "r1");
    expect(useApp.getState().sessions[0].messages.map((m) => m.id)).toEqual(["u2", "r2"]);
    undoLastToast();
    expect(useApp.getState().sessions[0].messages.map((m) => m.id)).toEqual(["u1", "r1", "u2", "r2"]);
  });
});
