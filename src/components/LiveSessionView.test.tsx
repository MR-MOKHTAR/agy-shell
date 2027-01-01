import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(import("@tauri-apps/api/core"), async (importOriginal) => ({
  ...(await importOriginal()),
  invoke: vi.fn(async () => undefined) as never,
}));
vi.mock("@/lib/agy", () => ({
  stopRecordingFromComposer: vi.fn(async () => undefined),
  discardRecordingFromComposer: vi.fn(async () => undefined),
}));

import { TooltipProvider } from "@/components/ui/tooltip";
import i18n from "@/i18n";
import type { ChatMessage } from "@/lib/store";
import { useRecorder } from "@/lib/stt/recorder";
import type { SttProgress } from "@/lib/stt/types";

import { SttProgressText } from "./chat/SttProgressText";
import { LiveSessionView } from "./LiveSessionView";

const MODEL = "Gemini Transcribe Live 1";

function message(text: string, progress?: Partial<Extract<SttProgress, { stage: "live" }>>): ChatMessage {
  return {
    id: "m1",
    role: "assistant",
    text,
    timestamp: 0,
    sttProgress: { stage: "live", model: MODEL, state: "listening", percent: 0, mic: true, ...progress },
  } as ChatMessage;
}

function show(msg: ChatMessage) {
  return render(
    <TooltipProvider>
      <LiveSessionView msg={msg} />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  useRecorder.setState({
    status: "recording",
    runStartedAt: Date.now(),
    elapsedBefore: 0,
    markers: [],
    level: 0,
    speech: false,
    error: null,
  });
});

afterEach(async () => {
  useRecorder.setState({ status: "idle", runStartedAt: null, markers: [] });
  await i18n.changeLanguage("en");
});

describe("LiveSessionView", () => {
  it("is a section inside the app's main, not a second main", () => {
    const { container } = show(message("hello"));
    expect(container.querySelector("main")).toBeNull();
    expect(screen.getByRole("region", { name: "Live transcription" })).toBeTruthy();
  });

  it("isolates the model name in the status line", () => {
    show(message("hello"));
    const status = screen.getByRole("status");
    const bdi = [...status.querySelectorAll('bdi[dir="ltr"]')].find((b) => b.textContent === MODEL);
    expect(bdi).toBeTruthy();
    expect(status.textContent).toBe(`${MODEL} is writing as you speak…`);
  });

  it("pauses and resumes with Space and adds a marker with M", async () => {
    show(message("hello"));
    await act(async () => {
      fireEvent.keyDown(window, { key: " ", code: "Space" });
    });
    expect(useRecorder.getState().status).toBe("paused");
    await act(async () => {
      fireEvent.keyDown(window, { key: " ", code: "Space" });
    });
    expect(useRecorder.getState().status).toBe("recording");
    // M is the physical key, so a Persian keyboard layout works too.
    await act(async () => {
      fireEvent.keyDown(window, { key: "پ", code: "KeyM" });
    });
    expect(useRecorder.getState().markers).toHaveLength(1);
  });

  it("leaves keys typed in a field alone and has no shortcut for Discard", async () => {
    show(message("hello"));
    const field = document.createElement("input");
    document.body.appendChild(field);
    await act(async () => {
      fireEvent.keyDown(field, { key: " ", code: "Space" });
      fireEvent.keyDown(window, { key: "Delete", code: "Delete" });
      fireEvent.keyDown(window, { key: "d", code: "KeyD" });
    });
    field.remove();
    expect(useRecorder.getState().status).toBe("recording");
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("offers Jump to latest once the reader scrolls up, and follows again after it", () => {
    show(message("one\ntwo\nthree"));
    expect(screen.queryByRole("button", { name: "Jump to latest" })).toBeNull();
    const box = screen.getByText(/one/).parentElement as HTMLDivElement;
    Object.defineProperty(box, "scrollHeight", { configurable: true, value: 1000 });
    Object.defineProperty(box, "clientHeight", { configurable: true, value: 200 });
    box.scrollTop = 100;
    box.scrollTo = vi.fn();
    fireEvent.scroll(box);
    fireEvent.click(screen.getByRole("button", { name: "Jump to latest" }));
    expect(box.scrollTo).toHaveBeenCalledWith({ top: 1000, behavior: "smooth" });
    expect(screen.queryByRole("button", { name: "Jump to latest" })).toBeNull();
  });

  it("writes the clock with the same digits as the counts", async () => {
    await act(async () => {
      await i18n.changeLanguage("fa");
    });
    useRecorder.setState({ runStartedAt: Date.now() - 65_000 });
    show(message("سلام"));
    expect(screen.getByText("۰۱:۰۵")).toBeTruthy();
  });
});

describe("SttProgressText", () => {
  it("keeps the model name whole with the backlog after it", () => {
    const { container } = render(
      <p>
        <SttProgressText
          p={{ stage: "live", model: MODEL, state: "listening", percent: 40, waitingSecs: 12.4 } as SttProgress}
        />
      </p>,
    );
    expect(container.textContent).toBe(`${MODEL} is writing… · 12 s waiting to be sent`);
    expect(container.querySelector('bdi[dir="ltr"]')?.textContent).toBe(MODEL);
  });

  it("waits for the model until its text begins", () => {
    const p: SttProgress = { stage: "transcribe", model: "Gemini 3.6 Flash" };
    const { container, rerender } = render(<SttProgressText p={p} />);
    expect(container.textContent).toBe("Waiting for the model…");
    rerender(<SttProgressText p={p} writing />);
    expect(container.textContent).toBe("Writing the transcript…");
  });
});
