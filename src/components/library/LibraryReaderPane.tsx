import { revealItemInDir } from "@tauri-apps/plugin-opener";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  Download,
  FileCode2,
  FileText,
  FileType,
  FileType2,
  FolderOpen,
  MessageSquarePlus,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  Star,
  Trash2,
} from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import {
  formatCount,
  formatDurationClock,
  formatShortDate,
  isLatinName,
} from "@/components/batch/batch-format";
import { TaskIcon } from "@/components/TaskIcon";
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

function ToolbarIconButton({
  label,
  onClick,
  active,
  destructive,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  destructive?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
          className={cn(
            "size-8 rounded-lg text-muted-foreground hover:text-foreground",
            active && "bg-warning/14 text-warning hover:text-warning",
            destructive && "hover:bg-destructive/10 hover:text-destructive",
          )}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function LibraryReaderPane({
  item,
  text,
  loading,
  showBackButton,
  onBack,
  showItemsToggle,
  itemsCollapsed,
  onToggleItemsPane,
  onRename,
  onToggleFavorite,
  onDelete,
  className,
}: {
  item: LibraryItem | null;
  text: string;
  loading: boolean;
  showBackButton?: boolean;
  onBack?: () => void;
  showItemsToggle?: boolean;
  itemsCollapsed?: boolean;
  onToggleItemsPane?: () => void;
  onRename: (nextTitle: string) => void;
  onToggleFavorite: () => void;
  onDelete: () => void;
  className?: string;
}) {
  const { t, i18n } = useTranslation();
  const isRtl = isRtlLang(i18n.language);
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;
  const CollapseItemsIcon = isRtl ? PanelRightClose : PanelLeftClose;
  const ExpandItemsIcon = isRtl ? PanelRightOpen : PanelLeftOpen;
  const ItemsToggleIcon = itemsCollapsed ? ExpandItemsIcon : CollapseItemsIcon;
  const itemsToggleLabel = itemsCollapsed
    ? t("batch.library.nav.showItems")
    : t("batch.library.nav.hideItems");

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
  }, [item?.id]);

  useEffect(() => {
    if (renaming) {
      renameCanceledRef.current = false;
      requestAnimationFrame(() => renameInputRef.current?.select());
    }
  }, [renaming]);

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

  if (!item) {
    return (
      <section className={cn("relative flex min-h-0 flex-1 flex-col overflow-hidden", className)}>
        {showItemsToggle && onToggleItemsPane && itemsCollapsed && (
          <div className="flex shrink-0 items-center border-b border-border bg-card/85 px-4 py-2.5">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={itemsToggleLabel}
                  onClick={onToggleItemsPane}
                  className="size-8 rounded-lg text-muted-foreground hover:text-foreground"
                >
                  <ItemsToggleIcon className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{itemsToggleLabel}</TooltipContent>
            </Tooltip>
          </div>
        )}
        <div className="flex min-h-0 flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
          {t("batch.library.selectItemHint")}
        </div>
      </section>
    );
  }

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
  const langLabel = langCode ? t(`languages.${langCode}`) : item.language;
  const saveMainLabel = t("export.saveAs", { format: exportFormatLabel(lastExportFormat) });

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
            { taskId: "summarize", icon: "summarize", label: t("batch.library.item.continueSummarize") },
            { taskId: "translate", icon: "translate", label: t("batch.library.item.continueTranslate") },
            { taskId: "free", icon: "free", label: t("batch.library.item.continueFree") },
          ]
        : [
            { taskId: "free", icon: "free", label: t("batch.library.item.continueFree") },
            { taskId: "translate", icon: "translate", label: t("batch.library.item.continueTranslate") },
            { taskId: "correct", icon: "correct", label: t("batch.library.item.continueCorrect") },
            { taskId: "summarize", icon: "summarize", label: t("batch.library.item.continueSummarize") },
          ];

  const primaryChatOption = chatOptions[0];

  return (
    <section className={cn("flex min-h-0 flex-1 flex-col overflow-hidden", className)}>
      {/* Sticky two-row header: Row 1 = nav + full-width title & meta, Row 2 = wrapping end-aligned toolbar */}
      <div className="sticky top-0 z-10 flex shrink-0 flex-col gap-2 border-b border-border bg-card/90 px-4 py-3 backdrop-blur-xs sm:px-5">
        {/* Row 1: navigation button + full-width title + meta line */}
        <div className="flex w-full min-w-0 items-start gap-2">
          {showBackButton && onBack && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("batch.library.nav.backToItems")}
                  onClick={onBack}
                  className="mt-0.5 size-7.5 shrink-0 rounded-lg text-muted-foreground hover:text-foreground"
                >
                  <BackIcon className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("batch.library.nav.backToItems")}</TooltipContent>
            </Tooltip>
          )}

          {!showBackButton && showItemsToggle && onToggleItemsPane && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={itemsToggleLabel}
                  aria-pressed={!!itemsCollapsed}
                  onClick={onToggleItemsPane}
                  className="mt-0.5 size-7.5 shrink-0 rounded-lg text-muted-foreground hover:text-foreground"
                >
                  <ItemsToggleIcon className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{itemsToggleLabel}</TooltipContent>
            </Tooltip>
          )}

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
                className="h-8 w-full max-w-md rounded-lg border border-primary/50 bg-background px-2.5 text-sm font-bold text-foreground outline-none ring-2 ring-primary/20"
              />
            ) : (
              <Tooltip>
                <TooltipTrigger asChild>
                  <h2 className="w-full truncate text-sm leading-6 font-bold text-foreground">
                    <bdi dir={isLatinName(item.title) ? "ltr" : "auto"}>{item.title}</bdi>
                  </h2>
                </TooltipTrigger>
                <TooltipContent side="bottom" align="start" className="max-w-md break-words" dir="auto">
                  {item.title}
                </TooltipContent>
              </Tooltip>
            )}

            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.6875rem] text-muted-foreground tabular-nums">
              <span className="whitespace-nowrap">
                {t("batch.library.wordsCount", { n: formatCount(item.words) })}
              </span>
              {item.durationSecs != null && item.durationSecs > 0 && (
                <span className="whitespace-nowrap">
                  • <bdi dir="ltr">{formatDurationClock(item.durationSecs)}</bdi>
                </span>
              )}
              {item.pages != null && item.pages > 0 && (
                <span className="whitespace-nowrap">
                  • {t("batch.units.page", { n: formatCount(item.pages) })}
                </span>
              )}
              {langLabel && (
                <Badge variant="secondary" className="h-4.5 rounded-full border border-border/60 px-1.5 text-[0.625rem]">
                  <span dir="auto">{langLabel}</span>
                </Badge>
              )}
              {item.model && (
                <span className="inline-flex max-w-full items-center gap-1 whitespace-nowrap opacity-85">
                  <span aria-hidden>•</span>
                  <bdi dir="ltr" className="truncate">
                    {item.model}
                  </bdi>
                </span>
              )}
              <span className="whitespace-nowrap opacity-80">
                • {formatShortDate(item.updatedAt, i18n.language)}
              </span>
            </div>
          </div>
        </div>

        {/* Row 2: end-aligned actions toolbar */}
        <div className="flex w-full flex-wrap items-center justify-end gap-1.5">
          <ToolbarIconButton
            label={copied ? t("batch.library.copiedText") : t("batch.library.copyText")}
            disabled={loading || !text.trim()}
            onClick={() => void handleCopy()}
          >
            {copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
          </ToolbarIconButton>

          {/* Split save/export button matching AssistantMessage */}
          <div className="inline-flex h-8 items-center overflow-hidden rounded-lg border border-border bg-background transition-colors hover:border-primary/45">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  disabled={loading || !text.trim()}
                  aria-label={saveMainLabel}
                  onClick={() => void handleSave(lastExportFormat)}
                  className="inline-flex h-full items-center justify-center ps-2.5 pe-2 text-muted-foreground transition-colors outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:bg-foreground/8 focus-visible:text-foreground disabled:pointer-events-none disabled:opacity-45"
                >
                  <Download className="size-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent>{saveMainLabel}</TooltipContent>
            </Tooltip>
            <span className="h-4 w-px bg-border" aria-hidden />
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild disabled={loading || !text.trim()}>
                    <button
                      type="button"
                      aria-label={t("export.menuAria")}
                      className="inline-flex h-full items-center justify-center px-1.5 text-muted-foreground transition-colors outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:bg-foreground/8 focus-visible:text-foreground disabled:pointer-events-none disabled:opacity-45 data-[state=open]:bg-foreground/8 data-[state=open]:text-foreground"
                    >
                      <ChevronDown className="size-3.5" />
                    </button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent>{t("export.menuAria")}</TooltipContent>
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

          {/* Continue in chat split button */}
          <div className="inline-flex h-8 items-center overflow-hidden rounded-lg border border-border bg-background transition-colors hover:border-primary/45">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  disabled={loading || !text.trim()}
                  onClick={() => handleContinueInChat(primaryChatOption.taskId)}
                  className="inline-flex h-full items-center gap-1.5 ps-2.5 pe-2 text-xs font-medium text-foreground/90 transition-colors outline-none hover:bg-primary/10 hover:text-primary focus-visible:bg-primary/10 focus-visible:text-primary disabled:pointer-events-none disabled:opacity-45"
                >
                  <MessageSquarePlus className="size-3.5 shrink-0 text-primary" />
                  <span className="whitespace-nowrap">{t("batch.library.item.continueInChat")}</span>
                </button>
              </TooltipTrigger>
              <TooltipContent>{primaryChatOption.label}</TooltipContent>
            </Tooltip>
            <span className="h-4 w-px bg-border" aria-hidden />
            <DropdownMenu>
              <DropdownMenuTrigger asChild disabled={loading || !text.trim()}>
                <button
                  type="button"
                  aria-label={t("batch.library.item.continueInChat")}
                  className="inline-flex h-full items-center justify-center px-1.5 text-muted-foreground transition-colors outline-none hover:bg-primary/10 hover:text-primary focus-visible:bg-primary/10 focus-visible:text-primary disabled:pointer-events-none disabled:opacity-45"
                >
                  <ChevronDown className="size-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="bottom" align="end" sideOffset={6} className="w-56">
                {chatOptions.map((opt) => (
                  <DropdownMenuItem key={opt.taskId} onSelect={() => handleContinueInChat(opt.taskId)}>
                    <TaskIcon icon="" id={opt.icon} className="size-4 text-primary/80" />
                    <span className="truncate">{opt.label}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <ToolbarIconButton
            label={item.favorite ? t("batch.library.item.favoriteRemove") : t("batch.library.item.favoriteAdd")}
            active={!!item.favorite}
            onClick={onToggleFavorite}
          >
            <Star className={cn("size-4", item.favorite && "fill-current")} />
          </ToolbarIconButton>

          <ToolbarIconButton
            label={t("batch.library.item.rename")}
            onClick={() => {
              setTitleDraft(item.title);
              setRenaming(true);
            }}
          >
            <Pencil className="size-4" />
          </ToolbarIconButton>

          {item.sourcePath && (
            <ToolbarIconButton
              label={t("batch.library.item.showSource")}
              onClick={() => void handleRevealSource()}
            >
              <FolderOpen className="size-4" />
            </ToolbarIconButton>
          )}

          <ToolbarIconButton
            label={t("batch.library.item.delete")}
            destructive
            onClick={onDelete}
          >
            <Trash2 className="size-4" />
          </ToolbarIconButton>
        </div>
      </div>

      {/* Document body: matches AssistantMessage (.answer-card + .doc) centered at ~72ch */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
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
                <div ref={sentinelRef} className="mt-5 flex flex-wrap items-center justify-center gap-2 border-t border-border/80 pt-4">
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
