import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { useJobs } from "@/lib/jobs/store";
import { useLibrary } from "@/lib/library/store";
import type { LibraryCollection, LibraryItem } from "@/lib/library/types";
import { useApp } from "@/lib/store";
import type { CollectionCardEntry } from "./LibraryCollectionsPane";

export function orderedItemsForCollection(
  collection: LibraryCollection,
  allItems: LibraryItem[],
): LibraryItem[] {
  const byId = new Map<string, LibraryItem>();
  for (const it of allItems) {
    if (it.collectionId === collection.id) byId.set(it.id, it);
  }
  const ordered: LibraryItem[] = [];
  const seen = new Set<string>();
  for (const id of collection.itemIds) {
    const it = byId.get(id);
    if (it) {
      ordered.push(it);
      seen.add(id);
    }
  }
  for (const it of byId.values()) {
    if (!seen.has(it.id)) ordered.push(it);
  }
  return ordered;
}

/**
 * Shared library collections filtering, sorting, and active-selection hook used by
 * both the Library sidebar section and `LibraryView` (compact selector when sidebar is collapsed).
 */
export function useLibraryCollections() {
  const { i18n } = useTranslation();
  const collections = useLibrary((s) => s.collections);
  const items = useLibrary((s) => s.items);
  const query = useLibrary((s) => s.collectionQuery);
  const filter = useLibrary((s) => s.collectionFilter);
  const sort = useLibrary((s) => s.collectionSort);
  const setQuery = useLibrary((s) => s.setCollectionQuery);
  const setFilter = useLibrary((s) => s.setCollectionFilter);
  const setSort = useLibrary((s) => s.setCollectionSort);
  const clearFilters = useLibrary((s) => s.clearCollectionFilters);
  const patchCollection = useLibrary((s) => s.patchCollection);

  const jobs = useJobs((s) => s.jobs);
  const libraryCollectionId = useApp((s) => s.libraryCollectionId);
  const openLibrary = useApp((s) => s.openLibrary);
  const openJob = useApp((s) => s.openJob);

  const existingJobIds = useMemo(() => new Set(jobs.map((j) => j.id)), [jobs]);

  const itemsByCollection = useMemo(() => {
    const map = new Map<string, LibraryItem[]>();
    for (const col of collections) {
      map.set(col.id, orderedItemsForCollection(col, items));
    }
    return map;
  }, [collections, items]);

  const filteredEntries = useMemo<CollectionCardEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const out: CollectionCardEntry[] = [];

    for (const col of collections) {
      const colItems = itemsByCollection.get(col.id) ?? [];

      if (filter === "favorites") {
        if (!colItems.some((it) => it.favorite)) continue;
      } else if (filter !== "all" && col.kind !== filter) {
        continue;
      }

      if (q) {
        const titleMatches = col.title.toLowerCase().includes(q);
        const itemMatches = colItems.some(
          (it) =>
            it.title.toLowerCase().includes(q) ||
            (it.sourceName ?? "").toLowerCase().includes(q) ||
            (it.relDir ?? "").toLowerCase().includes(q),
        );
        if (!titleMatches && !itemMatches) continue;
      }

      const visibleItems = filter === "favorites" ? colItems.filter((it) => it.favorite) : colItems;
      const totalWords = visibleItems.reduce((acc, it) => acc + it.words, 0);
      out.push({
        collection: col,
        itemCount: visibleItems.length,
        totalWords,
        hasJob: !!col.jobId && existingJobIds.has(col.jobId),
      });
    }

    const locale = i18n.language || "fa";
    out.sort((a, b) => {
      const pinDiff = Number(!!b.collection.pinned) - Number(!!a.collection.pinned);
      if (pinDiff !== 0) return pinDiff;
      if (sort === "name") {
        return a.collection.title.localeCompare(b.collection.title, locale, {
          numeric: true,
          sensitivity: "base",
        });
      }
      return b.collection.updatedAt - a.collection.updatedAt;
    });

    return out;
  }, [collections, itemsByCollection, filter, query, sort, existingJobIds, i18n.language]);

  const activeCollection = useMemo(() => {
    const found = filteredEntries.find((e) => e.collection.id === libraryCollectionId)?.collection;
    return found ?? filteredEntries[0]?.collection ?? null;
  }, [filteredEntries, libraryCollectionId]);

  const onPinToggle = (id: string) => {
    const col = collections.find((c) => c.id === id);
    if (col) patchCollection(id, { pinned: !col.pinned });
  };

  const onRename = (id: string, title: string) => patchCollection(id, { title });

  const onSelect = (id: string) => {
    openLibrary(id);
  };

  const onOpenJob = (jobId: string) => openJob(jobId);

  return {
    collections,
    items,
    existingJobIds,
    itemsByCollection,
    filteredEntries,
    activeCollection,
    selectedId: activeCollection?.id ?? null,
    query,
    filter,
    sort,
    setQuery,
    setFilter,
    setSort,
    clearFilters,
    onSelect,
    onPinToggle,
    onRename,
    onOpenJob,
  };
}
