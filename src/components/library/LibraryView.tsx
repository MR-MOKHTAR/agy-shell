import { join } from "@tauri-apps/api/path";
import { openPath } from "@tauri-apps/plugin-opener";
import { AudioLines, BookOpenText, FolderOpen, FolderSync, Languages, LibraryBig } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { formatCount } from "@/components/batch/batch-format";
import { ExportCollectionDialog } from "@/components/batch/ExportCollectionDialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useElementWidth } from "@/hooks/useElementWidth";
import { inTauri } from "@/lib/agy";
import { appdataRoot, appdataSize } from "@/lib/batch-api";
import { useJobs } from "@/lib/jobs/store";
import { useLibrary } from "@/lib/library/store";
import type { LibraryCollection, LibraryItem } from "@/lib/library/types";
import { formatSize } from "@/lib/rtl";
import { useApp } from "@/lib/store";
import {
  LibraryCollectionsPane,
  LibraryCollectionsSelector,
  type CollectionCardEntry,
  type LibraryFilter,
  type LibrarySort,
} from "./LibraryCollectionsPane";
import { LibraryItemsPane } from "./LibraryItemsPane";
import { LibraryReaderPane } from "./LibraryReaderPane";

type NarrowPane = "collections" | "items" | "reader";
type LayoutMode = "wide" | "medium" | "narrow";

function orderedItemsForCollection(collection: LibraryCollection, allItems: LibraryItem[]): LibraryItem[] {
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

export function LibraryView() {
  const { t, i18n } = useTranslation();
  const reducedMotion = useReducedMotion();
  const [containerRef, containerWidth] = useElementWidth(960);

  const layoutMode: LayoutMode =
    containerWidth >= 1100 ? "wide" : containerWidth >= 760 ? "medium" : "narrow";

  const collections = useLibrary((s) => s.collections);
  const items = useLibrary((s) => s.items);
  const readItemText = useLibrary((s) => s.readItemText);
  const patchCollection = useLibrary((s) => s.patchCollection);
  const patchItem = useLibrary((s) => s.patchItem);
  const deleteCollection = useLibrary((s) => s.deleteCollection);
  const deleteItem = useLibrary((s) => s.deleteItem);

  const jobs = useJobs((s) => s.jobs);
  const libraryCollectionId = useApp((s) => s.libraryCollectionId);
  const libraryItemId = useApp((s) => s.libraryItemId);
  const openBatchWizard = useApp((s) => s.openBatchWizard);
  const openJob = useApp((s) => s.openJob);

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const [sort, setSort] = useState<LibrarySort>("newest");
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(
    libraryCollectionId ?? collections[0]?.id ?? null,
  );
  const [selectedItemId, setSelectedItemId] = useState<string | null>(libraryItemId ?? null);
  const [narrowPane, setNarrowPane] = useState<NarrowPane>(libraryItemId ? "reader" : "collections");
  const [itemsCollapsed, setItemsCollapsed] = useState(false);
  const [text, setText] = useState("");
  const [loadingText, setLoadingText] = useState(false);
  const [storageBytes, setStorageBytes] = useState<number | null>(null);

  const [exportCollectionId, setExportCollectionId] = useState<string | null>(null);
  const [deletingCollection, setDeletingCollection] = useState<LibraryCollection | null>(null);
  const [deletingItem, setDeletingItem] = useState<LibraryItem | null>(null);

  const existingJobIds = useMemo(() => new Set(jobs.map((j) => j.id)), [jobs]);

  // Sync external navigation targets (e.g. "Open in library" from JobView or AssistantMessage toast).
  useEffect(() => {
    if (libraryCollectionId && collections.some((c) => c.id === libraryCollectionId)) {
      setSelectedCollectionId(libraryCollectionId);
      if (libraryItemId && items.some((it) => it.id === libraryItemId)) {
        setSelectedItemId(libraryItemId);
        setNarrowPane("reader");
      } else {
        setNarrowPane("items");
      }
      useApp.setState({ libraryCollectionId: null, libraryItemId: null });
    }
  }, [libraryCollectionId, libraryItemId, collections, items]);

  // Measure library storage usage whenever counts change.
  useEffect(() => {
    let alive = true;
    void appdataSize("library")
      .then((size) => {
        if (alive) setStorageBytes(size);
      })
      .catch(() => {
        if (alive) setStorageBytes(0);
      });
    return () => {
      alive = false;
    };
  }, [collections.length, items.length]);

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
        return a.collection.title.localeCompare(b.collection.title, locale, { numeric: true, sensitivity: "base" });
      }
      return b.collection.updatedAt - a.collection.updatedAt;
    });

    return out;
  }, [collections, itemsByCollection, filter, query, sort, existingJobIds, i18n.language]);

  const activeCollection = useMemo(() => {
    const found = filteredEntries.find((e) => e.collection.id === selectedCollectionId)?.collection;
    return found ?? filteredEntries[0]?.collection ?? null;
  }, [filteredEntries, selectedCollectionId]);

  const displayedItems = useMemo(() => {
    if (!activeCollection) return [];
    const all = itemsByCollection.get(activeCollection.id) ?? [];
    let list = filter === "favorites" ? all.filter((it) => it.favorite) : all;
    const q = query.trim().toLowerCase();
    if (q && !activeCollection.title.toLowerCase().includes(q)) {
      const matching = list.filter(
        (it) =>
          it.title.toLowerCase().includes(q) ||
          (it.sourceName ?? "").toLowerCase().includes(q) ||
          (it.relDir ?? "").toLowerCase().includes(q),
      );
      if (matching.length > 0) list = matching;
    }
    return list;
  }, [activeCollection, itemsByCollection, filter, query]);

  const activeItem = useMemo(
    () => displayedItems.find((it) => it.id === selectedItemId) ?? displayedItems[0] ?? null,
    [displayedItems, selectedItemId],
  );

  // Load markdown content for the active item.
  useEffect(() => {
    if (!activeItem) {
      setText("");
      setLoadingText(false);
      return;
    }
    let alive = true;
    setLoadingText(true);
    void readItemText(activeItem.id)
      .then((content) => {
        if (alive) setText(content);
      })
      .finally(() => {
        if (alive) setLoadingText(false);
      });
    return () => {
      alive = false;
    };
  }, [activeItem?.id, readItemText]);

  const totalWords = useMemo(() => items.reduce((acc, it) => acc + it.words, 0), [items]);

  const handleOpenLibraryFolder = async () => {
    if (!inTauri) {
      toast.info(t("batch.library.footer.openFolderDesktopOnly"));
      return;
    }
    try {
      const root = await appdataRoot();
      const libDir = await join(root, "library");
      await openPath(libDir);
    } catch (err) {
      toast.error(t("batch.library.footer.openFolderFailed"), { description: String(err) });
    }
  };

  const confirmDeleteCollection = async () => {
    if (!deletingCollection) return;
    const targetId = deletingCollection.id;
    await deleteCollection(targetId);
    setDeletingCollection(null);
    if (selectedCollectionId === targetId) {
      setSelectedCollectionId(null);
      setSelectedItemId(null);
    }
    toast.success(t("batch.library.collection.deletedToast"));
  };

  const confirmDeleteItem = async () => {
    if (!deletingItem) return;
    const targetId = deletingItem.id;
    await deleteItem(targetId);
    setDeletingItem(null);
    if (selectedItemId === targetId) {
      setSelectedItemId(null);
    }
    toast.success(t("batch.library.item.deletedToast"));
  };

  if (collections.length === 0) {
    return (
      <main ref={containerRef} className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-6">
          <motion.div
            initial={reducedMotion ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="flex max-w-md flex-col items-center text-center"
          >
            {/* Friendly icon illustration */}
            <div className="relative mb-5 flex items-center justify-center">
              <span
                className="grid size-11 -translate-x-5 rotate-[-10deg] place-items-center rounded-2xl border border-border bg-card text-primary/80 shadow-xs"
                aria-hidden
              >
                <AudioLines className="size-5" />
              </span>
              <span
                className="relative z-10 grid size-16 place-items-center rounded-2xl border border-primary/35 bg-primary/12 text-primary shadow-sm"
                aria-hidden
              >
                <LibraryBig className="size-8" />
              </span>
              <span
                className="grid size-11 translate-x-5 rotate-[10deg] place-items-center rounded-2xl border border-border bg-card text-success/85 shadow-xs"
                aria-hidden
              >
                <Languages className="size-5" />
              </span>
            </div>

            <h1 className="text-lg font-bold text-foreground">{t("batch.library.emptyTitle")}</h1>
            <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{t("batch.library.emptyHint")}</p>
            <Button className="mt-5 h-10 rounded-xl px-5" onClick={() => openBatchWizard()}>
              <FolderSync className="size-4" />
              {t("batch.library.newBatch")}
            </Button>
          </motion.div>
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-card/75 px-5 py-2 text-[0.6875rem] text-muted-foreground tabular-nums">
          <span className="flex items-center gap-1.5">
            <BookOpenText className="size-3.5 text-primary/75" />
            {t("batch.library.footer.summary", {
              items: formatCount(0),
              words: formatCount(0),
              size: formatSize(storageBytes ?? 0),
            })}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-6.5 rounded-lg text-[0.6875rem] text-muted-foreground hover:text-foreground"
            onClick={() => void handleOpenLibraryFolder()}
          >
            <FolderOpen className="size-3.5" />
            {t("batch.library.footer.openFolder")}
          </Button>
        </footer>
      </main>
    );
  }

  // Container-width responsive pane visibility (measured via ResizeObserver):
  // - Wide (>= 1100px): Collections (240px) | Items (280px, collapsible) | Reader (flex, min 460px)
  // - Medium (760–1099px): Items (280px, collapsible) with compact Collections popover | Reader (flex)
  // - Narrow (< 760px): 1 pane at a time with back buttons (collections -> items -> reader)
  const isWide = layoutMode === "wide";
  const isMedium = layoutMode === "medium";
  const isNarrow = layoutMode === "narrow";

  const showCollectionsPane = isWide || (isNarrow && narrowPane === "collections");
  const showItemsPane = isNarrow ? narrowPane === "items" : !itemsCollapsed;
  const showReaderPane = !isNarrow || narrowPane === "reader";

  const activeCollectionHasJob = !!activeCollection?.jobId && existingJobIds.has(activeCollection.jobId);

  const collectionsSharedProps = {
    entries: filteredEntries,
    selectedId: activeCollection?.id ?? null,
    query,
    filter,
    sort,
    onQueryChange: setQuery,
    onFilterChange: setFilter,
    onSortChange: setSort,
    onSelect: (id: string) => {
      setSelectedCollectionId(id);
      setSelectedItemId(null);
      setNarrowPane("items");
      if (isWide && itemsCollapsed) setItemsCollapsed(false);
    },
    onPinToggle: (id: string) => {
      const col = collections.find((c) => c.id === id);
      if (col) patchCollection(id, { pinned: !col.pinned });
    },
    onRename: (id: string, title: string) => patchCollection(id, { title }),
    onExport: (id: string) => setExportCollectionId(id),
    onOpenJob: (jobId: string) => openJob(jobId),
    onDelete: (col: LibraryCollection) => setDeletingCollection(col),
    onClearFilters: () => {
      setQuery("");
      setFilter("all");
    },
  };

  return (
    <main ref={containerRef} className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Multi-pane workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {showCollectionsPane && (
          <LibraryCollectionsPane
            {...collectionsSharedProps}
            className={isWide ? "w-[240px] shrink-0" : "flex-1 border-e-0"}
          />
        )}

        {showItemsPane && (
          <LibraryItemsPane
            collection={activeCollection}
            items={displayedItems}
            selectedItemId={activeItem?.id ?? null}
            hasJob={activeCollectionHasJob}
            showBackButton={isNarrow}
            onBack={() => setNarrowPane("collections")}
            collectionSelector={
              isMedium ? (
                <LibraryCollectionsSelector
                  {...collectionsSharedProps}
                  activeCollection={activeCollection}
                  itemCount={displayedItems.length}
                />
              ) : undefined
            }
            onSelectItem={(id) => {
              setSelectedItemId(id);
              setNarrowPane("reader");
            }}
            onToggleFavorite={(id) => {
              const it = items.find((x) => x.id === id);
              if (it) patchItem(id, { favorite: !it.favorite });
            }}
            onExportCollection={() => {
              if (activeCollection) setExportCollectionId(activeCollection.id);
            }}
            onOpenJob={() => {
              if (activeCollection?.jobId) openJob(activeCollection.jobId);
            }}
            className={isNarrow ? "flex-1 border-e-0" : "w-[280px] shrink-0"}
          />
        )}

        {showReaderPane && (
          <LibraryReaderPane
            item={activeItem}
            text={text}
            loading={loadingText}
            showBackButton={isNarrow}
            onBack={() => setNarrowPane("items")}
            showItemsToggle={!isNarrow}
            itemsCollapsed={itemsCollapsed}
            onToggleItemsPane={() => setItemsCollapsed((v) => !v)}
            onRename={(nextTitle) => {
              if (activeItem) patchItem(activeItem.id, { title: nextTitle });
            }}
            onToggleFavorite={() => {
              if (activeItem) patchItem(activeItem.id, { favorite: !activeItem.favorite });
            }}
            onDelete={() => {
              if (activeItem) setDeletingItem(activeItem);
            }}
            className={isWide && !itemsCollapsed ? "min-w-[460px] flex-1" : "min-w-0 flex-1"}
          />
        )}
      </div>

      {/* Footer status bar */}
      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-card/75 px-5 py-2 text-[0.6875rem] text-muted-foreground tabular-nums">
        <span className="flex items-center gap-1.5">
          <LibraryBig className="size-3.5 text-primary/80" />
          {t("batch.library.footer.summary", {
            items: formatCount(items.length),
            words: formatCount(totalWords),
            size: formatSize(storageBytes ?? 0),
          })}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="h-6.5 rounded-lg text-[0.6875rem] text-muted-foreground hover:text-foreground"
          onClick={() => void handleOpenLibraryFolder()}
        >
          <FolderOpen className="size-3.5" />
          {t("batch.library.footer.openFolder")}
        </Button>
      </footer>

      {/* Export collection dialog */}
      <ExportCollectionDialog
        collectionId={exportCollectionId}
        open={!!exportCollectionId}
        onOpenChange={(open) => {
          if (!open) setExportCollectionId(null);
        }}
      />

      {/* Delete collection AlertDialog */}
      <AlertDialog
        open={!!deletingCollection}
        onOpenChange={(open) => {
          if (!open) setDeletingCollection(null);
        }}
      >
        <AlertDialogContent className="surface-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("batch.library.collection.deleteTitle", { title: deletingCollection?.title ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription className="leading-6">
              {t("batch.library.collection.deleteDesc")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void confirmDeleteCollection()}>
              {t("batch.library.collection.deleteConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete item AlertDialog */}
      <AlertDialog
        open={!!deletingItem}
        onOpenChange={(open) => {
          if (!open) setDeletingItem(null);
        }}
      >
        <AlertDialogContent className="surface-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("batch.library.item.deleteTitle", { title: deletingItem?.title ?? "" })}
            </AlertDialogTitle>
            <AlertDialogDescription className="leading-6">
              {t("batch.library.item.deleteDesc")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void confirmDeleteItem()}>
              {t("batch.library.item.deleteConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
}
