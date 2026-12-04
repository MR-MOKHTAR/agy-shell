import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Download,
  Folder,
  FolderSync,
  Star,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  formatCount,
  formatDurationClock,
  formatShortDate,
  isLatinName,
} from "@/components/batch/batch-format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { isRtlLang } from "@/i18n";
import type { LibraryCollection, LibraryItem } from "@/lib/library/types";
import { fa } from "@/lib/rtl";
import { LANGUAGE_CODE_BY_VALUE } from "@/lib/tasks";
import { cn } from "@/lib/utils";

export function LibraryItemsPane({
  collection,
  items,
  selectedItemId,
  hasJob,
  showBackButton,
  onBack,
  collectionSelector,
  onSelectItem,
  onToggleFavorite,
  onExportCollection,
  onOpenJob,
  className,
}: {
  collection: LibraryCollection | null;
  items: LibraryItem[];
  selectedItemId: string | null;
  hasJob: boolean;
  showBackButton?: boolean;
  onBack?: () => void;
  collectionSelector?: React.ReactNode;
  onSelectItem: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onExportCollection: () => void;
  onOpenJob: () => void;
  className?: string;
}) {
  const { t, i18n } = useTranslation();
  const isRtl = isRtlLang(i18n.language);
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;
  const [collapsedDirs, setCollapsedDirs] = useState<Record<string, boolean>>({});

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

  if (!collection && !collectionSelector) {
    return (
      <section
        className={cn(
          "flex min-h-0 flex-col items-center justify-center border-e border-border bg-card/50 p-6 text-center text-xs text-muted-foreground",
          className,
        )}
      >
        {t("batch.library.selectItemHint")}
      </section>
    );
  }

  return (
    <section
      className={cn(
        "flex min-h-0 flex-col border-e border-border bg-card/50",
        className,
      )}
    >
      {/* Collection header (or compact collection selector popover in medium 2-pane mode) */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border/80 px-3 py-2.5">
        {collectionSelector ? (
          collectionSelector
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            {showBackButton && onBack && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t("batch.library.nav.backToCollections")}
                onClick={onBack}
                className="size-7 shrink-0 rounded-lg text-muted-foreground hover:text-foreground"
              >
                <BackIcon className="size-4" />
              </Button>
            )}
            <div className="min-w-0 flex-1">
              <h2
                className="truncate text-xs font-bold text-foreground"
                dir="auto"
                title={collection?.title}
              >
                {collection?.title}
              </h2>
              <p className="text-[0.6875rem] text-muted-foreground tabular-nums">
                {t("batch.library.itemsCount", { n: formatCount(items.length) })}
              </p>
            </div>
          </div>
        )}

        {collection && (
          <div className="flex shrink-0 items-center gap-1">
            {hasJob && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("batch.library.collection.openJob")}
                    onClick={onOpenJob}
                    className="size-7 rounded-lg text-muted-foreground hover:text-foreground"
                  >
                    <FolderSync className="size-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t("batch.library.collection.openJob")}</TooltipContent>
              </Tooltip>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={items.length === 0}
                  aria-label={t("batch.library.collection.exportAll")}
                  onClick={onExportCollection}
                  className="size-7 rounded-lg text-muted-foreground hover:text-foreground"
                >
                  <Download className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("batch.library.collection.exportAll")}</TooltipContent>
            </Tooltip>
          </div>
        )}
      </div>

      {/* Grouped items list */}
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {!collection ? (
          <div className="flex h-full items-center justify-center p-6 text-center text-xs text-muted-foreground">
            {t("batch.library.noMatchesTitle")}
          </div>
        ) : items.length === 0 ? (
          <div className="flex h-full items-center justify-center p-6 text-center text-xs text-muted-foreground">
            {t("batch.library.collection.emptyCollection")}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {groups.map((group) => {
              const key = group.relDir || "__root";
              const collapsed = !!collapsedDirs[key];
              return (
                <div key={key} className="flex flex-col gap-0.5">
                  {showGroupHeaders && (
                    <button
                      type="button"
                      onClick={() => setCollapsedDirs((c) => ({ ...c, [key]: !c[key] }))}
                      className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-start text-[0.6875rem] font-semibold text-muted-foreground transition-colors outline-none hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                    >
                      <ChevronDown className={cn("size-3 shrink-0 transition-transform", collapsed && "-rotate-90")} />
                      <Folder className="size-3 shrink-0 text-primary/75" />
                      <span
                        className="min-w-0 flex-1 truncate"
                        title={group.relDir || t("batch.units.rootFolder")}
                      >
                        {group.relDir ? (
                          <bdi dir={isLatinName(group.relDir) ? "ltr" : "auto"}>{group.relDir}</bdi>
                        ) : (
                          t("batch.units.rootFolder")
                        )}
                      </span>
                      <span className="shrink-0 tabular-nums">{fa(group.items.length)}</span>
                    </button>
                  )}

                  {!collapsed &&
                    group.items.map((item) => {
                      const active = item.id === selectedItemId;
                      const langCode = item.language ? LANGUAGE_CODE_BY_VALUE[item.language] : undefined;
                      const langLabel = langCode ? t(`languages.${langCode}`) : item.language?.trim() || null;
                      const showSourceSub =
                        item.sourceName &&
                        item.sourceName.trim() !== "" &&
                        item.sourceName.trim() !== item.title.trim();

                      return (
                        <div
                          key={item.id}
                          role="button"
                          tabIndex={0}
                          aria-current={active ? "true" : undefined}
                          onClick={() => onSelectItem(item.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              onSelectItem(item.id);
                            }
                          }}
                          className={cn(
                            "group/item flex cursor-pointer items-start gap-2 rounded-xl border px-2.5 py-2 text-start transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                            active
                              ? "border-primary/40 bg-primary/10 text-foreground shadow-2xs"
                              : "border-transparent text-foreground/85 hover:border-border/80 hover:bg-foreground/[0.04]",
                          )}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground"
                                title={item.title}
                              >
                                <bdi dir={isLatinName(item.title) ? "ltr" : "auto"}>{item.title}</bdi>
                              </span>
                              {langLabel && (
                                <Badge
                                  variant="secondary"
                                  className="h-4.5 shrink-0 rounded-full px-1.5 text-[0.625rem] font-medium"
                                >
                                  <span dir="auto">{langLabel}</span>
                                </Badge>
                              )}
                            </div>

                            {showSourceSub && (
                              <div
                                className="mt-0.5 truncate text-[0.6875rem] text-muted-foreground/80"
                                title={item.sourceName}
                              >
                                <bdi dir={isLatinName(item.sourceName) ? "ltr" : "auto"}>{item.sourceName}</bdi>
                              </div>
                            )}

                            <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[0.6875rem] text-muted-foreground tabular-nums">
                              {item.durationSecs != null && item.durationSecs > 0 && (
                                <span>{formatDurationClock(item.durationSecs)}</span>
                              )}
                              {item.pages != null && item.pages > 0 && (
                                <span>{t("batch.units.page", { n: formatCount(item.pages) })}</span>
                              )}
                              <span>{t("batch.library.wordsCount", { n: formatCount(item.words) })}</span>
                              <span className="opacity-75">• {formatShortDate(item.updatedAt, i18n.language)}</span>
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
                                  "mt-0.5 grid size-6 shrink-0 place-items-center rounded-md transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                                  item.favorite
                                    ? "text-warning opacity-100 hover:bg-warning/12"
                                    : "text-muted-foreground opacity-0 group-hover/item:opacity-100 hover:bg-foreground/8 hover:text-foreground focus-visible:opacity-100",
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
                      );
                    })}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
