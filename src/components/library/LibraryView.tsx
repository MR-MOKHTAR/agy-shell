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
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { inTauri } from "@/lib/agy";
import { appdataRoot, appdataSize } from "@/lib/batch-api";
import { useLibrary } from "@/lib/library/store";
import type { LibraryCollection, LibraryItem } from "@/lib/library/types";
import { formatSize } from "@/lib/rtl";
import { useApp } from "@/lib/store";
import { LibraryCollectionsSelector } from "./LibraryCollectionsPane";
import { LibraryItemsPane } from "./LibraryItemsPane";
import { LibraryReaderPane } from "./LibraryReaderPane";
import { useLibraryCollections } from "./useLibraryCollections";

type NarrowPane = "items" | "reader";

export function LibraryView() {
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();
  const [containerRef, containerWidth] = useElementWidth(960);
  const narrowWindow = useMediaQuery("(max-width: 899px)");

  const sidebarOpen = useApp((s) => s.sidebarOpen);
  const libraryItemId = useApp((s) => s.libraryItemId);
  const selectLibraryCollection = useApp((s) => s.selectLibraryCollection);
  const selectLibraryItem = useApp((s) => s.selectLibraryItem);
  const openBatchWizard = useApp((s) => s.openBatchWizard);

  const readItemText = useLibrary((s) => s.readItemText);
  const patchItem = useLibrary((s) => s.patchItem);
  const deleteCollection = useLibrary((s) => s.deleteCollection);
  const deleteItem = useLibrary((s) => s.deleteItem);

  const {
    collections,
    items,
    existingJobIds,
    itemsByCollection,
    filteredEntries,
    activeCollection,
    selectedId,
    query,
    filter,
    sort,
    setQuery,
    setFilter,
    setSort,
    clearFilters,
    onPinToggle,
    onRename,
    onOpenJob,
  } = useLibraryCollections();

  // When the sidebar is docked & open, collections live exclusively in the sidebar.
  // Show the compact collections selector popover only when the sidebar is collapsed (or overlay-hidden on narrow viewports).
  const sidebarShowsCollections = sidebarOpen && !narrowWindow;
  const isNarrow = containerWidth < 640;

  const [narrowPane, setNarrowPane] = useState<NarrowPane>(libraryItemId ? "reader" : "items");
  const [itemsCollapsed, setItemsCollapsed] = useState(false);
  const [text, setText] = useState("");
  const [loadingText, setLoadingText] = useState(false);
  const [storageBytes, setStorageBytes] = useState<number | null>(null);

  const [exportCollectionId, setExportCollectionId] = useState<string | null>(null);
  const [deletingCollection, setDeletingCollection] = useState<LibraryCollection | null>(null);
  const [deletingItem, setDeletingItem] = useState<LibraryItem | null>(null);

  // Switch to reader automatically on narrow layouts when an external target selects a specific item.
  useEffect(() => {
    if (libraryItemId && items.some((it) => it.id === libraryItemId)) {
      setNarrowPane("reader");
    }
  }, [libraryItemId, items]);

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
    () => displayedItems.find((it) => it.id === libraryItemId) ?? displayedItems[0] ?? null,
    [displayedItems, libraryItemId],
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
    if (useApp.getState().libraryCollectionId === targetId) {
      selectLibraryCollection(null);
    }
    toast.success(t("batch.library.collection.deletedToast"));
  };

  const confirmDeleteItem = async () => {
    if (!deletingItem) return;
    const targetId = deletingItem.id;
    await deleteItem(targetId);
    setDeletingItem(null);
    if (useApp.getState().libraryItemId === targetId) {
      selectLibraryItem(null);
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

  const showItemsPane = isNarrow ? narrowPane === "items" : !itemsCollapsed;
  const showReaderPane = !isNarrow || narrowPane === "reader";
  const activeCollectionHasJob = !!activeCollection?.jobId && existingJobIds.has(activeCollection.jobId);

  const itemsPaneWidth = containerWidth >= 820 ? "w-[280px] shrink-0" : "w-[252px] shrink-0";

  return (
    <main ref={containerRef} className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Two-pane workspace: Items | Reader (collections live in Sidebar when open, or compact popover when collapsed) */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {showItemsPane && (
          <LibraryItemsPane
            collection={activeCollection}
            items={displayedItems}
            selectedItemId={activeItem?.id ?? null}
            hasJob={activeCollectionHasJob}
            collectionSelector={
              !sidebarShowsCollections ? (
                <LibraryCollectionsSelector
                  entries={filteredEntries}
                  selectedId={selectedId}
                  query={query}
                  filter={filter}
                  sort={sort}
                  onQueryChange={setQuery}
                  onFilterChange={setFilter}
                  onSortChange={setSort}
                  onSelect={(id) => {
                    selectLibraryCollection(id);
                    setNarrowPane("items");
                  }}
                  onPinToggle={onPinToggle}
                  onRename={onRename}
                  onExport={(id) => setExportCollectionId(id)}
                  onOpenJob={onOpenJob}
                  onDelete={(col) => setDeletingCollection(col)}
                  onClearFilters={clearFilters}
                  activeCollection={activeCollection}
                  itemCount={displayedItems.length}
                />
              ) : undefined
            }
            onSelectItem={(id) => {
              selectLibraryItem(id);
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
              if (activeCollection?.jobId) onOpenJob(activeCollection.jobId);
            }}
            className={isNarrow ? "flex-1 border-e-0" : itemsPaneWidth}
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
            className="min-w-0 flex-1"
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
