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
import type { SttProgress } from "./types";
import { resetUsage } from "./usage";

function run(overrides: Partial<SttSettings>, onText: (t: string) => void = () => {}, onProgress: (p: SttProgress) => void = () => {}) {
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
    onProgress,
    onText,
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

  it("keeps words still being written out of the message text", async () => {
    geminiLiveMock.mockImplementation(async (_req, onEvent) => {
      onEvent({ type: "final", text: "first", paragraph: false });
      onEvent({ type: "interim", text: "sec" });
      onEvent({ type: "backlog", secs: 2.4 });
      onEvent({ type: "final", text: "second", paragraph: false });
      return { text: "first second", failure: null, durationSecs: 5 };
    });
    const texts: string[] = [];
    const progress: SttProgress[] = [];
    await run({}, (t) => texts.push(t), (p) => progress.push(p));
    expect(texts).toEqual(["first", "first second"]);
    const live = progress.filter((p) => p.stage === "live");
    expect(live.some((p) => p.interim === "sec")).toBe(true);
    expect(live.some((p) => p.waitingSecs === 2.4)).toBe(true);
    expect(live.at(-1)?.interim).toBeUndefined();
  });

  it("puts an early end in words", async () => {
    geminiLiveMock.mockResolvedValue({
      text: "part",
      failure: "12.4 s of audio got no answer",
      failureCode: "unanswered_audio",
      failureSecs: 12.4,
      durationSecs: 60,
    });
    const result = await run({});
    expect(result.incomplete).toBe("12 seconds of audio got no answer.");
  });

  it("tells a file it could not read from other failures", async () => {
    geminiLiveMock.mockRejectedValueOnce("audio_read: unsupported codec");
    await expect(run({})).rejects.toMatchObject({ code: "audio_read", detail: "unsupported codec" });
    geminiLiveMock.mockRejectedValueOnce("socket closed");
    await expect(run({})).rejects.toMatchObject({ code: "unknown", detail: "socket closed" });
  });

  it("sends the words to recognise", async () => {
    await run({ liveVocabulary: ["Najaf", "اصول"], liveLanguage: "fa_ar" });
    const req = geminiLiveMock.mock.calls[0][0];
    expect(req.vocabulary).toEqual(["Najaf", "اصول"]);
    expect(req.languageCodes).toEqual(["fa-IR", "ar-EG"]);
  });
});
