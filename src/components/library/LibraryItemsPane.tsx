import {
  AudioLines,
  ChevronDown,
  Download,
  Ellipsis,
  Folder,
  FolderSync,
  Languages,
  LibraryBig,
  MessageSquare,
  Pencil,
  Pin,
  PinOff,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  formatCount,
  formatDurationClock,
  formatShortDate,
  isLatinName,
} from "@/components/batch/batch-format";
import type { LibraryFilter } from "@/components/library/LibraryCollectionsPane";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { LibraryCollection, LibraryItem, LibraryItemKind } from "@/lib/library/types";
import { fa } from "@/lib/rtl";
import { LANGUAGE_CODE_BY_VALUE } from "@/lib/tasks";
import { cn } from "@/lib/utils";

const FILTER_OPTIONS: { id: LibraryFilter; icon: typeof LibraryBig }[] = [
  { id: "all", icon: LibraryBig },
  { id: "transcribe", icon: AudioLines },
  { id: "translate", icon: Languages },
  { id: "chat", icon: MessageSquare },
  { id: "favorites", icon: Star },
];

function splitSourceName(sourceName?: string): { stem: string; ext: string } {
  const clean = (sourceName ?? "").trim();
  if (!clean) return { stem: "", ext: "" };
  const dot = clean.lastIndexOf(".");
  if (dot > 0 && dot < clean.length - 1 && clean.length - dot <= 6) {
    return { stem: clean.slice(0, dot), ext: clean.slice(dot + 1) };
  }
  return { stem: clean, ext: "" };
}

function itemKindMeta(kind: LibraryItemKind) {
  if (kind === "transcript") {
    return {
      Icon: AudioLines,
      iconBg: "bg-primary/12 text-primary",
      pillClass: "border-primary/25 bg-primary/8 text-primary",
      labelKey: "batch.library.itemKinds.transcript" as const,
    };
  }
  if (kind === "translation") {
    return {
      Icon: Languages,
      iconBg: "bg-success/12 text-success",
      pillClass: "border-success/25 bg-success/8 text-success",
      labelKey: "batch.library.itemKinds.translation" as const,
    };
  }
  return {
    Icon: MessageSquare,
    iconBg: "bg-muted text-muted-foreground",
    pillClass: "border-border bg-muted/60 text-muted-foreground",
    labelKey: "batch.library.itemKinds.chat" as const,
  };
}

export function LibraryItemsPane({
  collection,
  items,
  hasJob,
  query,
  filter,
  onQueryChange,
  onFilterChange,
  collectionSelector,
  onSelectItem,
  onToggleFavorite,
  onExportCollection,
  onRenameCollection,
  onPinToggle,
  onOpenJob,
  onDeleteCollection,
  onClearFilters,
  className,
}: {
  collection: LibraryCollection | null;
  items: LibraryItem[];
  hasJob: boolean;
  query: string;
  filter: LibraryFilter;
  onQueryChange: (q: string) => void;
  onFilterChange: (f: LibraryFilter) => void;
  collectionSelector?: React.ReactNode;
  onSelectItem: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onExportCollection: () => void;
  onRenameCollection: (nextTitle: string) => void;
  onPinToggle: () => void;
  onOpenJob: () => void;
  onDeleteCollection: () => void;
  onClearFilters?: () => void;
  className?: string;
}) {
  const { t, i18n } = useTranslation();
  const [collapsedDirs, setCollapsedDirs] = useState<Record<string, boolean>>({});
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const canceledRef = useRef(false);

  useEffect(() => {
    setRenaming(false);
    setCollapsedDirs({});
  }, [collection?.id]);

  useEffect(() => {
    if (renaming) {
      canceledRef.current = false;
      requestAnimationFrame(() => inputRef.current?.select());
    }
  }, [renaming]);

  const commitRename = (save: boolean) => {
    if (!save) {
      canceledRef.current = true;
      setRenaming(false);
      return;
    }
    if (canceledRef.current) return;
    const clean = draft.trim();
    if (collection && clean && clean !== collection.title) {
      onRenameCollection(clean);
    }
    setRenaming(false);
  };

  const totalWords = useMemo(() => items.reduce((acc, it) => acc + it.words, 0), [items]);
  const hasActiveFilter = query.trim().length > 0 || filter !== "all";

  const groups = useMemo(() => {
    const map = new Map<string, LibraryItem[]>();
    for (const item of items) {
      const key = item.relDir?.trim() || "";
      const list = map.get(key);
      if (list) list.push(item);
      else map.set(key, [item]);
    }
    return Array.from(map.entries()).map(([relDir, groupItems]) => ({
      relDir,
      items: groupItems,
    }));
  }, [items]);

  const showGroupHeaders = groups.length > 1 || (groups.length === 1 && groups[0].relDir.length > 0);

  const KindIcon =
    collection?.kind === "transcribe"
      ? AudioLines
      : collection?.kind === "translate"
        ? Languages
        : MessageSquare;

  return (
    <section className={cn("flex min-h-0 flex-1 flex-col overflow-hidden", className)}>
      {/* Collection header + name/type filter toolbar */}
      <header className="shrink-0 border-b border-border/80 bg-card/65 px-5 py-3.5 sm:px-8">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-3">
          {(collection || collectionSelector) && (
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                {collection && (renaming || !collectionSelector) && (
                  <span
                    className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary"
                    aria-hidden
                  >
                    <KindIcon className="size-4.5" />
                  </span>
                )}

                <div className="min-w-0 flex-1">
                  {renaming && collection ? (
                    <input
                      ref={inputRef}
                      value={draft}
                      dir="auto"
                      aria-label={t("batch.library.collection.renameAria")}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitRename(true);
                        } else if (e.key === "Escape") {
                          e.preventDefault();
                          commitRename(false);
                        }
                      }}
                      onBlur={() => commitRename(true)}
                      className="h-8 w-full max-w-md rounded-lg border border-primary/50 bg-background px-2.5 text-sm font-bold text-foreground outline-none ring-2 ring-primary/20"
                    />
                  ) : collectionSelector ? (
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 max-w-full">{collectionSelector}</div>
                      {collection?.pinned && <Pin className="size-3.5 shrink-0 text-primary/80" aria-hidden />}
                    </div>
                  ) : collection ? (
                    <div className="flex items-center gap-2">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <h1 className="min-w-0 truncate text-base font-bold text-foreground" dir="auto">
                            {collection.title}
                          </h1>
                        </TooltipTrigger>
                        <TooltipContent side="bottom" align="start" className="max-w-md break-words" dir="auto">
                          {collection.title}
                        </TooltipContent>
                      </Tooltip>
                      {collection.pinned && <Pin className="size-3.5 shrink-0 text-primary/80" aria-hidden />}
                    </div>
                  ) : null}

                  {collection && (
                    <p
                      className={cn(
                        "text-xs text-muted-foreground tabular-nums",
                        collectionSelector && !renaming ? "mt-1 ps-1" : "mt-0.5",
                      )}
                    >
                      {t("batch.library.itemsCount", { n: formatCount(items.length) })}
                      {" · "}
                      {t("batch.library.wordsCount", { n: formatCount(totalWords) })}
                    </p>
                  )}
                </div>
              </div>

              {collection && (
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={items.length === 0}
                    onClick={onExportCollection}
                    className="h-8.5 rounded-xl px-3"
                  >
                    <Download className="size-3.5" />
                    <span>{t("batch.library.collection.exportAll")}</span>
                  </Button>

                  <DropdownMenu>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={t("batch.library.collection.optionsAria")}
                            className="size-8.5 rounded-xl text-muted-foreground hover:text-foreground"
                          >
                            <Ellipsis className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                      </TooltipTrigger>
                      <TooltipContent>{t("batch.library.collection.optionsAria")}</TooltipContent>
                    </Tooltip>
                    <DropdownMenuContent align="end" sideOffset={6} className="w-48">
                      <DropdownMenuItem
                        onSelect={() => {
                          setDraft(collection.title);
                          setRenaming(true);
                        }}
                      >
                        <Pencil />
                        {t("batch.library.collection.rename")}
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={onPinToggle}>
                        {collection.pinned ? <PinOff /> : <Pin />}
                        {collection.pinned
                          ? t("batch.library.collection.unpin")
                          : t("batch.library.collection.pin")}
                      </DropdownMenuItem>
                      {hasJob && (
                        <DropdownMenuItem onSelect={onOpenJob}>
                          <FolderSync />
                          {t("batch.library.collection.openJob")}
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={onDeleteCollection}>
                        <Trash2 />
                        {t("batch.library.collection.delete")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              )}
            </div>
          )}

          {/* Always-accessible name search + type filter bar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-52 flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 start-3 size-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <input
                type="text"
                value={query}
                dir="auto"
                aria-label={t("batch.library.filterByNamePlaceholder")}
                onChange={(e) => onQueryChange(e.target.value)}
                placeholder={t("batch.library.filterByNamePlaceholder")}
                className="h-8.5 w-full rounded-xl border border-border/80 bg-background ps-8.5 pe-8 text-xs text-foreground placeholder:text-muted-foreground/75 outline-none transition-colors focus:border-primary/50 focus:ring-2 focus:ring-ring/30"
              />
              {query && (
                <button
                  type="button"
                  aria-label={t("batch.library.clearSearch")}
                  onClick={() => onQueryChange("")}
                  className="absolute top-1/2 end-2 grid size-5 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-foreground/8 hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              )}
            </div>

            <div
              role="group"
              aria-label={t("batch.library.filters.filterHeading")}
              className="flex flex-wrap items-center gap-1 rounded-xl border border-border/75 bg-background/70 p-0.5"
            >
              {FILTER_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = filter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onFilterChange(opt.id)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                      active
                        ? "bg-primary/14 text-primary"
                        : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
                    )}
                  >
                    <Icon
                      className={cn(
                        "size-3.5 shrink-0",
                        opt.id === "favorites" && active && "fill-current text-warning",
                      )}
                    />
                    <span>{t(`batch.library.filters.${opt.id}`)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </header>

      {/* Compact, full-width balanced items list */}
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-8">
        <div className="mx-auto w-full max-w-5xl">
          {!collection || (items.length === 0 && hasActiveFilter) ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <p className="text-sm font-semibold text-foreground">{t("batch.library.noMatchesTitle")}</p>
              <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">
                {t("batch.library.noMatchesHint")}
              </p>
              {onClearFilters && (
                <Button variant="outline" size="sm" className="mt-4 rounded-xl" onClick={onClearFilters}>
                  {t("batch.library.clearFilters")}
                </Button>
              )}
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <p className="text-sm text-muted-foreground">{t("batch.library.collection.emptyCollection")}</p>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {groups.map((group) => {
                const key = group.relDir || "__root";
                const collapsed = !!collapsedDirs[key];
                return (
                  <div key={key} className="flex flex-col gap-1.5">
                    {showGroupHeaders && (
                      <button
                        type="button"
                        onClick={() => setCollapsedDirs((c) => ({ ...c, [key]: !c[key] }))}
                        className="flex items-center gap-2 self-start rounded-lg px-2 py-1 text-start text-xs font-semibold text-muted-foreground transition-colors outline-none hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                      >
                        <ChevronDown
                          className={cn("size-3.5 shrink-0 transition-transform", collapsed && "-rotate-90")}
                        />
                        <Folder className="size-3.5 shrink-0 text-primary/75" />
                        <span
                          className="min-w-0 truncate"
                          title={group.relDir || t("batch.units.rootFolder")}
                        >
                          {group.relDir ? (
                            <bdi dir={isLatinName(group.relDir) ? "ltr" : "auto"}>{group.relDir}</bdi>
                          ) : (
                            t("batch.units.rootFolder")
                          )}
                        </span>
                        <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[0.6875rem] tabular-nums">
                          {fa(group.items.length)}
                        </span>
                      </button>
                    )}

                    {!collapsed && (
                      <div className="flex flex-col gap-1.5">
                        {group.items.map((item) => {
                          const kindMeta = itemKindMeta(item.kind);
                          const ItemIcon = kindMeta.Icon;
                          const langCode = item.language ? LANGUAGE_CODE_BY_VALUE[item.language] : undefined;
                          const langLabel = langCode ? t(`languages.${langCode}`) : item.language?.trim() || null;

                          const { stem, ext } = splitSourceName(item.sourceName);
                          const cleanTitle = item.title.trim();
                          const sourceMatchesTitle =
                            stem.length > 0 && stem.toLowerCase() === cleanTitle.toLowerCase();
                          const showDifferentSource =
                            !!item.sourceName?.trim() &&
                            item.sourceName.trim() !== cleanTitle &&
                            !sourceMatchesTitle;

                          const metaParts: React.ReactNode[] = [];
                          if (item.durationSecs != null && item.durationSecs > 0) {
                            metaParts.push(
                              <bdi key="dur" dir="ltr">
                                {formatDurationClock(item.durationSecs)}
                              </bdi>,
                            );
                          }
                          if (item.pages != null && item.pages > 0) {
                            metaParts.push(
                              <span key="pages">{t("batch.units.page", { n: formatCount(item.pages) })}</span>,
                            );
                          }
                          metaParts.push(
                            <span key="words">{t("batch.library.wordsCount", { n: formatCount(item.words) })}</span>,
                          );
                          metaParts.push(
                            <span key="date" className="opacity-80">
                              {formatShortDate(item.updatedAt, i18n.language)}
                            </span>,
                          );

                          return (
                            <div
                              key={item.id}
                              role="button"
                              tabIndex={0}
                              onClick={() => onSelectItem(item.id)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  onSelectItem(item.id);
                                }
                              }}
                              className="group/item flex cursor-pointer flex-col gap-2 rounded-xl border border-border/75 bg-card/75 px-3.5 py-2.5 text-start transition-colors outline-none hover:border-primary/40 hover:bg-card hover:shadow-2xs focus-visible:ring-2 focus-visible:ring-ring/50 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                            >
                              {/* Start side: kind icon + title + extension/source */}
                              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                <span
                                  className={cn(
                                    "grid size-8 shrink-0 place-items-center rounded-lg",
                                    kindMeta.iconBg,
                                  )}
                                  aria-hidden
                                >
                                  <ItemIcon className="size-4" />
                                </span>

                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2">
                                    <span
                                      className="min-w-0 truncate text-sm font-semibold text-foreground"
                                      title={item.title}
                                    >
                                      <bdi dir={isLatinName(item.title) ? "ltr" : "auto"}>{item.title}</bdi>
                                    </span>
                                    {ext && (
                                      <span
                                        className="shrink-0 rounded bg-muted/85 px-1.5 py-0.5 font-mono text-[0.625rem] leading-none font-medium text-muted-foreground uppercase"
                                        title={item.sourceName}
                                      >
                                        <bdi dir="ltr">{ext}</bdi>
                                      </span>
                                    )}
                                  </div>

                                  {showDifferentSource && (
                                    <div
                                      className="mt-0.5 truncate text-[0.7rem] text-muted-foreground/80"
                                      title={item.sourceName}
                                    >
                                      <bdi dir={isLatinName(item.sourceName) ? "ltr" : "auto"}>
                                        {item.sourceName}
                                      </bdi>
                                    </div>
                                  )}
                                </div>
                              </div>

                              {/* End side: kind/language badge + metadata + favorite star */}
                              <div className="flex shrink-0 items-center justify-between gap-3 ps-10.5 sm:justify-end sm:ps-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <Badge
                                    variant="outline"
                                    className={cn(
                                      "h-5.5 shrink-0 gap-1 rounded-full px-2 text-[0.6875rem] font-medium",
                                      kindMeta.pillClass,
                                    )}
                                  >
                                    <span>{t(kindMeta.labelKey)}</span>
                                    {langLabel && (
                                      <>
                                        <span className="opacity-50" aria-hidden>
                                          ·
                                        </span>
                                        <span dir="auto">{langLabel}</span>
                                      </>
                                    )}
                                  </Badge>

                                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                                    {metaParts.map((part, i) => (
                                      <Fragment key={i}>
                                        {i > 0 && (
                                          <span className="opacity-45" aria-hidden>
                                            ·
                                          </span>
                                        )}
                                        {part}
                                      </Fragment>
                                    ))}
                                  </div>
                                </div>

                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <button
                                      type="button"
                                      aria-label={
                                        item.favorite
                                          ? t("batch.library.item.favoriteRemove")
                                          : t("batch.library.item.favoriteAdd")
                                      }
                                      aria-pressed={!!item.favorite}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onToggleFavorite(item.id);
                                      }}
                                      className={cn(
                                        "grid size-7.5 shrink-0 place-items-center rounded-lg transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                                        item.favorite
                                          ? "text-warning opacity-100 hover:bg-warning/12"
                                          : "text-muted-foreground/70 opacity-60 group-hover/item:opacity-100 hover:bg-foreground/8 hover:text-foreground focus-visible:opacity-100",
                                      )}
                                    >
                                      <Star className={cn("size-3.5", item.favorite && "fill-current")} />
                                    </button>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    {item.favorite
                                      ? t("batch.library.item.favoriteRemove")
                                      : t("batch.library.item.favoriteAdd")}
                                  </TooltipContent>
                                </Tooltip>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
