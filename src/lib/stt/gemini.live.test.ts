import { beforeEach, describe, expect, it, vi } from "vitest";

const geminiLiveMock = vi.hoisted(() => vi.fn());
vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  listKeys: vi.fn(async () => ({ gemini: [{ id: "k1", label: "Key 1", hint: "…abcd", addedAt: 1 }], groq: [] })),
  geminiLive: geminiLiveMock,
  geminiStreamCancel: vi.fn(async () => {}),
}));

import type { Prepared } from "./api";
import { DEFAULT_STT_SETTINGS, type SttSettings } from "./catalog";
import { runGemini } from "./gemini";
import { resetUsage } from "./usage";

function run(overrides: Partial<SttSettings>) {
  const prepared: Prepared = {
    parts: [{ path: "/tmp/a.wav", mime: "audio/wav", offsetSecs: 0, temp: false }],
    durationSecs: 5,
    sizeBytes: 100,
  };
  return runGemini({
    prepared,
    promptFor: () => "",
    settings: { ...DEFAULT_STT_SETTINGS, engine: "gemini", geminiModel: "gemini-transcribe-live-1", ...overrides },
    control: { cancelled: false },
    runId: "r1",
    onProgress: () => {},
    onText: () => {},
  });
}

describe("Gemini Transcribe Live", () => {
  beforeEach(() => {
    geminiLiveMock.mockReset();
    geminiLiveMock.mockResolvedValue({ text: "salam", failure: null, durationSecs: 5 });
    resetUsage();
  });

  it("always asks for word-for-word text, even when the style is set to smart", async () => {
    await run({ transcribeMode: "smart" });
    expect(geminiLiveMock).toHaveBeenCalledOnce();
    expect(geminiLiveMock.mock.calls[0][0].mode).toBe("VERBATIM");
  });

  it("asks for word-for-word text with the verbatim style", async () => {
    const result = await run({ transcribeMode: "verbatim" });
    expect(geminiLiveMock.mock.calls[0][0].mode).toBe("VERBATIM");
    expect(result.text).toBe("salam");
  });
});
