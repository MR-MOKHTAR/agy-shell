import { create } from "zustand";
import { appdataRead, appdataReadJson, appdataRemove, appdataWrite, appdataWriteJson } from "@/lib/batch-api";
import { countWords } from "@/lib/jobs/chunking";
import {
  type AddLibraryItemMeta,
  type CreateCollectionInput,
  type DuplicateQuery,
  type LibraryCollection,
  type LibraryIndex,
  type LibraryItem,
  type LibraryStats,
  newSafeId,
} from "./types";

const INDEX_REL = "library/index.json";
const itemTextRel = (id: string) => `library/items/${id}.md`;

const INDEX_DEBOUNCE_MS = 250;
const TEXT_CACHE_LIMIT = 20;

// ---------------------------------------------------------------------------
// Small in-memory LRU cache for item texts
// ---------------------------------------------------------------------------

const textCache = new Map<string, string>();

function cacheGet(id: string): string | undefined {
  if (!textCache.has(id)) return undefined;
  const val = textCache.get(id)!;
  textCache.delete(id);
  textCache.set(id, val);
  return val;
}

function cacheSet(id: string, text: string): void {
  if (textCache.has(id)) {
    textCache.delete(id);
  } else if (textCache.size >= TEXT_CACHE_LIMIT) {
    const oldest = textCache.keys().next().value;
    if (oldest !== undefined) textCache.delete(oldest);
  }
  textCache.set(id, text);
}

function cacheDelete(id: string): void {
  textCache.delete(id);
}

// ---------------------------------------------------------------------------
// Debounced, serialized index writer (never two writes in flight)
// ---------------------------------------------------------------------------

let indexDirty = false;
let indexTimer: ReturnType<typeof setTimeout> | null = null;
let indexInflight: Promise<void> | null = null;
let loadPromise: Promise<void> | null = null;

function runIndexWriteLoop(): Promise<void> {
  if (indexInflight) return indexInflight;
  indexInflight = (async () => {
    try {
      while (indexDirty) {
        indexDirty = false;
        const { collections, items } = useLibrary.getState();
        const payload: LibraryIndex = { version: 1, collections, items };
        try {
          await appdataWriteJson(INDEX_REL, payload);
        } catch (err) {
          console.warn("Failed to write library index:", err);
        }
      }
    } finally {
      indexInflight = null;
      if (indexDirty && !indexTimer) {
        scheduleIndexWrite();
      }
    }
  })();
  return indexInflight;
}

function scheduleIndexWrite(): void {
  indexDirty = true;
  if (indexTimer !== null) {
    clearTimeout(indexTimer);
  }
  indexTimer = setTimeout(() => {
    indexTimer = null;
    void runIndexWriteLoop();
  }, INDEX_DEBOUNCE_MS);
}

async function flushIndexWrite(): Promise<void> {
  if (indexTimer !== null) {
    clearTimeout(indexTimer);
    indexTimer = null;
  }
  while (indexDirty || indexInflight) {
    if (indexInflight) {
      await indexInflight;
    }
    if (indexDirty) {
      await runIndexWriteLoop();
    }
  }
}

// ---------------------------------------------------------------------------
// Zustand store (not persisted to localStorage; backed by app-data files)
// ---------------------------------------------------------------------------

export type LibraryCollectionFilter = "all" | "transcribe" | "translate" | "chat" | "favorites";
export type LibraryCollectionSort = "newest" | "name";

interface LibraryState {
  loaded: boolean;
  loading: boolean;
  collections: LibraryCollection[];
  items: LibraryItem[];

  /** Ephemeral UI browse state shared between the sidebar Library section and LibraryView. */
  collectionQuery: string;
  collectionFilter: LibraryCollectionFilter;
  collectionSort: LibraryCollectionSort;
  setCollectionQuery: (query: string) => void;
  setCollectionFilter: (filter: LibraryCollectionFilter) => void;
  setCollectionSort: (sort: LibraryCollectionSort) => void;
  clearCollectionFilters: () => void;

  /** Load the library index from app-data once on startup. */
  load: () => Promise<void>;
  /** Create a new collection (one per batch job, or manual) and persist the index. */
  createCollection: (partial: CreateCollectionInput) => LibraryCollection;
  /** Write an item's text file to app-data, add it to the index, and return the item. */
  addItem: (meta: AddLibraryItemMeta, text: string) => Promise<LibraryItem>;
  /** Replace an existing item's text on disk and refresh its word/char counts. */
  updateItemText: (id: string, text: string) => Promise<void>;
  /** Update item metadata (title, favorite, tags, etc.). */
  patchItem: (id: string, patch: Partial<Omit<LibraryItem, "id">>) => void;
  /** Update collection metadata (title, pinned, etc.). */
  patchCollection: (id: string, patch: Partial<Omit<LibraryCollection, "id">>) => void;
  /** Delete an item and its markdown file on disk. */
  deleteItem: (id: string) => Promise<void>;
  /** Delete a collection and all of its items and text files on disk. */
  deleteCollection: (id: string) => Promise<void>;
  /** Read an item's text from the LRU cache or app-data storage. */
  readItemText: (id: string) => Promise<string>;
  /** Check whether a source file already has an output for the same kind/language. */
  findDuplicate: (query: DuplicateQuery) => LibraryItem | undefined;
  /** Aggregate library counts and word totals. */
  stats: () => LibraryStats;
  /** Flush any debounced index writes immediately. */
  flush: () => Promise<void>;
}

export const useLibrary = create<LibraryState>((set, get) => ({
  loaded: false,
  loading: false,
  collections: [],
  items: [],

  collectionQuery: "",
  collectionFilter: "all",
  collectionSort: "newest",
  setCollectionQuery: (collectionQuery) => set({ collectionQuery }),
  setCollectionFilter: (collectionFilter) => set({ collectionFilter }),
  setCollectionSort: (collectionSort) => set({ collectionSort }),
  clearCollectionFilters: () => set({ collectionQuery: "", collectionFilter: "all" }),

  load: async () => {
    if (get().loaded) return;
    if (loadPromise) return loadPromise;

    set({ loading: true });
    loadPromise = (async () => {
      try {
        const index = await appdataReadJson<LibraryIndex>(INDEX_REL);
        const collections = Array.isArray(index?.collections) ? index.collections : [];
        const items = Array.isArray(index?.items) ? index.items : [];
        set({ collections, items, loaded: true });
      } catch (err) {
        console.warn("Failed to load library index:", err);
        set({ collections: [], items: [], loaded: true });
      } finally {
        set({ loading: false });
        loadPromise = null;
      }
    })();

    return loadPromise;
  },

  createCollection: (partial) => {
    const now = Date.now();
    const collection: LibraryCollection = {
      id: partial.id ?? newSafeId(),
      title: partial.title.trim() || partial.kind,
      kind: partial.kind,
      jobId: partial.jobId,
      sourceRoot: partial.sourceRoot,
      language: partial.language,
      createdAt: now,
      updatedAt: now,
      itemIds: [],
      pinned: partial.pinned,
    };
    set((s) => ({
      collections: [collection, ...s.collections],
    }));
    scheduleIndexWrite();
    return collection;
  },

  addItem: async (meta, text) => {
    const now = Date.now();
    const id = meta.id ?? newSafeId();
    const words = countWords(text);
    const chars = text.length;

    // Write the content file first so a storage failure never leaves a dangling index entry.
    await appdataWrite(itemTextRel(id), text);
    cacheSet(id, text);

    const item: LibraryItem = {
      ...meta,
      id,
      words,
      chars,
      createdAt: now,
      updatedAt: now,
    };

    set((s) => ({
      items: [...s.items, item],
      collections: s.collections.map((c) =>
        c.id === item.collectionId
          ? {
              ...c,
              updatedAt: now,
              itemIds: c.itemIds.includes(id) ? c.itemIds : [...c.itemIds, id],
            }
          : c,
      ),
    }));
    scheduleIndexWrite();
    return item;
  },

  updateItemText: async (id, text) => {
    const exists = get().items.some((it) => it.id === id);
    if (!exists) return;

    await appdataWrite(itemTextRel(id), text);
    cacheSet(id, text);

    const now = Date.now();
    const words = countWords(text);
    const chars = text.length;
    set((s) => ({
      items: s.items.map((it) => (it.id === id ? { ...it, words, chars, updatedAt: now } : it)),
    }));
    scheduleIndexWrite();
  },

  patchItem: (id, patch) => {
    const now = Date.now();
    set((s) => ({
      items: s.items.map((it) => (it.id === id ? { ...it, ...patch, id, updatedAt: now } : it)),
    }));
    scheduleIndexWrite();
  },

  patchCollection: (id, patch) => {
    const now = Date.now();
    set((s) => ({
      collections: s.collections.map((c) => (c.id === id ? { ...c, ...patch, id, updatedAt: now } : c)),
    }));
    scheduleIndexWrite();
  },

  deleteItem: async (id) => {
    cacheDelete(id);
    set((s) => ({
      items: s.items.filter((it) => it.id !== id),
      collections: s.collections.map((c) =>
        c.itemIds.includes(id)
          ? { ...c, itemIds: c.itemIds.filter((itemId) => itemId !== id), updatedAt: Date.now() }
          : c,
      ),
    }));
    scheduleIndexWrite();
    try {
      await appdataRemove(itemTextRel(id));
    } catch (err) {
      console.warn(`Failed to remove library item file ${id}:`, err);
    }
  },

  deleteCollection: async (id) => {
    const state = get();
    const col = state.collections.find((c) => c.id === id);
    const itemIds = new Set<string>([
      ...(col?.itemIds ?? []),
      ...state.items.filter((it) => it.collectionId === id).map((it) => it.id),
    ]);

    for (const itemId of itemIds) {
      cacheDelete(itemId);
    }

    set((s) => ({
      collections: s.collections.filter((c) => c.id !== id),
      items: s.items.filter((it) => !itemIds.has(it.id)),
    }));
    scheduleIndexWrite();

    for (const itemId of itemIds) {
      try {
        await appdataRemove(itemTextRel(itemId));
      } catch (err) {
        console.warn(`Failed to remove library item file ${itemId}:`, err);
      }
    }
  },

  readItemText: async (id) => {
    const cached = cacheGet(id);
    if (cached !== undefined) return cached;
    const raw = await appdataRead(itemTextRel(id));
    const text = raw ?? "";
    cacheSet(id, text);
    return text;
  },

  findDuplicate: (query) => {
    const targetPath = query.sourcePath.trim();
    if (!targetPath) return undefined;
    const targetLang = (query.language ?? "").trim().toLowerCase();
    const targetMtime = query.sourceMtime ?? null;

    return get().items.find((it) => {
      if (it.kind !== query.kind) return false;
      if (it.sourcePath !== targetPath) return false;
      if (query.sourceSize !== undefined && it.sourceSize !== query.sourceSize) return false;
      if (targetMtime !== null && (it.sourceMtime ?? null) !== targetMtime) return false;
      if (query.kind === "translation" || query.language !== undefined) {
        const itemLang = (it.language ?? "").trim().toLowerCase();
        if (itemLang !== targetLang) return false;
      }
      return true;
    });
  },

  stats: () => {
    const { collections, items } = get();
    let totalWords = 0;
    let totalChars = 0;
    for (const it of items) {
      totalWords += it.words;
      totalChars += it.chars;
    }
    return {
      collections: collections.length,
      items: items.length,
      totalWords,
      totalChars,
    };
  },

  flush: flushIndexWrite,
}));
