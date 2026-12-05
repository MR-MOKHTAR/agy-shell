import { AudioLines, FolderSync, Languages, LibraryBig } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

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
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useLibrary } from "@/lib/library/store";
import type { LibraryCollection, LibraryItem } from "@/lib/library/types";
import { useApp } from "@/lib/store";
import { LibraryCollectionsSelector } from "./LibraryCollectionsPane";
import { LibraryItemsPane } from "./LibraryItemsPane";
import { LibraryReaderPane } from "./LibraryReaderPane";
import { useLibraryCollections } from "./useLibraryCollections";

export function LibraryView() {
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();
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
  // Show a compact collection selector in the Collection page header only when the sidebar is collapsed.
  const sidebarShowsCollections = sidebarOpen && !narrowWindow;

  const [text, setText] = useState("");
  const [loadingText, setLoadingText] = useState(false);

  const [exportCollectionId, setExportCollectionId] = useState<string | null>(null);
  const [deletingCollection, setDeletingCollection] = useState<LibraryCollection | null>(null);
  const [deletingItem, setDeletingItem] = useState<LibraryItem | null>(null);

  const displayedItems = useMemo(() => {
    if (!activeCollection) return [];
    const all = itemsByCollection.get(activeCollection.id) ?? [];
    let list = all;
    if (filter === "favorites") {
      list = list.filter((it) => it.favorite);
    } else if (filter === "transcribe") {
      list = list.filter((it) => it.kind === "transcript");
    } else if (filter === "translate") {
      list = list.filter((it) => it.kind === "translation");
    } else if (filter === "chat") {
      list = list.filter((it) => it.kind === "chat");
    }
    const q = query.trim().toLowerCase();
    if (q) {
      const matching = list.filter(
        (it) =>
          it.title.toLowerCase().includes(q) ||
          (it.sourceName ?? "").toLowerCase().includes(q) ||
          (it.relDir ?? "").toLowerCase().includes(q),
      );
      if (matching.length > 0 || !activeCollection.title.toLowerCase().includes(q)) {
        list = matching;
      }
    }
    return list;
  }, [activeCollection, itemsByCollection, filter, query]);

  // Two-state library: only enter Reader when a specific item is opened.
  const activeItemIndex = useMemo(
    () => (libraryItemId ? displayedItems.findIndex((it) => it.id === libraryItemId) : -1),
    [displayedItems, libraryItemId],
  );
  const activeItem = activeItemIndex >= 0 ? displayedItems[activeItemIndex] : null;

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
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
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
      </main>
    );
  }

  const activeCollectionHasJob = !!activeCollection?.jobId && existingJobIds.has(activeCollection.jobId);

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <AnimatePresence mode="wait" initial={false}>
        {activeItem ? (
          <motion.div
            key="reader"
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.14, ease: "easeOut" }}
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            <LibraryReaderPane
              item={activeItem}
              collectionTitle={activeCollection?.title}
              itemIndex={activeItemIndex}
              itemCount={displayedItems.length}
              text={text}
              loading={loadingText}
              onBack={() => selectLibraryItem(null)}
              onPrev={
                activeItemIndex > 0
                  ? () => selectLibraryItem(displayedItems[activeItemIndex - 1].id)
                  : undefined
              }
              onNext={
                activeItemIndex >= 0 && activeItemIndex < displayedItems.length - 1
                  ? () => selectLibraryItem(displayedItems[activeItemIndex + 1].id)
                  : undefined
              }
              onRename={(nextTitle) => patchItem(activeItem.id, { title: nextTitle })}
              onToggleFavorite={() => patchItem(activeItem.id, { favorite: !activeItem.favorite })}
              onDelete={() => setDeletingItem(activeItem)}
            />
          </motion.div>
        ) : (
          <motion.div
            key="collection"
            initial={reducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reducedMotion ? undefined : { opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.14, ease: "easeOut" }}
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            <LibraryItemsPane
              collection={activeCollection}
              items={displayedItems}
              hasJob={activeCollectionHasJob}
              query={query}
              filter={filter}
              onQueryChange={setQuery}
              onFilterChange={setFilter}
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
                    onSelect={(id) => selectLibraryCollection(id)}
                    onPinToggle={onPinToggle}
                    onRename={onRename}
                    onExport={(id) => setExportCollectionId(id)}
                    onOpenJob={onOpenJob}
                    onDelete={(col) => setDeletingCollection(col)}
                    onClearFilters={clearFilters}
                    activeCollection={activeCollection}
                  />
                ) : undefined
              }
              onSelectItem={(id) => selectLibraryItem(id)}
              onToggleFavorite={(id) => {
                const it = items.find((x) => x.id === id);
                if (it) patchItem(id, { favorite: !it.favorite });
              }}
              onExportCollection={() => {
                if (activeCollection) setExportCollectionId(activeCollection.id);
              }}
              onRenameCollection={(nextTitle) => {
                if (activeCollection) onRename(activeCollection.id, nextTitle);
              }}
              onPinToggle={() => {
                if (activeCollection) onPinToggle(activeCollection.id);
              }}
              onOpenJob={() => {
                if (activeCollection?.jobId) onOpenJob(activeCollection.jobId);
              }}
              onDeleteCollection={() => {
                if (activeCollection) setDeletingCollection(activeCollection);
              }}
              onClearFilters={clearFilters}
            />
          </motion.div>
        )}
      </AnimatePresence>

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
