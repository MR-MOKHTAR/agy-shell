import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AssistantMessage } from "@/components/chat/AssistantMessage";
import * as agy from "@/lib/agy";
import { useApp, type ChatMessage } from "@/lib/store";
import { renderUi } from "@/test/render";

vi.mock("@/lib/agy", async (original) => ({
  ...(await original<typeof import("@/lib/agy")>()),
  retryMessage: vi.fn(),
}));

const MODEL = "Cohere Transcribe 2";
const message = (patch: Partial<ChatMessage> = {}): ChatMessage => ({
  id: "a1",
  role: "assistant",
  text: "",
  taskId: "transcribe",
  timestamp: Date.now(),
  status: "running",
  sttEngine: "cohere",
  model: MODEL,
  ...patch,
});

const running = (on: boolean) =>
  useApp.setState({
    runs: on ? { r1: { runId: "r1", sessionId: "s1", messageId: "a1", startedAt: Date.now() } } : {},
  } as never);

function show(patch: Partial<ChatMessage>) {
  const ui = (m: ChatMessage) => <AssistantMessage sessionId="s1" msg={m} isLatest />;
  const view = renderUi(ui(message(patch)));
  return { ...view, update: (next: Partial<ChatMessage>) => view.rerender(ui(message(next))) };
}

const card = (root: HTMLElement) => root.querySelector(".bg-card");

describe("AssistantMessage", () => {
  beforeEach(() => {
    vi.mocked(agy.retryMessage).mockClear();
    running(true);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows each step as a plain line, without a card, until there is text", () => {
    const upload = { stage: "upload", model: MODEL, key: "K", percent: 42 } as const;
    const { container, update } = show({ sttProgress: { stage: "prepare" } });
    expect(screen.getByRole("status").textContent).toBe("Preparing the audio…");
    expect(screen.queryByRole("progressbar")).toBeNull();

    update({ sttProgress: upload });
    expect(screen.getByRole("status").textContent).toBe("Sending the audio…");
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("42");
    expect(container.textContent).toContain("42%");

    update({ sttProgress: { stage: "transcribe", model: MODEL } });
    expect(screen.getByRole("status").textContent).toBe("Waiting for the model…");
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(card(container)).toBeNull();

    update({ sttProgress: { stage: "transcribe", model: MODEL }, text: "first words" });
    expect(screen.getByRole("status").textContent).toBe("Writing the transcript…");
    expect(card(container)?.textContent).toContain("first words");
    // The line stays outside the card.
    expect(card(container)?.contains(screen.getByRole("status"))).toBe(false);
  });

  it("counts down while every key rests", () => {
    vi.useFakeTimers();
    const until = Date.now() + 30_000;
    const { container } = show({ sttProgress: { stage: "wait", model: MODEL, until } });
    expect(container.textContent).toContain("30 seconds");
    act(() => void vi.advanceTimersByTime(5000));
    expect(container.textContent).toContain("25 seconds");
  });

  it("ends with a tick that goes away", () => {
    vi.useFakeTimers();
    const { update } = show({ sttProgress: { stage: "transcribe", model: MODEL } });
    // As in `executeTurn`: the message is done first, then the run is over.
    update({ status: "done", text: "the transcript" });
    act(() => running(false));
    expect(screen.getByRole("status").textContent).toBe("Done");
    act(() => void vi.advanceTimersByTime(3000));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows no tick on an answer that was already there", () => {
    running(false);
    show({ status: "done", text: "the transcript" });
    expect(screen.queryByText("Done")).toBeNull();
  });

  it("writes an error in the same place, with its actions and no card", () => {
    const { container, update } = show({ sttProgress: { stage: "prepare" } });
    update({ status: "error", error: "The service is down." });
    act(() => running(false));
    expect(screen.queryByText("Done")).toBeNull();
    expect(card(container)).toBeNull();
    expect(container.textContent).toContain("The service is down.");
    expect(screen.getByRole("button", { name: "Delete this exchange" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(agy.retryMessage).toHaveBeenCalledWith("s1", "a1");
  });

  it("keeps a stopped answer's text in the card and the note outside it", () => {
    running(false);
    const { container } = show({ status: "canceled", text: "half a sentence" });
    expect(card(container)?.textContent).toBe("half a sentence");
    expect(container.textContent).toContain("Response stopped.");
    expect(screen.getByRole("button", { name: "Resend" })).toBeTruthy();
  });
});
