import { revealItemInDir } from "@tauri-apps/plugin-opener";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Ellipsis,
  FileCode2,
  FileText,
  FileType,
  FileType2,
  FolderOpen,
  MessageSquarePlus,
  Pencil,
  Star,
  Trash2,
} from "lucide-react";
import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import {
  formatCount,
  formatDurationClock,
  formatShortDate,
  isLatinName,
} from "@/components/batch/batch-format";
import { TaskIcon } from "@/components/TaskIcon";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { isRtlLang } from "@/i18n";
import { inTauri } from "@/lib/agy";
import { exportFormatLabel, openDocumentInWord, saveDocument } from "@/lib/export/exporting";
import { copyText } from "@/lib/io";
import type { LibraryItem } from "@/lib/library/types";
import { useApp, type ExportFormat } from "@/lib/store";
import { LANGUAGE_CODE_BY_VALUE } from "@/lib/tasks";
import { cn } from "@/lib/utils";

const Markdown = lazy(() => import("@/components/markdown").then((m) => ({ default: m.Markdown })));

const PROGRESSIVE_CHAR_THRESHOLD = 24_000;
const SECTION_TARGET_PARAS = 140;
const SECTION_TARGET_CHARS = 24_000;
const INITIAL_SECTIONS = 2;
const SECTION_STEP = 2;

/**
 * Split long Markdown documents (such as a 500-page translation) into renderable sections
 * along top-level headings or every ~140 paragraphs, without breaking fenced code blocks.
 */
function splitMarkdownSections(raw: string): string[] {
  if (!raw) return [];
  if (raw.length <= PROGRESSIVE_CHAR_THRESHOLD) return [raw];

  const lines = raw.replace(/\r\n?/g, "\n").split("\n");
  const sections: string[] = [];
  let buf: string[] = [];
  let bufChars = 0;
  let blankParas = 0;
  let inFence = false;

  const flush = () => {
    const joined = buf.join("\n").trim();
    if (joined) sections.push(joined);
    buf = [];
    bufChars = 0;
    blankParas = 0;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (/^```/.test(trimmed)) {
      inFence = !inFence;
      buf.push(line);
      bufChars += line.length + 1;
      continue;
    }

    if (!inFence && /^#{1,2}\s+\S/.test(trimmed) && bufChars >= 8_000) {
      flush();
    }

    buf.push(line);
    bufChars += line.length + 1;

    if (!inFence && trimmed === "") {
      blankParas++;
      if (blankParas >= SECTION_TARGET_PARAS || bufChars >= SECTION_TARGET_CHARS) {
        flush();
      }
    }
  }
  flush();

  return sections.length > 0 ? sections : [raw];
}

export function LibraryReaderPane({
  item,
  collectionTitle,
  itemIndex,
  itemCount,
  text,
  loading,
  onBack,
  onPrev,
  onNext,
  onRename,
  onToggleFavorite,
  onDelete,
  className,
}: {
  item: LibraryItem;
  collectionTitle?: string;
  itemIndex: number;
  itemCount: number;
  text: string;
  loading: boolean;
  onBack: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  onRename: (nextTitle: string) => void;
  onToggleFavorite: () => void;
  onDelete: () => void;
  className?: string;
}) {
  const { t, i18n } = useTranslation();
  const isRtl = isRtlLang(i18n.language);
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;
  const PrevIcon = isRtl ? ChevronRight : ChevronLeft;
  const NextIcon = isRtl ? ChevronLeft : ChevronRight;

  const hasPrev = itemIndex > 0 && !!onPrev;
  const hasNext = itemIndex >= 0 && itemIndex < itemCount - 1 && !!onNext;

  const lastExportFormat = useApp((s) => s.settings.lastExportFormat);
  const sendToComposer = useApp((s) => s.sendToComposer);

  const docRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const renameCanceledRef = useRef(false);

  const [copied, setCopied] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [visibleSections, setVisibleSections] = useState(INITIAL_SECTIONS);

  const sections = useMemo(() => splitMarkdownSections(text), [text]);
  const allRendered = visibleSections >= sections.length;

  useEffect(() => {
    setVisibleSections(INITIAL_SECTIONS);
    setRenaming(false);
    setCopied(false);
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [item.id]);

  useEffect(() => {
    if (renaming) {
      renameCanceledRef.current = false;
      requestAnimationFrame(() => renameInputRef.current?.select());
    }
  }, [renaming]);

  // Keyboard ← / → navigation through the collection while reading.
  useEffect(() => {
    if (renaming || itemCount <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) {
        return;
      }

      const goNext = isRtl ? e.key === "ArrowLeft" : e.key === "ArrowRight";
      const goPrev = isRtl ? e.key === "ArrowRight" : e.key === "ArrowLeft";
      if (goNext && hasNext && onNext) {
        e.preventDefault();
        onNext();
      } else if (goPrev && hasPrev && onPrev) {
        e.preventDefault();
        onPrev();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [renaming, itemCount, isRtl, hasNext, hasPrev, onNext, onPrev]);

  // Progressively load more sections as the user scrolls down long documents.
  useEffect(() => {
    if (allRendered || loading) return;
    const root = scrollRef.current;
    const sentinel = sentinelRef.current;
    if (!root || !sentinel || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleSections((cur) => Math.min(sections.length, cur + SECTION_STEP));
        }
      },
      { root, rootMargin: "450px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [allRendered, loading, sections.length, visibleSections]);

  const commitRename = (save: boolean) => {
    if (!save) {
      renameCanceledRef.current = true;
      setRenaming(false);
      return;
    }
    if (renameCanceledRef.current) return;
    const clean = titleDraft.trim();
    if (clean && clean !== item.title) {
      onRename(clean);
    }
    setRenaming(false);
  };

  const handleCopy = async () => {
    if (!text.trim()) return;
    try {
      await copyText(text.trim());
      setCopied(true);
      toast.success(t("batch.library.copiedText"));
      setTimeout(() => setCopied(false), 1800);
    } catch (err) {
      toast.error(t("common.toasts.copyFailed"), { description: String(err) });
    }
  };

  const exportTarget = () => ({
    title: item.title || item.sourceName,
    text,
    // Read the rendered DOM when complete; for partially mounted giant docs fall back to full markdown.
    el: allRendered ? docRef.current : null,
  });

  const handleSave = async (format: ExportFormat) => {
    await saveDocument(format, exportTarget());
  };

  const handleOpenInWord = async () => {
    await openDocumentInWord(exportTarget());
  };

  const handleContinueInChat = (taskId: string) => {
    if (!text.trim()) return;
    // Open a brand-new chat session with this text prefilled in the composer.
    useApp.setState({ activeSessionId: null });
    sendToComposer(text.trim(), taskId);
  };

  const handleRevealSource = async () => {
    if (!item.sourcePath) return;
    if (!inTauri) {
      toast.info(t("batch.library.item.showSourceDesktopOnly"));
      return;
    }
    try {
      await revealItemInDir(item.sourcePath);
    } catch (err) {
      toast.error(t("batch.library.item.showSourceFailed"), { description: String(err) });
    }
  };

  const langCode = item.language ? LANGUAGE_CODE_BY_VALUE[item.language] : undefined;
  const langLabel = langCode ? t(`languages.${langCode}`) : item.language?.trim() || null;
  const saveMainLabel = t("export.saveAs", { format: exportFormatLabel(lastExportFormat) });
  const backLabel = collectionTitle
    ? t("batch.library.nav.backToCollection", { title: collectionTitle })
    : t("batch.library.nav.backToItems");

  // Order chat follow-up tasks contextually based on item kind.
  const chatOptions =
    item.kind === "transcript"
      ? [
          { taskId: "translate", icon: "translate", label: t("batch.library.item.continueTranslate") },
          { taskId: "correct", icon: "correct", label: t("batch.library.item.continueCorrect") },
          { taskId: "summarize", icon: "summarize", label: t("batch.library.item.continueSummarize") },
          { taskId: "free", icon: "free", label: t("batch.library.item.continueFree") },
        ]
      : item.kind === "translation"
        ? [
            { taskId: "correct", icon: "correct", label: t("batch.library.item.continueCorrect") },
            { taskId: "translate", icon: "translate", label: t("batch.library.item.continueTranslate") },
            { taskId: "summarize", icon: "summarize", label: t("batch.library.item.continueSummarize") },
            { taskId: "free", icon: "free", label: t("batch.library.item.continueFree") },
          ]
        : [
            { taskId: "translate", icon: "translate", label: t("batch.library.item.continueTranslate") },
            { taskId: "correct", icon: "correct", label: t("batch.library.item.continueCorrect") },
            { taskId: "summarize", icon: "summarize", label: t("batch.library.item.continueSummarize") },
            { taskId: "free", icon: "free", label: t("batch.library.item.continueFree") },
          ];

  const metaParts: React.ReactNode[] = [
    <span key="words">{t("batch.library.wordsCount", { n: formatCount(item.words) })}</span>,
  ];
  if (item.durationSecs != null && item.durationSecs > 0) {
    metaParts.push(
      <bdi key="dur" dir="ltr">
        {formatDurationClock(item.durationSecs)}
      </bdi>,
    );
  }
  if (item.pages != null && item.pages > 0) {
    metaParts.push(<span key="pages">{t("batch.units.page", { n: formatCount(item.pages) })}</span>);
  }
  if (langLabel) {
    metaParts.push(
      <span key="lang" dir="auto">
        {langLabel}
      </span>,
    );
  }
  if (item.model) {
    metaParts.push(
      <bdi key="model" dir="ltr">
        {item.model}
      </bdi>,
    );
  }
  metaParts.push(<span key="date">{formatShortDate(item.updatedAt, i18n.language)}</span>);

  const posLabel =
    itemCount > 1
      ? t("batch.library.nav.itemPosition", {
          current: formatCount(itemIndex + 1),
          total: formatCount(itemCount),
        })
      : null;

  return (
    <section className={cn("flex min-h-0 flex-1 flex-col overflow-hidden", className)}>
      {/* Slim single-row reader top bar */}
      <header className="sticky top-0 z-10 flex shrink-0 items-center gap-2 border-b border-border/80 bg-card/90 px-4 py-2.5 backdrop-blur-xs sm:gap-3 sm:px-6">
        {/* Back to collection */}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onBack}
              className="h-8 max-w-[9.5rem] shrink-0 gap-1.5 rounded-lg px-2 text-xs font-medium text-muted-foreground hover:text-foreground sm:max-w-[13rem]"
            >
              <BackIcon className="size-4 shrink-0" />
              <span className="truncate" dir="auto">
                {backLabel}
              </span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" align="start" className="max-w-sm break-words" dir="auto">
            {backLabel}
          </TooltipContent>
        </Tooltip>

        <span className="h-5 w-px shrink-0 bg-border/75" aria-hidden />

        {/* Item title + ONE muted meta line */}
        <div className="min-w-0 flex-1">
          {renaming ? (
            <input
              ref={renameInputRef}
              value={titleDraft}
              dir="auto"
              aria-label={t("batch.library.item.renameAria")}
              onChange={(e) => setTitleDraft(e.target.value)}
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
              className="h-7.5 w-full max-w-md rounded-lg border border-primary/50 bg-background px-2.5 text-sm font-bold text-foreground outline-none ring-2 ring-primary/20"
            />
          ) : (
            <div className="flex min-w-0 items-center gap-1.5">
              <Tooltip>
                <TooltipTrigger asChild>
                  <h1 className="min-w-0 truncate text-sm leading-5 font-bold text-foreground">
                    <bdi dir={isLatinName(item.title) ? "ltr" : "auto"}>{item.title}</bdi>
                  </h1>
                </TooltipTrigger>
                <TooltipContent side="bottom" align="start" className="max-w-md break-words" dir="auto">
                  {item.title}
                </TooltipContent>
              </Tooltip>
              {item.favorite && (
                <Star className="size-3.5 shrink-0 fill-current text-warning" aria-hidden />
              )}
            </div>
          )}

          <p className="mt-0.5 truncate text-[0.6875rem] leading-4 text-muted-foreground tabular-nums">
            {metaParts.map((part, i) => (
              <Fragment key={i}>
                {i > 0 && (
                  <span className="mx-1.5 opacity-55" aria-hidden>
                    ·
                  </span>
                )}
                {part}
              </Fragment>
            ))}
          </p>
        </div>

        {/* End controls: Prev/Next arrows + Primary Save split + Copy icon + «…» menu */}
        <div className="flex shrink-0 items-center gap-1.5">
          {itemCount > 1 && (
            <div className="me-0.5 inline-flex h-8 items-center rounded-lg border border-border/80 bg-background/80 p-0.5">
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    disabled={!hasPrev}
                    aria-label={t("batch.library.nav.prevItem")}
                    onClick={onPrev}
                    className="grid size-6.5 place-items-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-35"
                  >
                    <PrevIcon className="size-3.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  <span>{t("batch.library.nav.prevItem")}</span>
                  {posLabel && <span className="ms-1.5 opacity-75">({posLabel})</span>}{" "}
                  <Kbd dir="ltr">{isRtl ? "→" : "←"}</Kbd>
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    disabled={!hasNext}
                    aria-label={t("batch.library.nav.nextItem")}
                    onClick={onNext}
                    className="grid size-6.5 place-items-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-35"
                  >
                    <NextIcon className="size-3.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">
                  <span>{t("batch.library.nav.nextItem")}</span>
                  {posLabel && <span className="ms-1.5 opacity-75">({posLabel})</span>}{" "}
                  <Kbd dir="ltr">{isRtl ? "←" : "→"}</Kbd>
                </TooltipContent>
              </Tooltip>
            </div>
          )}

          {/* 1. Primary «ذخیره» split button */}
          <div className="inline-flex h-8 items-center overflow-hidden rounded-lg bg-primary-solid text-primary-foreground shadow-xs">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  disabled={loading || !text.trim()}
                  aria-label={saveMainLabel}
                  onClick={() => void handleSave(lastExportFormat)}
                  className="inline-flex h-full items-center gap-1.5 ps-2.5 pe-2 text-xs font-semibold transition-colors outline-none hover:bg-primary-foreground/12 focus-visible:bg-primary-foreground/15 disabled:pointer-events-none disabled:opacity-45"
                >
                  <Download className="size-3.5 shrink-0" />
                  <span>{t("batch.library.item.save")}</span>
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{saveMainLabel}</TooltipContent>
            </Tooltip>
            <span className="h-4 w-px bg-primary-foreground/25" aria-hidden />
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild disabled={loading || !text.trim()}>
                    <button
                      type="button"
                      aria-label={t("export.menuAria")}
                      className="inline-flex h-full items-center justify-center px-1.5 transition-colors outline-none hover:bg-primary-foreground/12 focus-visible:bg-primary-foreground/15 disabled:pointer-events-none disabled:opacity-45 data-[state=open]:bg-primary-foreground/15"
                    >
                      <ChevronDown className="size-3.5" />
                    </button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent side="bottom">{t("export.menuAria")}</TooltipContent>
              </Tooltip>
              <DropdownMenuContent side="bottom" align="end" sideOffset={6} className="w-56">
                <DropdownMenuItem onSelect={() => void handleSave("docx")}>
                  <FileType2 />
                  <span className="flex-1">{t("export.formats.word")}</span>
                  {lastExportFormat === "docx" && <Check className="size-3.5 text-primary" />}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void handleOpenInWord()}>
                  <FileType />
                  <span className="flex-1">{t("export.openInWord")}</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => void handleSave("pdf")}>
                  <FileText />
                  <span className="flex-1">{t("export.formats.pdf")}</span>
                  {lastExportFormat === "pdf" && <Check className="size-3.5 text-primary" />}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void handleSave("txt")}>
                  <FileText />
                  <span className="flex-1">{t("export.formats.plainText")}</span>
                  {lastExportFormat === "txt" && <Check className="size-3.5 text-primary" />}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void handleSave("md")}>
                  <FileCode2 />
                  <span className="flex-1">{t("export.formats.markdown")}</span>
                  {lastExportFormat === "md" && <Check className="size-3.5 text-primary" />}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {/* 2. Copy icon button */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={copied ? t("batch.library.copiedText") : t("batch.library.copyText")}
                disabled={loading || !text.trim()}
                onClick={() => void handleCopy()}
                className="size-8 rounded-lg text-muted-foreground hover:text-foreground"
              >
                {copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {copied ? t("batch.library.copiedText") : t("batch.library.copyText")}
            </TooltipContent>
          </Tooltip>

          {/* 3. «…» overflow menu */}
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t("batch.library.item.moreActions")}
                    className="size-8 rounded-lg text-muted-foreground hover:text-foreground"
                  >
                    <Ellipsis className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent side="bottom">{t("batch.library.item.moreActions")}</TooltipContent>
            </Tooltip>
            <DropdownMenuContent side="bottom" align="end" sideOffset={6} className="w-56">
              <DropdownMenuSub>
                <DropdownMenuSubTrigger disabled={loading || !text.trim()}>
                  <MessageSquarePlus />
                  <span>{t("batch.library.item.continueInChat")}</span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-56">
                  {chatOptions.map((opt) => (
                    <DropdownMenuItem key={opt.taskId} onSelect={() => handleContinueInChat(opt.taskId)}>
                      <TaskIcon icon="" id={opt.icon} className="size-4 text-primary/80" />
                      <span className="truncate">{opt.label}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>

              <DropdownMenuItem onSelect={onToggleFavorite}>
                <Star className={cn(item.favorite && "fill-current text-warning")} />
                <span>
                  {item.favorite
                    ? t("batch.library.item.favoriteRemove")
                    : t("batch.library.item.favoriteAdd")}
                </span>
              </DropdownMenuItem>

              <DropdownMenuItem
                onSelect={() => {
                  setTitleDraft(item.title);
                  setRenaming(true);
                }}
              >
                <Pencil />
                <span>{t("batch.library.item.rename")}</span>
              </DropdownMenuItem>

              {item.sourcePath && (
                <DropdownMenuItem onSelect={() => void handleRevealSource()}>
                  <FolderOpen />
                  <span>{t("batch.library.item.showSource")}</span>
                </DropdownMenuItem>
              )}

              <DropdownMenuSeparator />

              <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                <Trash2 />
                <span>{t("batch.library.item.delete")}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {/* Book-page centered document body (~72ch) */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto w-full max-w-[72ch]">
          {loading ? (
            <div className="answer-card space-y-3 py-6">
              <div className="h-4 w-2/5 animate-pulse rounded bg-muted" />
              <div className="h-3.5 w-full animate-pulse rounded bg-muted/75" />
              <div className="h-3.5 w-11/12 animate-pulse rounded bg-muted/75" />
              <div className="h-3.5 w-4/5 animate-pulse rounded bg-muted/75" />
              <p className="pt-2 text-xs text-muted-foreground">{t("batch.library.loadingText")}</p>
            </div>
          ) : (
            <div className="answer-card">
              <div ref={docRef} className="doc">
                {sections.slice(0, visibleSections).map((section, idx) => (
                  <Suspense
                    key={`${item.id}-sec-${idx}`}
                    fallback={
                      <pre dir="auto" className="font-sans break-words whitespace-pre-wrap">
                        {section}
                      </pre>
                    }
                  >
                    <Markdown text={section} />
                  </Suspense>
                ))}
              </div>

              {!allRendered && (
                <div
                  ref={sentinelRef}
                  className="mt-5 flex flex-wrap items-center justify-center gap-2 border-t border-border/80 pt-4"
                >
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-xl text-xs tabular-nums"
                    onClick={() => setVisibleSections((cur) => Math.min(sections.length, cur + SECTION_STEP))}
                  >
                    {t("batch.library.item.loadMoreSections", {
                      shown: formatCount(Math.min(visibleSections, sections.length)),
                      total: formatCount(sections.length),
                    })}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="rounded-xl text-xs"
                    onClick={() => setVisibleSections(sections.length)}
                  >
                    {t("batch.library.item.showAllSections")}
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
