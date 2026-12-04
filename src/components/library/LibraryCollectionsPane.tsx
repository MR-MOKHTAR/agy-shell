import {
  ArrowDownWideNarrow,
  AudioLines,
  Check,
  ChevronDown,
  Download,
  Ellipsis,
  FolderSync,
  Languages,
  LibraryBig,
  MessageSquare,
  Pencil,
  Pin,
  PinOff,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { formatCount, formatShortDate } from "@/components/batch/batch-format";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { LibraryCollection } from "@/lib/library/types";
import { cn } from "@/lib/utils";

export type LibraryFilter = "all" | "transcribe" | "translate" | "chat" | "favorites";
export type LibrarySort = "newest" | "name";

export interface CollectionCardEntry {
  collection: LibraryCollection;
  itemCount: number;
  totalWords: number;
  hasJob: boolean;
}

const FILTERS: { id: LibraryFilter; icon: typeof LibraryBig }[] = [
  { id: "all", icon: LibraryBig },
  { id: "transcribe", icon: AudioLines },
  { id: "translate", icon: Languages },
  { id: "chat", icon: MessageSquare },
  { id: "favorites", icon: Star },
];

function CollectionCard({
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
  const { t, i18n } = useTranslation();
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

  const Icon =
    collection.kind === "transcribe"
      ? AudioLines
      : collection.kind === "translate"
        ? Languages
        : MessageSquare;

  return (
    <div
      role="button"
      tabIndex={0}
      aria-current={selected ? "true" : undefined}
      onClick={() => {
        if (!renaming) onSelect();
      }}
      onDoubleClick={() => {
        setDraft(collection.title);
        setRenaming(true);
      }}
      onKeyDown={(e) => {
        if (renaming) return;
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
        "group/col relative flex cursor-pointer flex-col gap-1.5 rounded-xl border px-3 py-2.5 text-start transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        selected
          ? "border-primary/40 bg-primary/10 text-foreground shadow-xs"
          : "border-transparent bg-transparent text-foreground/85 hover:border-border/80 hover:bg-foreground/[0.04]",
      )}
    >
      <div className="flex items-center gap-2">
        <span
          className={cn(
            "grid size-7 shrink-0 place-items-center rounded-lg",
            selected
              ? "bg-primary-solid text-primary-foreground"
              : "border border-border/70 bg-background text-primary",
          )}
        >
          <Icon className="size-3.5" />
        </span>

        {renaming ? (
          <input
            ref={inputRef}
            value={draft}
            dir="auto"
            aria-label={t("batch.library.collection.renameAria")}
            onClick={(e) => e.stopPropagation()}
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
            className="h-7 min-w-0 flex-1 rounded-md border border-primary/50 bg-background px-2 text-xs font-semibold text-foreground outline-none ring-2 ring-primary/20"
          />
        ) : (
          <span
            className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground"
            dir="auto"
            title={collection.title}
          >
            {collection.title}
          </span>
        )}

        {collection.pinned && !renaming && (
          <Pin className="size-3 shrink-0 text-primary/80" aria-hidden />
        )}

        {!renaming && (
          <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={t("batch.library.collection.optionsAria")}
                onClick={(e) => e.stopPropagation()}
                className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 transition-opacity outline-none group-hover/col:opacity-100 hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring/50 aria-expanded:opacity-100"
              >
                <Ellipsis className="size-3.5" />
              </button>
            </DropdownMenuTrigger>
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
          </DropdownMenu>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 ps-9 text-[0.6875rem] text-muted-foreground tabular-nums">
        <span className="truncate">
          {t("batch.library.itemsCount", { n: formatCount(itemCount) })}
          {" · "}
          {t("batch.library.wordsCount", { n: formatCount(totalWords) })}
        </span>
        <span className="shrink-0 opacity-80">{formatShortDate(collection.updatedAt, i18n.language)}</span>
      </div>
    </div>
  );
}

export interface CollectionsListProps {
  entries: CollectionCardEntry[];
  selectedId: string | null;
  query: string;
  filter: LibraryFilter;
  sort: LibrarySort;
  onQueryChange: (q: string) => void;
  onFilterChange: (f: LibraryFilter) => void;
  onSortChange: (s: LibrarySort) => void;
  onSelect: (id: string) => void;
  onPinToggle: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onExport: (id: string) => void;
  onOpenJob: (jobId: string) => void;
  onDelete: (collection: LibraryCollection) => void;
  onClearFilters: () => void;
}

export function CollectionsBrowserBody({
  entries,
  selectedId,
  query,
  filter,
  sort,
  onQueryChange,
  onFilterChange,
  onSortChange,
  onSelect,
  onPinToggle,
  onRename,
  onExport,
  onOpenJob,
  onDelete,
  onClearFilters,
  headerClassName,
  listClassName,
}: CollectionsListProps & { headerClassName?: string; listClassName?: string }) {
  const { t } = useTranslation();
  const hasCustomFilter = filter !== "all" || sort !== "newest";

  return (
    <>
      {/* Single-row search + compact filter/sort dropdown */}
      <div className={cn("flex shrink-0 flex-col gap-2 border-b border-border/80 p-3", headerClassName)}>
        <div className="flex items-center gap-1.5">
          <label className="flex h-8.5 min-w-0 flex-1 items-center gap-2 rounded-xl border border-input bg-background px-2.5 text-muted-foreground focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40">
            <Search className="size-3.5 shrink-0" />
            <input
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder={t("batch.library.searchPlaceholder")}
              dir="auto"
              onKeyDown={(e) => {
                if (e.key === "Escape" && query) {
                  e.preventDefault();
                  onQueryChange("");
                }
              }}
              className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
            />
            {query && (
              <button
                type="button"
                aria-label={t("batch.library.clearSearch")}
                onClick={() => onQueryChange("")}
                className="rounded p-0.5 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <X className="size-3.5" />
              </button>
            )}
          </label>

          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={t("batch.library.filters.filterAria")}
                    className={cn(
                      "relative grid size-8.5 shrink-0 place-items-center rounded-xl transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
                      hasCustomFilter
                        ? "bg-primary/14 text-primary hover:bg-primary/20"
                        : "bg-foreground/5 text-muted-foreground hover:bg-foreground/10 hover:text-foreground",
                    )}
                  >
                    <SlidersHorizontal className="size-3.5" />
                    {hasCustomFilter && (
                      <span className="absolute top-1.5 end-1.5 size-1.5 rounded-full bg-primary" aria-hidden />
                    )}
                  </button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent>{t("batch.library.filters.filterAria")}</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="start" className="w-48">
              <div className="px-2 py-1 text-[0.6875rem] font-semibold text-muted-foreground">
                {t("batch.library.filters.filterHeading")}
              </div>
              {FILTERS.map((f) => {
                const FilterIcon = f.icon;
                const active = filter === f.id;
                return (
                  <DropdownMenuItem key={f.id} onSelect={() => onFilterChange(f.id)}>
                    <FilterIcon className={cn("size-3.5", f.id === "favorites" && active && "fill-current text-warning")} />
                    <span className="flex-1 truncate">{t(`batch.library.filters.${f.id}`)}</span>
                    {active && <Check className="ms-auto size-3.5 text-primary" />}
                  </DropdownMenuItem>
                );
              })}

              <DropdownMenuSeparator />
              <div className="px-2 py-1 text-[0.6875rem] font-semibold text-muted-foreground">
                {t("batch.library.filters.sortHeading")}
              </div>
              <DropdownMenuItem onSelect={() => onSortChange("newest")}>
                <ArrowDownWideNarrow className="size-3.5" />
                <span className="flex-1 truncate">{t("batch.library.sort.newest")}</span>
                {sort === "newest" && <Check className="ms-auto size-3.5 text-primary" />}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onSortChange("name")}>
                <ArrowDownWideNarrow className="size-3.5" />
                <span className="flex-1 truncate">{t("batch.library.sort.name")}</span>
                {sort === "name" && <Check className="ms-auto size-3.5 text-primary" />}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Slim active filter indicator (only shown when non-default) */}
        {filter !== "all" && (
          <div className="flex items-center justify-between gap-1.5 rounded-lg bg-primary/8 px-2.5 py-1 text-[0.6875rem] text-primary">
            <span className="truncate font-medium">{t(`batch.library.filters.${filter}`)}</span>
            <button
              type="button"
              aria-label={t("batch.library.clearFilters")}
              onClick={() => onFilterChange("all")}
              className="rounded p-0.5 transition-colors hover:bg-primary/15 focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <X className="size-3" />
            </button>
          </div>
        )}
      </div>

      {/* Collection list */}
      <div className={cn("min-h-0 flex-1 overflow-y-auto p-2", listClassName)}>
        {entries.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
            <p className="text-xs font-semibold text-foreground">{t("batch.library.noMatchesTitle")}</p>
            <p className="mt-1 text-[0.6875rem] leading-5 text-muted-foreground">
              {t("batch.library.noMatchesHint")}
            </p>
            <Button variant="outline" size="xs" className="mt-3 rounded-lg" onClick={onClearFilters}>
              {t("batch.library.clearFilters")}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {entries.map((entry) => (
              <CollectionCard
                key={entry.collection.id}
                entry={entry}
                selected={entry.collection.id === selectedId}
                onSelect={() => onSelect(entry.collection.id)}
                onPinToggle={() => onPinToggle(entry.collection.id)}
                onRename={(next) => onRename(entry.collection.id, next)}
                onExport={() => onExport(entry.collection.id)}
                onOpenJob={() => {
                  if (entry.collection.jobId) onOpenJob(entry.collection.jobId);
                }}
                onDelete={() => onDelete(entry.collection)}
              />
            ))}
          </div>
        )}
      </div>
    </>
  );
}

export function LibraryCollectionsPane({
  className,
  ...props
}: CollectionsListProps & { className?: string }) {
  return (
    <aside
      className={cn(
        "flex min-h-0 flex-col border-e border-border bg-card/75",
        className,
      )}
    >
      <CollectionsBrowserBody {...props} />
    </aside>
  );
}

export function LibraryCollectionsSelector({
  activeCollection,
  onSelect,
  ...props
}: CollectionsListProps & {
  activeCollection: LibraryCollection | null;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  const Icon =
    activeCollection?.kind === "transcribe"
      ? AudioLines
      : activeCollection?.kind === "translate"
        ? Languages
        : activeCollection?.kind === "chat"
          ? MessageSquare
          : LibraryBig;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t("batch.library.nav.switchCollectionAria")}
          className="group inline-flex min-w-0 max-w-full items-center gap-2 rounded-xl border border-border/80 bg-background px-2.5 py-1.5 text-start transition-colors outline-none hover:border-primary/45 hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary/12 text-primary">
            <Icon className="size-3.5" />
          </span>
          <span
            className="min-w-0 truncate text-sm font-bold text-foreground"
            dir="auto"
            title={activeCollection?.title ?? t("batch.library.allCollections")}
          >
            {activeCollection?.title ?? t("batch.library.allCollections")}
          </span>
          <ChevronDown
            className={cn(
              "size-4 shrink-0 text-muted-foreground transition-transform group-hover:text-foreground",
              open && "rotate-180",
            )}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} className="w-80 overflow-hidden p-0">
        <div className="flex max-h-[min(28rem,70vh)] flex-col">
          <CollectionsBrowserBody
            {...props}
            onSelect={(id) => {
              onSelect(id);
              setOpen(false);
            }}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}
