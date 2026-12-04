/**
 * Data types for the in-app output library stored under `<app_data_dir>/library/`.
 */

export type LibraryCollectionKind = "transcribe" | "translate" | "chat";
export type LibraryItemKind = "transcript" | "translation" | "chat";

export interface LibraryCollection {
  id: string;
  title: string;
  kind: LibraryCollectionKind;
  jobId?: string;
  sourceRoot?: string;
  language?: string;
  createdAt: number;
  updatedAt: number;
  itemIds: string[];
  pinned?: boolean;
}

export interface LibraryItem {
  id: string;
  collectionId: string;
  title: string;
  kind: LibraryItemKind;
  sourceName: string;
  sourcePath?: string;
  sourceSize?: number;
  sourceMtime?: number;
  relDir?: string;
  language?: string;
  model?: string;
  durationSecs?: number;
  pages?: number;
  words: number;
  chars: number;
  createdAt: number;
  updatedAt: number;
  favorite?: boolean;
  tags?: string[];
  sourceMessageId?: string;
}

export interface LibraryIndex {
  version: 1;
  collections: LibraryCollection[];
  items: LibraryItem[];
}

export interface DuplicateQuery {
  sourcePath: string;
  sourceSize?: number;
  sourceMtime?: number | null;
  kind: LibraryItemKind;
  language?: string;
}

export interface LibraryStats {
  collections: number;
  items: number;
  totalWords: number;
  totalChars: number;
}

export type CreateCollectionInput = {
  id?: string;
  title: string;
  kind: LibraryCollectionKind;
  jobId?: string;
  sourceRoot?: string;
  language?: string;
  pinned?: boolean;
};

export type AddLibraryItemMeta = Omit<LibraryItem, "id" | "words" | "chars" | "createdAt" | "updatedAt"> & {
  id?: string;
};

/** Generate an app-data-safe identifier matching `[A-Za-z0-9._-]+`. */
export function newSafeId(): string {
  return crypto.randomUUID().replace(/-/g, "");
}
