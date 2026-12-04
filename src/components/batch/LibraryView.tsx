import {
  AudioLines,
  Check,
  Copy,
  Download,
  FileText,
  FolderSync,
  Languages,
  LibraryBig,
} from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { copyText } from "@/lib/io";
import { useLibrary } from "@/lib/library/store";
import { fa } from "@/lib/rtl";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";
import { formatCount, isLatinName } from "./batch-format";
import { ExportCollectionDialog } from "./ExportCollectionDialog";

const Markdown = lazy(() => import("@/components/markdown").then((m) => ({ default: m.Markdown })));

export function LibraryView() {
  const { t } = useTranslation();
  const collections = useLibrary((s) => s.collections);
  const items = useLibrary((s) => s.items);
  const readItemText = useLibrary((s) => s.readItemText);
  const libraryCollectionId = useApp((s) => s.libraryCollectionId);
  const openBatchWizard = useApp((s) => s.openBatchWizard);

  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(
    libraryCollectionId ?? collections[0]?.id ?? null,
  );
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [text, setText] = useState<string>("");
  const [loadingText, setLoadingText] = useState(false);
  const [copied, setCopied] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  useEffect(() => {
    if (libraryCollectionId && collections.some((c) => c.id === libraryCollectionId)) {
      setSelectedCollectionId(libraryCollectionId);
    } else if (!selectedCollectionId && collections[0]) {
      setSelectedCollectionId(collections[0].id);
    }
  }, [libraryCollectionId, collections, selectedCollectionId]);

  const activeCollection = useMemo(
    () => collections.find((c) => c.id === selectedCollectionId) ?? collections[0] ?? null,
    [collections, selectedCollectionId],
  );

  const collectionItems = useMemo(() => {
    if (!activeCollection) return [];
    const byId = new Map(items.filter((it) => it.collectionId === activeCollection.id).map((it) => [it.id, it]));
    const ordered = activeCollection.itemIds.map((id) => byId.get(id)).filter((x): x is NonNullable<typeof x> => !!x);
    const seen = new Set(ordered.map((x) => x.id));
    for (const it of byId.values()) {
      if (!seen.has(it.id)) ordered.push(it);
    }
    return ordered;
  }, [activeCollection, items]);

  const activeItem = useMemo(
    () => collectionItems.find((it) => it.id === selectedItemId) ?? collectionItems[0] ?? null,
    [collectionItems, selectedItemId],
  );

  useEffect(() => {
    if (!activeItem) {
      setText("");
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
  }, [activeItem, readItemText]);

  const totalWords = useMemo(() => items.reduce((acc, it) => acc + it.words, 0), [items]);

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

  if (collections.length === 0) {
    return (
      <main className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-6">
        <div className="flex max-w-md flex-col items-center text-center">
          <div className="mb-4 grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary">
            <LibraryBig className="size-7" />
          </div>
          <h1 className="text-lg font-bold text-foreground">{t("batch.library.emptyTitle")}</h1>
          <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{t("batch.library.emptyHint")}</p>
          <Button className="mt-5 rounded-xl" onClick={() => openBatchWizard()}>
            <FolderSync className="size-4" />
            {t("batch.library.newBatch")}
          </Button>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border/70 px-6 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-bold text-foreground">{t("batch.library.title")}</h1>
            <Badge variant="secondary" className="tabular-nums">
              {t("batch.library.itemsCount", { n: formatCount(items.length) })}
            </Badge>
            <span className="text-xs text-muted-foreground tabular-nums">
              {t("batch.library.wordsCount", { n: formatCount(totalWords) })}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">{t("batch.library.subtitle")}</p>
        </div>
        {activeCollection && (
          <Button variant="outline" size="sm" className="rounded-xl" onClick={() => setExportOpen(true)}>
            <Download className="size-3.5" />
            {t("batch.library.exportCollection")}
          </Button>
        )}
      </header>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Collections + items sidebar */}
        <aside className="flex w-72 shrink-0 flex-col border-e border-border/60 bg-card/40">
          <div className="border-b border-border/50 p-2.5">
            <div className="mb-1.5 px-2 text-[0.6875rem] font-semibold text-muted-foreground">
              {t("batch.library.allCollections")} ({fa(collections.length)})
            </div>
            <div className="flex max-h-44 flex-col gap-0.5 overflow-y-auto">
              {collections.map((col) => {
                const isSelected = col.id === activeCollection?.id;
                const Icon = col.kind === "transcribe" ? AudioLines : col.kind === "translate" ? Languages : FileText;
                return (
                  <button
                    key={col.id}
                    type="button"
                    onClick={() => {
                      setSelectedCollectionId(col.id);
                      setSelectedItemId(null);
                    }}
                    className={cn(
                      "flex items-center gap-2 rounded-xl px-2.5 py-2 text-start text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                      isSelected
                        ? "sidebar-item-active"
                        : "text-foreground/80 hover:bg-foreground/5 hover:text-foreground",
                    )}
                  >
                    <Icon className="size-3.5 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1 truncate font-medium" dir="auto">
                      {col.title}
                    </span>
                    <span className="shrink-0 text-[0.6875rem] text-muted-foreground tabular-nums">
                      {fa(col.itemIds.length)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
            <div className="flex flex-col gap-0.5">
              {collectionItems.map((it) => {
                const isSelected = it.id === activeItem?.id;
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => setSelectedItemId(it.id)}
                    className={cn(
                      "flex flex-col gap-0.5 rounded-xl px-2.5 py-2 text-start transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                      isSelected
                        ? "bg-primary/10 text-foreground ring-1 ring-primary/25"
                        : "text-foreground/85 hover:bg-foreground/5",
                    )}
                  >
                    <span className="truncate text-xs font-medium">
                      <bdi dir={isLatinName(it.title) ? "ltr" : "auto"}>{it.title}</bdi>
                    </span>
                    <span className="text-[0.6875rem] text-muted-foreground tabular-nums">
                      {t("batch.library.wordsCount", { n: formatCount(it.words) })}
                      {it.relDir ? ` • ${it.relDir}` : ""}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Reader pane */}
        <section className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {!activeItem ? (
            <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
              {t("batch.library.selectItemHint")}
            </div>
          ) : (
            <>
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border/50 px-6 py-3">
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-bold text-foreground">
                    <bdi dir={isLatinName(activeItem.title) ? "ltr" : "auto"}>{activeItem.title}</bdi>
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                    {t("batch.library.wordsCount", { n: formatCount(activeItem.words) })}
                    {activeItem.model ? ` • ${activeItem.model}` : ""}
                  </p>
                </div>
                <Button variant="outline" size="sm" className="rounded-xl" onClick={() => void handleCopy()}>
                  {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
                  {copied ? t("batch.library.copiedText") : t("batch.library.copyText")}
                </Button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
                <div className="mx-auto max-w-3xl">
                  {loadingText ? (
                    <p className="text-sm text-muted-foreground">{t("batch.library.loadingText")}</p>
                  ) : (
                    <div className="doc answer-card">
                      <Suspense
                        fallback={
                          <pre dir="auto" className="font-sans whitespace-pre-wrap">
                            {text}
                          </pre>
                        }
                      >
                        <Markdown text={text} />
                      </Suspense>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      <ExportCollectionDialog
        collectionId={activeCollection?.id ?? null}
        open={exportOpen}
        onOpenChange={setExportOpen}
      />
    </main>
  );
}
