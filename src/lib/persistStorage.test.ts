import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createDebouncedStorage, type StorageBackend } from "./persistStorage";

function memoryBackend(): StorageBackend & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

function quotaError() {
  return new DOMException("full", "QuotaExceededError");
}

describe("createDebouncedStorage", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("writes once after the delay, with the newest value", () => {
    const backend = memoryBackend();
    const setItem = vi.spyOn(backend, "setItem");
    const storage = createDebouncedStorage<{ n: number }>({ backend, delay: 750 });
    storage.setItem("k", { state: { n: 1 }, version: 1 });
    storage.setItem("k", { state: { n: 2 }, version: 1 });
    vi.advanceTimersByTime(749);
    expect(setItem).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(setItem).toHaveBeenCalledOnce();
    expect(JSON.parse(backend.data.get("k")!)).toEqual({ state: { n: 2 }, version: 1 });
  });

  it("flush writes at once and leaves nothing pending", () => {
    const backend = memoryBackend();
    const storage = createDebouncedStorage<{ n: number }>({ backend });
    storage.setItem("k", { state: { n: 3 }, version: 1 });
    expect(storage.pending).toBe(true);
    storage.flush();
    expect(storage.pending).toBe(false);
    expect(JSON.parse(backend.data.get("k")!).state.n).toBe(3);
  });

  it("slims the state only when writing", () => {
    const backend = memoryBackend();
    type State = { n: number; big?: string };
    const prepare = vi.fn((s: State): State => ({ n: s.n }));
    const storage = createDebouncedStorage<State>({ backend, prepare });
    storage.setItem("k", { state: { n: 1, big: "x" }, version: 1 });
    storage.setItem("k", { state: { n: 2, big: "y" }, version: 1 });
    expect(prepare).not.toHaveBeenCalled();
    storage.flush();
    expect(prepare).toHaveBeenCalledOnce();
    expect(JSON.parse(backend.data.get("k")!).state).toEqual({ n: 2 });
  });

  it("reports a full storage once, and again only after a write succeeds", () => {
    const backend = memoryBackend();
    let full = true;
    vi.spyOn(backend, "setItem").mockImplementation((k, v) => {
      if (full) throw quotaError();
      backend.data.set(k, v);
    });
    const onQuotaExceeded = vi.fn();
    const storage = createDebouncedStorage<{ n: number }>({ backend, onQuotaExceeded });
    for (let n = 0; n < 3; n++) {
      storage.setItem("k", { state: { n }, version: 1 });
      expect(() => storage.flush()).not.toThrow();
    }
    expect(onQuotaExceeded).toHaveBeenCalledOnce();
    full = false;
    storage.setItem("k", { state: { n: 9 }, version: 1 });
    storage.flush();
    full = true;
    storage.setItem("k", { state: { n: 10 }, version: 1 });
    storage.flush();
    expect(onQuotaExceeded).toHaveBeenCalledTimes(2);
  });

  it("never throws on a broken read or write", () => {
    const onError = vi.fn();
    const backend: StorageBackend = {
      getItem: () => "{not json",
      setItem: () => {
        throw new Error("disk");
      },
      removeItem: () => {
        throw new Error("disk");
      },
    };
    const storage = createDebouncedStorage<{ n: number }>({ backend, onError });
    expect(storage.getItem("k")).toBeNull();
    storage.setItem("k", { state: { n: 1 }, version: 1 });
    expect(() => storage.flush()).not.toThrow();
    expect(() => storage.removeItem("k")).not.toThrow();
    expect(onError.mock.calls.map((c) => c[1])).toEqual(["read", "write", "write"]);
  });
});
