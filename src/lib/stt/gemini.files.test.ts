import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  cached: vi.fn(),
  upload: vi.fn(),
  request: vi.fn(),
  release: vi.fn(async () => {}),
}));
vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  listKeys: vi.fn(async () => ({
    gemini: [
      { id: "k1", label: "Key 1", hint: "…abcd", addedAt: 1 },
      { id: "k2", label: "Key 2", hint: "…efgh", addedAt: 2 },
    ],
    groq: [],
  })),
  geminiCachedFile: m.cached,
  geminiUpload: m.upload,
  geminiRequest: m.request,
  geminiReleaseAudio: m.release,
  geminiStreamCancel: vi.fn(async () => {}),
}));

import type { Prepared } from "./api";
import { DEFAULT_STT_SETTINGS } from "./catalog";
import { runGemini } from "./gemini";
import type { SttProgress } from "./types";
import { resetUsage } from "./usage";

const FP = "a".repeat(64);
const file = (name: string) => ({ name, uri: `https://example.invalid/${name}`, mimeType: "audio/wav" });
const ok = { status: 200, body: JSON.stringify({ outputs: [{ text: "salam" }] }), retryAfter: null };
const busy = { status: 503, body: JSON.stringify({ error: { code: 503, message: "overloaded" } }), retryAfter: null };

function run(progress: SttProgress[] = []) {
  const prepared: Prepared = {
    parts: [{ path: "/tmp/a.wav", mime: "audio/wav", offsetSecs: 0, temp: false }],
    durationSecs: 5,
    sizeBytes: 100,
  };
  return runGemini({
    prepared,
    promptFor: () => "",
    settings: { ...DEFAULT_STT_SETTINGS, engine: "gemini", geminiModel: "gemini-transcribe-1" },
    control: { cancelled: false },
    runId: "r1",
    onProgress: (p) => progress.push(p),
    onText: () => {},
  });
}

describe("Gemini Files API reuse", () => {
  beforeEach(() => {
    for (const f of Object.values(m)) f.mockReset();
    m.release.mockResolvedValue(undefined);
    resetUsage();
  });

  it("uses the file this key uploaded before, without uploading again, and deletes it once done", async () => {
    m.cached.mockResolvedValue({ fingerprint: FP, file: file("files/kept") });
    m.request.mockResolvedValue(ok);
    const progress: SttProgress[] = [];
    const result = await run(progress);
    expect(result.text).toBe("salam");
    expect(m.upload).not.toHaveBeenCalled();
    expect(progress.some((p) => p.stage === "reuse")).toBe(true);
    expect(m.request.mock.calls[0][3].input[0].uri).toContain("files/kept");
    expect(m.release).toHaveBeenCalledWith(FP);
  });

  it("uploads with the fingerprint when nothing is kept, so the upload is kept for later", async () => {
    m.cached.mockResolvedValue({ fingerprint: FP, file: null });
    m.upload.mockResolvedValue(file("files/new"));
    m.request.mockResolvedValue(ok);
    await run();
    expect(m.upload).toHaveBeenCalledOnce();
    expect(m.upload.mock.calls[0][4]).toBe(FP);
    expect(m.release).toHaveBeenCalledWith(FP);
  });

  it("keeps the upload when the run fails, and asks each key for its own copy", async () => {
    m.cached.mockResolvedValue({ fingerprint: FP, file: null });
    m.upload.mockImplementation(async (keyId: string) => file(`files/${keyId}`));
    m.request.mockImplementation(async (_k: string, method: string) => (method === "DELETE" ? ok : busy));
    vi.useFakeTimers();
    try {
      const done = run().catch((e) => e);
      await vi.runAllTimersAsync();
      const err = await done;
      expect(String(err)).toContain("overloaded");
    } finally {
      vi.useRealTimers();
    }
    // One upload a key, however many attempts; the second key's lookup reuses the fingerprint.
    expect(m.upload).toHaveBeenCalledTimes(2);
    expect(m.cached.mock.calls[1][2]).toBe(FP);
    expect(m.release).not.toHaveBeenCalled();
    expect(m.request.mock.calls.some((c) => c[1] === "DELETE")).toBe(false);
  });

  it("deletes an upload it could not keep when the run ends", async () => {
    m.cached.mockRejectedValue({ kind: "invalid", status: null, message: "x", retryAfter: null });
    m.upload.mockResolvedValue(file("files/loose"));
    m.request.mockResolvedValue(ok);
    await run();
    expect(m.upload.mock.calls[0][4]).toBeUndefined();
    expect(m.request).toHaveBeenCalledWith("k1", "DELETE", "v1beta/files/loose", undefined, 30);
  });
});
