import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ request: vi.fn(), live: vi.fn(), keys: vi.fn() }));
vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  listKeys: m.keys,
  geminiCachedFile: vi.fn(async () => ({ fingerprint: "a".repeat(64), file: { name: "files/x", uri: "u", mimeType: "audio/wav" } })),
  geminiRequest: m.request,
  geminiLive: m.live,
  geminiReleaseAudio: vi.fn(async () => {}),
  geminiStreamCancel: vi.fn(async () => {}),
}));

import { DEFAULT_STT_SETTINGS } from "./catalog";
import { runGemini } from "./gemini";
import { classifyGeminiReply } from "./geminiErrors";
import { markInvalid, resetUsage, useSttUsage } from "./usage";

const key = (n: number) => ({ id: `k${n}`, label: `Key ${n}`, hint: `…000${n}`, addedAt: n });
const ok = { status: 200, body: JSON.stringify({ outputs: [{ text: "salam" }] }), retryAfter: null };
/** What Google answers for an "AQ." key it does not accept (seen on 2026-12-25). */
const refused = {
  status: 401,
  body: JSON.stringify({
    error: {
      code: 401,
      message: "API key not valid. Please pass a valid API key.",
      status: "UNAUTHENTICATED",
      details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "ACCESS_TOKEN_TYPE_UNSUPPORTED" }],
    },
  }),
  retryAfter: null,
};

const run = (geminiModel = "gemini-transcribe-1") =>
  runGemini({
    prepared: { parts: [{ path: "/tmp/a.wav", mime: "audio/wav", offsetSecs: 0, temp: false }], durationSecs: 5, sizeBytes: 100 },
    promptFor: () => "",
    settings: { ...DEFAULT_STT_SETTINGS, engine: "gemini", geminiModel },
    control: { cancelled: false },
    runId: "r1",
    onProgress: () => {},
    onText: () => {},
  });

describe("rejected Gemini keys", () => {
  beforeEach(() => {
    m.request.mockReset();
    m.live.mockReset();
    m.keys.mockResolvedValue({ gemini: [key(1), key(2)], groq: [], cohere: [] });
    resetUsage();
  });

  it("tells a credential Google does not know from a plain invalid key", () => {
    expect(classifyGeminiReply(401, refused.body, null)).toEqual({ kind: "invalid_key", reason: "UNSUPPORTED_CREDENTIAL" });
    expect(classifyGeminiReply(400, '{"error":{"message":"API key not valid."}}', null)).toEqual({
      kind: "invalid_key",
      reason: "API_KEY_INVALID",
    });
  });

  it("does not take a blocked location for a bad key", () => {
    const body = '{"error":{"code":400,"message":"User location is not supported for the API use.","status":"FAILED_PRECONDITION"}}';
    expect(classifyGeminiReply(400, body, null)).toEqual({ kind: "location" });
  });

  it("asks rejected keys again when no other key is left, and takes the mark back", async () => {
    markInvalid("k1", "UNSUPPORTED_CREDENTIAL");
    markInvalid("k2", "HTTP 401");
    m.request.mockResolvedValue(ok);
    expect((await run()).text).toBe("salam");
    expect(useSttUsage.getState().invalid).toEqual({ k2: "HTTP 401" });
  });

  it("leaves a rejected key alone while another one can be used", async () => {
    markInvalid("k1", "API_KEY_INVALID");
    m.request.mockResolvedValue(ok);
    await run();
    expect(m.request.mock.calls.map((c) => c[0])).toEqual(["k2"]);
  });

  it("asks each refused key once and names every one with its reason", async () => {
    m.request.mockResolvedValue(refused);
    for (let i = 0; i < 2; i++) {
      m.request.mockClear();
      const err = await run().catch((e) => e);
      expect(err.code).toBe("keys_rejected");
      expect(err.detail.split("\n")).toHaveLength(2);
      expect(err.detail).toContain("Key 1 (…0001)");
      expect(m.request).toHaveBeenCalledTimes(2);
    }
  });

  it("marks a key from the live model only when Google names the key", async () => {
    m.live.mockImplementation(async (_req, onEvent) => {
      onEvent({ type: "keyProblem", keyId: "k1", kind: "invalid", detail: "HTTP 403" });
      onEvent({ type: "keyProblem", keyId: "k2", kind: "invalid", detail: "1008 API key not valid. Please pass a valid API key." });
      return { text: "salam", failure: null, durationSecs: 5 };
    });
    await run("gemini-transcribe-live-1");
    expect(useSttUsage.getState().invalid).toEqual({ k2: "API_KEY_INVALID" });
  });

  it("does not call refused keys a spent allowance on the live model", async () => {
    markInvalid("k1", "API_KEY_INVALID");
    markInvalid("k2", "API_KEY_INVALID");
    m.live.mockResolvedValue({ text: "", failure: "invalid: refused", failureCode: "invalid_key", durationSecs: 5 });
    const err = await run("gemini-transcribe-live-1").catch((e) => e);
    expect(m.live.mock.calls[0][0].keyIds).toEqual(["k1", "k2"]);
    expect(err.code).toBe("keys_rejected");
  });
});
