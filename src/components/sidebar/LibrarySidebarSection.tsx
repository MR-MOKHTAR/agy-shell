import { LibraryBig } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { ExportCollectionDialog } from "@/components/batch/ExportCollectionDialog";
import { CollectionsBrowserBody } from "@/components/library/LibraryCollectionsPane";
import { useLibraryCollections } from "@/components/library/useLibraryCollections";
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
import { useLibrary } from "@/lib/library/store";
import type { LibraryCollection } from "@/lib/library/types";
import { fa } from "@/lib/rtl";
import { useApp } from "@/lib/store";

export function LibrarySidebarSection({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation();
  const deleteCollection = useLibrary((s) => s.deleteCollection);
  const selectLibraryCollection = useApp((s) => s.selectLibraryCollection);

  const {
    collections,
    items,
    filteredEntries,
    selectedId,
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
  } = useLibraryCollections();

  const [exportCollectionId, setExportCollectionId] = useState<string | null>(null);
  const [deletingCollection, setDeletingCollection] = useState<LibraryCollection | null>(null);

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

  if (collections.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-4 text-center text-muted-foreground/80">
        <LibraryBig className="mb-2 size-8 stroke-1 opacity-40" />
        <p className="text-xs font-medium">{t("batch.library.emptyTitle")}</p>
        <p className="mt-1 text-[0.6875rem] leading-5 text-muted-foreground/70">
          {t("sidebar.librarySection.emptyHint")}
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <CollectionsBrowserBody
          entries={filteredEntries}
          selectedId={selectedId}
          query={query}
          filter={filter}
          sort={sort}
          onQueryChange={setQuery}
          onFilterChange={setFilter}
          onSortChange={setSort}
          onSelect={(id) => {
            onSelect(id);
            onNavigate?.();
          }}
          onPinToggle={onPinToggle}
          onRename={onRename}
          onExport={(id) => setExportCollectionId(id)}
          onOpenJob={(jobId) => {
            onOpenJob(jobId);
            onNavigate?.();
          }}
          onDelete={(col) => setDeletingCollection(col)}
          onClearFilters={clearFilters}
          headerClassName="border-b border-border/60 px-3 pt-0 pb-2.5"
          listClassName="px-2 py-2"
        />
      </div>

      <div className="flex shrink-0 items-center justify-between border-t border-border/50 px-3.5 py-2.5 text-[0.6875rem] text-muted-foreground tabular-nums">
        <span>
          {t("batch.library.collectionsCount", { n: fa(collections.length) })}
          {" • "}
          {t("batch.library.itemsCount", { n: fa(items.length) })}
        </span>
      </div>

      <ExportCollectionDialog
        collectionId={exportCollectionId}
        open={!!exportCollectionId}
        onOpenChange={(open) => {
          if (!open) setExportCollectionId(null);
        }}
      />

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
    </>
  );
}
