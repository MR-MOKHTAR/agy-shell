import { beforeEach, describe, expect, it, vi } from "vitest";

type Report = (p: { sent: number; total: number }) => void;
const m = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => true,
  invoke: m.invoke,
  Channel: class {
    onmessage: unknown = () => {};
  },
}));

import type { Prepared } from "./api";
import { DEFAULT_STT_SETTINGS } from "./catalog";
import { runCohere } from "./cohere";
import { runGroq } from "./groq";
import type { SttProgress } from "./types";
import { resetUsage } from "./usage";

const key = { id: "k1", label: "Key 1", hint: "…abcd", addedAt: 1 };
const prepared = (n: number): Prepared => ({
  parts: Array.from({ length: n }, (_, i) => ({ path: `/tmp/${i}.mp3`, mime: "audio/mpeg", offsetSecs: 0, temp: false })),
  durationSecs: 5,
  sizeBytes: 100,
});

/** Runs an engine whose service gets the audio in steps; `late` comes after the answer. */
async function run(engine: "cohere" | "groq", parts = 1) {
  const progress: SttProgress[] = [];
  let late: (() => void) | undefined;
  m.invoke.mockImplementation(async (command: string, args: { onProgress: { onmessage: Report } }) => {
    if (command === "stt_keys_list") return { cohere: [key], groq: [key], gemini: [] };
    const report = args.onProgress.onmessage;
    for (const sent of [0, 500, 504, 999, 1000]) report({ sent, total: 1000 });
    late = () => report({ sent: 700, total: 1000 });
    return { status: 200, body: JSON.stringify({ text: "salam" }), retryAfter: null };
  });
  const runner = engine === "cohere" ? runCohere : runGroq;
  const result = await runner({
    prepared: prepared(parts),
    settings: { ...DEFAULT_STT_SETTINGS, engine },
    control: { cancelled: false },
    onProgress: (p) => progress.push(p),
    onText: () => {},
  });
  const seen = progress.length;
  late?.();
  return { result, progress, lateCount: progress.length - seen };
}

describe.each(["cohere", "groq"] as const)("%s upload", (engine) => {
  beforeEach(() => {
    m.invoke.mockReset();
    resetUsage();
  });

  it("shows what was sent, then waits for the model once all of it was sent", async () => {
    const { result, progress, lateCount } = await run(engine);
    expect(result.text).toBe("salam");
    expect(progress.map((p) => (p.stage === "upload" ? p.percent : p.stage))).toEqual([0, 0, 50, 99, "transcribe"]);
    // A report that arrives after the answer must not bring the upload back.
    expect(lateCount).toBe(0);
  });

  it("names the part it sends", async () => {
    const { progress } = await run(engine, 2);
    expect(progress.filter((p) => p.stage === "transcribe")).toMatchObject([
      { part: 1, parts: 2 },
      { part: 2, parts: 2 },
    ]);
  });
});
