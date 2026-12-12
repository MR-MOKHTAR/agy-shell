import { Ellipsis, Search, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export function SidebarSectionHeader({
  title,
  query,
  searchOpen,
  searchPlaceholder,
  showSearch = true,
  hasActiveMenuFilter = false,
  menuContent,
  activeBanner,
  onQueryChange,
  onSearchOpenChange,
}: {
  title: string;
  query: string;
  searchOpen: boolean;
  searchPlaceholder: string;
  showSearch?: boolean;
  hasActiveMenuFilter?: boolean;
  menuContent?: ReactNode;
  activeBanner?: ReactNode;
  onQueryChange: (q: string) => void;
  onSearchOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (searchOpen) {
      const id = requestAnimationFrame(() => inputRef.current?.focus());
      return () => cancelAnimationFrame(id);
    }
  }, [searchOpen]);

  const closeSearch = () => {
    onQueryChange("");
    onSearchOpenChange(false);
  };

  const toggleSearch = () => {
    if (searchOpen) {
      closeSearch();
    } else {
      onSearchOpenChange(true);
    }
  };

  return (
    <div className="shrink-0">
      {/* 32px section header row */}
      <div className="flex h-8 items-center justify-between gap-2 px-3">
        <span className="truncate text-xs font-medium text-muted-foreground">{title}</span>

        <div className="flex shrink-0 items-center gap-1">
          {showSearch && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={toggleSearch}
                  aria-label={t("sidebar.searchToggleAria")}
                  aria-expanded={searchOpen}
                  className={cn(
                    "grid size-7 place-items-center rounded-md transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    searchOpen || query
                      ? "bg-accent text-accent-foreground"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground",
                  )}
                >
                  <Search className="size-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent>{t("sidebar.searchToggleAria")}</TooltipContent>
            </Tooltip>
          )}

          {menuContent && (
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={t("sidebar.moreOptionsAria")}
                      className={cn(
                        "relative grid size-7 place-items-center rounded-md transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        hasActiveMenuFilter
                          ? "bg-accent text-accent-foreground"
                          : "text-muted-foreground hover:bg-accent hover:text-foreground aria-expanded:bg-accent aria-expanded:text-accent-foreground",
                      )}
                    >
                      <Ellipsis className="size-4" />
                      {hasActiveMenuFilter && (
                        <span className="absolute top-1 end-1 size-1.5 rounded-full bg-primary" aria-hidden />
                      )}
                    </button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent>{t("sidebar.moreOptionsAria")}</TooltipContent>
              </Tooltip>
              <DropdownMenuContent align="start" className="w-52">
                {menuContent}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {/* Sliding inline search input */}
      <AnimatePresence initial={false}>
        {searchOpen && (
          <motion.div
            key="sidebar-inline-search"
            initial={reducedMotion ? false : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={reducedMotion ? undefined : { height: 0, opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.16, ease: "easeOut" }}
            className="overflow-hidden"
          >
            <div className="px-3 pt-1 pb-2">
              <label className="flex h-control items-center gap-2 rounded-md border border-input bg-background px-2 text-muted-foreground focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30">
                <Search className="size-4 shrink-0" />
                <input
                  ref={inputRef}
                  value={query}
                  onChange={(e) => onQueryChange(e.target.value)}
                  placeholder={searchPlaceholder}
                  dir="auto"
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      closeSearch();
                    }
                  }}
                  className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
                />
                <Tooltip>
                  <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label={t("sidebar.clearSearch")}
                    onClick={closeSearch}
                    className="grid size-5 shrink-0 place-items-center rounded-sm text-muted-foreground transition-colors hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="size-4" />
                  </button>
                  </TooltipTrigger>
                  <TooltipContent>{t("sidebar.clearSearch")}</TooltipContent>
                </Tooltip>
              </label>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Optional compact active filter banner */}
      {activeBanner && <div className="px-3 pb-2">{activeBanner}</div>}
    </div>
  );
}
