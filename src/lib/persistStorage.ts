import type { PersistStorage, StorageValue } from "zustand/middleware";

/** The part of the Web Storage API that the persisted store uses. */
export type StorageBackend = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface DebouncedStorageOptions<S> {
  /** How long to wait after the last change before writing, in ms. */
  delay?: number;
  /** Runs once per write, just before the value is turned into JSON, to slim it down. */
  prepare?: (state: S) => S;
  /** Where to read and write. Defaults to `localStorage` when it exists. */
  backend?: StorageBackend | null;
  /** Called once when a write fails because storage is full; called again only after a write succeeds. */
  onQuotaExceeded?: (error: unknown) => void;
  /** Called for any other failed read or write. */
  onError?: (error: unknown, op: "read" | "write") => void;
}

export interface DebouncedStorage<S> extends PersistStorage<S> {
  /** Writes the pending value now, if there is one. */
  flush: () => void;
  /** True while a change waits to be written. */
  readonly pending: boolean;
}

export function isQuotaError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { name?: string; code?: number };
  return (
    e.name === "QuotaExceededError" ||
    e.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    e.code === 22 ||
    e.code === 1014
  );
}

function defaultBackend(): StorageBackend | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * A zustand `PersistStorage` that keeps the newest value in memory and writes it as JSON
 * at most once per `delay`, instead of on every change. Errors never reach the store:
 * a full storage is reported once through `onQuotaExceeded` and the app keeps running.
 */
export function createDebouncedStorage<S>(options: DebouncedStorageOptions<S> = {}): DebouncedStorage<S> {
  const delay = options.delay ?? 750;
  const backend = options.backend === undefined ? defaultBackend() : options.backend;
  let queued: { name: string; value: StorageValue<S> } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let quotaReported = false;

  const write = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    const next = queued;
    queued = null;
    if (!next || !backend) return;
    try {
      const state = options.prepare ? options.prepare(next.value.state) : next.value.state;
      backend.setItem(next.name, JSON.stringify({ ...next.value, state }));
      quotaReported = false;
    } catch (error) {
      if (isQuotaError(error)) {
        if (!quotaReported) {
          quotaReported = true;
          options.onQuotaExceeded?.(error);
        }
      } else {
        options.onError?.(error, "write");
      }
    }
  };

  return {
    getItem(name) {
      if (!backend) return null;
      try {
        const raw = backend.getItem(name);
        return raw ? (JSON.parse(raw) as StorageValue<S>) : null;
      } catch (error) {
        options.onError?.(error, "read");
        return null;
      }
    },
    setItem(name, value) {
      queued = { name, value };
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(write, delay);
    },
    removeItem(name) {
      if (queued?.name === name) queued = null;
      try {
        backend?.removeItem(name);
      } catch (error) {
        options.onError?.(error, "write");
      }
    },
    flush: write,
    get pending() {
      return queued !== null;
    },
  };
}
