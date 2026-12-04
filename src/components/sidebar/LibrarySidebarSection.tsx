import {
  ArrowDownWideNarrow,
  AudioLines,
  Check,
  Download,
  Ellipsis,
  FolderSync,
  Languages,
  LibraryBig,
  MessageSquare,
  Pencil,
  Pin,
  PinOff,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { formatCount } from "@/components/batch/batch-format";
import { ExportCollectionDialog } from "@/components/batch/ExportCollectionDialog";
import type { CollectionCardEntry, LibraryFilter } from "@/components/library/LibraryCollectionsPane";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useLibrary } from "@/lib/library/store";
import type { LibraryCollection } from "@/lib/library/types";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";
import { SidebarSectionHeader } from "./SidebarSectionHeader";

const FILTERS: { id: LibraryFilter; icon: typeof LibraryBig }[] = [
  { id: "all", icon: LibraryBig },
  { id: "transcribe", icon: AudioLines },
  { id: "translate", icon: Languages },
  { id: "chat", icon: MessageSquare },
  { id: "favorites", icon: Star },
];

const LibraryCollectionRow = memo(function LibraryCollectionRow({
  entry,
  selected,
  onSelect,
  onPinToggle,
  onRename,
  onExport,
  onOpenJob,
  onDelete,
}: {
  entry: CollectionCardEntry;
  selected: boolean;
  onSelect: () => void;
  onPinToggle: () => void;
  onRename: (nextTitle: string) => void;
  onExport: () => void;
  onOpenJob: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const { collection, itemCount, totalWords, hasJob } = entry;
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(collection.title);
  const [menuOpen, setMenuOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const canceledRef = useRef(false);

  useEffect(() => {
    if (renaming) {
      canceledRef.current = false;
      requestAnimationFrame(() => inputRef.current?.select());
    }
  }, [renaming]);

  const commit = (save: boolean) => {
    if (!save) {
      canceledRef.current = true;
      setRenaming(false);
      return;
    }
    if (canceledRef.current) return;
    const clean = draft.trim();
    if (clean && clean !== collection.title) {
      onRename(clean);
    }
    setRenaming(false);
  };

  if (renaming) {
    return (
      <div className="flex h-12 items-center rounded-[0.5rem] bg-background px-2.5 ring-2 ring-ring/40">
        <input
          ref={inputRef}
          value={draft}
          dir="auto"
          aria-label={t("batch.library.collection.renameAria")}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit(true);
            } else if (e.key === "Escape") {
              e.preventDefault();
              commit(false);
            }
          }}
          onBlur={() => commit(true)}
          className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none"
        />
      </div>
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      aria-current={selected ? "page" : undefined}
      onClick={onSelect}
      onDoubleClick={() => {
        setDraft(collection.title);
        setRenaming(true);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenuOpen(true);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        } else if (e.key === "F2") {
          e.preventDefault();
          setDraft(collection.title);
          setRenaming(true);
        }
      }}
      className={cn(
        "group/col relative flex h-12 cursor-pointer flex-col justify-center gap-1 rounded-[0.5rem] px-2.5 text-start transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        selected
          ? "bg-accent text-accent-foreground"
          : "text-foreground/85 hover:bg-foreground/[0.05] hover:text-foreground",
      )}
    >
      {/* Line 1: optional pin + title + hover menu */}
      <div className="flex items-center gap-2">
        {collection.pinned && <Pin className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}

        <span
          className={cn("min-w-0 flex-1 truncate text-sm leading-tight", selected ? "font-medium" : "font-normal")}
          dir="auto"
          title={collection.title}
        >
          {collection.title}
        </span>

        <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={t("batch.library.collection.optionsAria")}
              onClick={(e) => e.stopPropagation()}
              className="grid size-6 shrink-0 place-items-center rounded-[0.5rem] text-muted-foreground opacity-0 transition-opacity outline-none group-hover/col:opacity-100 hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50 aria-expanded:opacity-100"
            >
              <Ellipsis className="size-4" />
            </button>
          </DropdownMenuTrigger>
          {menuOpen && (
            <DropdownMenuContent align="start" className="w-48" onClick={(e) => e.stopPropagation()}>
              <DropdownMenuItem onSelect={onPinToggle}>
                {collection.pinned ? <PinOff /> : <Pin />}
                {collection.pinned
                  ? t("batch.library.collection.unpin")
                  : t("batch.library.collection.pin")}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  setDraft(collection.title);
                  setRenaming(true);
                }}
              >
                <Pencil />
                {t("batch.library.collection.rename")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={onExport} disabled={itemCount === 0}>
                <Download />
                {t("batch.library.collection.exportAll")}
              </DropdownMenuItem>
              {hasJob && (
                <DropdownMenuItem onSelect={onOpenJob}>
                  <FolderSync />
                  {t("batch.library.collection.openJob")}
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                <Trash2 />
                {t("batch.library.collection.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          )}
        </DropdownMenu>
      </div>

      {/* Line 2: muted count + word count */}
      <div className="truncate text-xs leading-tight text-muted-foreground tabular-nums">
        {t("batch.library.itemsCount", { n: formatCount(itemCount) })}
        {" · "}
        {t("batch.library.wordsCount", { n: formatCount(totalWords) })}
      </div>
    </div>
  );
});

export function LibrarySidebarSection({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation();
  const deleteCollection = useLibrary((s) => s.deleteCollection);
  const selectLibraryCollection = useApp((s) => s.selectLibraryCollection);
  const openBatchWizard = useApp((s) => s.openBatchWizard);

  const {
    collections,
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

  const [searchOpen, setSearchOpen] = useState(() => Boolean(query));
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

  const hasCustomFilter = filter !== "all" || sort !== "newest";

  const menuContent =
    collections.length > 0 ? (
      <>
        <div className="px-2 py-1 text-xs font-medium text-muted-foreground">
          {t("batch.library.filters.filterHeading")}
        </div>
        {FILTERS.map((f) => {
          const FilterIcon = f.icon;
          const active = filter === f.id;
          return (
            <DropdownMenuItem key={f.id} onSelect={() => setFilter(f.id)}>
              <FilterIcon className={cn("size-3.5", f.id === "favorites" && active && "fill-current text-warning")} />
              <span className="flex-1 truncate">{t(`batch.library.filters.${f.id}`)}</span>
              {active && <Check className="ms-auto size-3.5 text-primary" />}
            </DropdownMenuItem>
          );
        })}

        <DropdownMenuSeparator />
        <div className="px-2 py-1 text-xs font-medium text-muted-foreground">
          {t("batch.library.filters.sortHeading")}
        </div>
        <DropdownMenuItem onSelect={() => setSort("newest")}>
          <ArrowDownWideNarrow />
          <span className="flex-1 truncate">{t("batch.library.sort.newest")}</span>
          {sort === "newest" && <Check className="ms-auto size-3.5 text-primary" />}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setSort("name")}>
          <ArrowDownWideNarrow />
          <span className="flex-1 truncate">{t("batch.library.sort.name")}</span>
          {sort === "name" && <Check className="ms-auto size-3.5 text-primary" />}
        </DropdownMenuItem>
      </>
    ) : undefined;

  const activeBanner =
    filter !== "all" ? (
      <div className="flex items-center justify-between gap-2 rounded-[0.5rem] bg-accent px-2.5 py-1 text-xs text-accent-foreground">
        <span className="truncate font-medium">{t(`batch.library.filters.${filter}`)}</span>
        <button
          type="button"
          aria-label={t("batch.library.clearFilters")}
          onClick={() => setFilter("all")}
          className="grid size-5 place-items-center rounded text-muted-foreground hover:bg-foreground/8 hover:text-foreground"
        >
          <X className="size-3" />
        </button>
      </div>
    ) : undefined;

  return (
    <>
      <SidebarSectionHeader
        title={t("sidebar.sectionHeaders.library")}
        query={query}
        searchOpen={searchOpen}
        searchPlaceholder={t("batch.library.searchPlaceholder")}
        showSearch={collections.length > 0}
        hasActiveMenuFilter={hasCustomFilter}
        menuContent={menuContent}
        activeBanner={activeBanner}
        onQueryChange={setQuery}
        onSearchOpenChange={setSearchOpen}
      />

      <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-3" aria-label={t("sidebar.tabs.library")}>
        {collections.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-3 py-6 text-center">
            <p className="text-xs text-muted-foreground">{t("batch.library.emptyTitle")}</p>
            <button
              type="button"
              onClick={() => {
                openBatchWizard();
                onNavigate?.();
              }}
              className="text-xs font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              {t("sidebar.newBatch")}
            </button>
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-3 py-6 text-center">
            <p className="text-xs text-muted-foreground">{t("batch.library.noMatchesTitle")}</p>
            <button
              type="button"
              onClick={() => {
                clearFilters();
                setSearchOpen(false);
              }}
              className="text-xs font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              {t("batch.library.clearFilters")}
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {filteredEntries.map((entry) => (
              <LibraryCollectionRow
                key={entry.collection.id}
                entry={entry}
                selected={entry.collection.id === selectedId}
                onSelect={() => {
                  onSelect(entry.collection.id);
                  onNavigate?.();
                }}
                onPinToggle={() => onPinToggle(entry.collection.id)}
                onRename={(next) => onRename(entry.collection.id, next)}
                onExport={() => setExportCollectionId(entry.collection.id)}
                onOpenJob={() => {
                  if (entry.collection.jobId) {
                    onOpenJob(entry.collection.jobId);
                    onNavigate?.();
                  }
                }}
                onDelete={() => setDeletingCollection(entry.collection)}
              />
            ))}
          </div>
        )}
      </nav>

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
