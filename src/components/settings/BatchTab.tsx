import { join } from "@tauri-apps/api/path";
import { openPath } from "@tauri-apps/plugin-opener";
import { BookOpenText, FolderOpen, HardDrive, Info, Loader2, RotateCcw, ShieldCheck, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { formatCount } from "@/components/batch/batch-format";
import { PageHeader, Row } from "@/components/settings/shared";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { inTauri } from "@/lib/agy";
import { appdataRoot, appdataSize, clearPdfChunks } from "@/lib/batch-api";
import { planPdfRanges } from "@/lib/jobs/chunking";
import { BATCH_DEFAULTS, BATCH_LIMITS, clampSetting } from "@/lib/jobs/limits";
import { useLibrary } from "@/lib/library/store";
import { fa, formatSize } from "@/lib/rtl";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";

export function BatchTab() {
  const { t } = useTranslation();
  const settings = useApp((s) => s.settings);
  const updateSettings = useApp((s) => s.updateSettings);
  const libraryItems = useLibrary((s) => s.items);

  const [storageBytes, setStorageBytes] = useState<number | null>(null);
  const [clearingPdf, setClearingPdf] = useState(false);

  const concurrency = clampSetting("concurrency", settings.batchConcurrency);
  const delaySec = clampSetting("delaySec", settings.batchDelaySec);
  const jitter = typeof settings.batchJitter === "boolean" ? settings.batchJitter : BATCH_DEFAULTS.jitter;
  const retries = clampSetting("retries", settings.batchRetries);
  const chunkWords = clampSetting("chunkWords", settings.translateChunkWords);
  const skipDone = typeof settings.batchSkipDone === "boolean" ? settings.batchSkipDone : BATCH_DEFAULTS.skipDone;

  const isAtDefaults =
    concurrency === BATCH_DEFAULTS.concurrency &&
    delaySec === BATCH_DEFAULTS.delaySec &&
    jitter === BATCH_DEFAULTS.jitter &&
    retries === BATCH_DEFAULTS.retries &&
    chunkWords === BATCH_DEFAULTS.chunkWords &&
    skipDone === BATCH_DEFAULTS.skipDone;

  const bookParts = useMemo(() => Math.max(1, planPdfRanges(500, 300, chunkWords).length), [chunkWords]);
  const totalWords = useMemo(() => libraryItems.reduce((acc, it) => acc + it.words, 0), [libraryItems]);

  useEffect(() => {
    let alive = true;
    void appdataSize("library")
      .then((size) => {
        if (alive) setStorageBytes(size);
      })
      .catch(() => {
        if (alive) setStorageBytes(0);
      });
    return () => {
      alive = false;
    };
  }, [libraryItems.length]);

  const handleResetDefaults = () => {
    updateSettings({
      batchConcurrency: BATCH_DEFAULTS.concurrency,
      batchDelaySec: BATCH_DEFAULTS.delaySec,
      batchJitter: BATCH_DEFAULTS.jitter,
      batchRetries: BATCH_DEFAULTS.retries,
      translateChunkWords: BATCH_DEFAULTS.chunkWords,
      batchSkipDone: BATCH_DEFAULTS.skipDone,
    });
    toast.success(t("settings.batch.resetToast"));
  };

  const handleOpenLibraryFolder = async () => {
    if (!inTauri) {
      toast.info(t("batch.library.footer.openFolderDesktopOnly"));
      return;
    }
    try {
      const root = await appdataRoot();
      const libDir = await join(root, "library");
      await openPath(libDir);
    } catch (err) {
      toast.error(t("batch.library.footer.openFolderFailed"), { description: String(err) });
    }
  };

  const handleClearPdfChunks = async () => {
    if (clearingPdf) return;
    setClearingPdf(true);
    try {
      const freed = await clearPdfChunks();
      if (typeof freed === "number" && freed > 0) {
        toast.success(t("settings.batch.library.clearedPdfWithSize", { size: formatSize(freed) }));
      } else if (freed === 0) {
        toast.info(t("settings.batch.library.clearedPdfEmpty"));
      } else {
        toast.success(t("settings.batch.library.clearedPdfSuccess"));
      }
    } catch (err) {
      toast.error(t("settings.batch.library.clearedPdfFailed"), { description: String(err) });
    } finally {
      setClearingPdf(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader title={t("settings.batch.title")} hint={t("settings.batch.hint")} />
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={isAtDefaults}
          onClick={handleResetDefaults}
          className="rounded-lg"
        >
          <RotateCcw data-icon="inline-start" />
          {t("settings.batch.resetDefaults")}
        </Button>
      </div>

      {/* Pace & safety card */}
      <div className="settings-card px-4 pt-3.5 pb-1">
        <div className="flex items-start gap-2.5 pb-3">
          <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-success/12 text-success">
            <ShieldCheck className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-foreground">{t("settings.batch.pace.title")}</div>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
              {t("settings.batch.pace.description")}
            </p>
          </div>
        </div>

        <div className="divide-y divide-border/70 border-t border-border/70">
          {/* Concurrency 1–3 */}
          <Row
            label={t("batch.wizard.settings.concurrencyLabel")}
            hint={t("batch.wizard.settings.concurrencyHint")}
          >
            <div
              className="inline-flex items-center gap-1 rounded-xl border border-border bg-background p-1"
              role="radiogroup"
              aria-label={t("batch.wizard.settings.concurrencyLabel")}
            >
              {[1, 2, 3].map((n) => {
                const active = concurrency === n;
                return (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => updateSettings({ batchConcurrency: clampSetting("concurrency", n) })}
                    className={cn(
                      "min-w-9 rounded-lg px-2.5 py-1 text-xs font-semibold tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                      active
                        ? "bg-primary-solid text-primary-foreground shadow-xs"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {fa(n)}
                  </button>
                );
              })}
            </div>
          </Row>

          {/* Rest seconds 3–120 */}
          <div className="flex flex-col gap-2 py-3.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="settings-batch-delay" className="text-sm">
                {t("batch.wizard.settings.delayLabel")}
              </Label>
              <span className="rounded-full border border-border/75 bg-background px-2.5 py-0.5 text-xs font-semibold text-foreground tabular-nums">
                {t("batch.wizard.settings.delayValue", { n: fa(delaySec) })}
              </span>
            </div>
            <input
              id="settings-batch-delay"
              type="range"
              min={BATCH_LIMITS.delaySec[0]}
              max={BATCH_LIMITS.delaySec[1]}
              step={1}
              value={delaySec}
              onChange={(e) =>
                updateSettings({ batchDelaySec: clampSetting("delaySec", Number(e.target.value)) })
              }
              className="h-2 w-full cursor-pointer accent-primary"
            />
            <div className="flex justify-between text-[0.6875rem] text-muted-foreground tabular-nums">
              <span>{t("batch.wizard.settings.delayValue", { n: fa(BATCH_LIMITS.delaySec[0]) })}</span>
              <span>{t("batch.wizard.settings.delayValue", { n: fa(BATCH_LIMITS.delaySec[1]) })}</span>
            </div>
          </div>

          {/* Random rhythm switch */}
          <Row
            label={t("batch.wizard.settings.jitterLabel")}
            htmlFor="settings-batch-jitter"
            hint={t("batch.wizard.settings.jitterHint")}
          >
            <Switch
              id="settings-batch-jitter"
              checked={jitter}
              onCheckedChange={(v) => updateSettings({ batchJitter: v })}
            />
          </Row>

          {/* Retries 0–3 */}
          <Row label={t("batch.wizard.settings.retriesLabel")}>
            <div
              className="inline-flex items-center gap-1 rounded-xl border border-border bg-background p-1"
              role="radiogroup"
              aria-label={t("batch.wizard.settings.retriesLabel")}
            >
              {[0, 1, 2, 3].map((n) => {
                const active = retries === n;
                return (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => updateSettings({ batchRetries: clampSetting("retries", n) })}
                    className={cn(
                      "rounded-lg px-2.5 py-1 text-xs font-semibold tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                      active
                        ? "bg-primary-solid text-primary-foreground shadow-xs"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {n === 0
                      ? t("batch.wizard.settings.retriesNone")
                      : t("batch.wizard.settings.retriesValue", { n: fa(n) })}
                  </button>
                );
              })}
            </div>
          </Row>
        </div>
      </div>

      {/* Long documents card */}
      <div className="settings-card px-4 pt-3.5 pb-4">
        <div className="flex items-start gap-2.5 pb-3">
          <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary">
            <BookOpenText className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-foreground">{t("settings.batch.documents.title")}</div>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
              {t("settings.batch.documents.hint")}
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 border-t border-border/70 pt-3.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="settings-batch-chunk-words" className="text-sm">
              {t("batch.wizard.settings.chunkWordsLabel")}
            </Label>
            <span className="rounded-full border border-border/75 bg-background px-2.5 py-0.5 text-xs font-semibold text-foreground tabular-nums">
              {t("batch.wizard.settings.chunkWordsValue", { n: formatCount(chunkWords) })}
            </span>
          </div>
          <input
            id="settings-batch-chunk-words"
            type="range"
            min={BATCH_LIMITS.chunkWords[0]}
            max={BATCH_LIMITS.chunkWords[1]}
            step={500}
            value={chunkWords}
            onChange={(e) =>
              updateSettings({ translateChunkWords: clampSetting("chunkWords", Number(e.target.value)) })
            }
            className="h-2 w-full cursor-pointer accent-primary"
          />
          <div className="flex justify-between text-[0.6875rem] text-muted-foreground tabular-nums">
            <span>{t("batch.wizard.settings.chunkWordsValue", { n: formatCount(BATCH_LIMITS.chunkWords[0]) })}</span>
            <span>{t("batch.wizard.settings.chunkWordsValue", { n: formatCount(BATCH_LIMITS.chunkWords[1]) })}</span>
          </div>
          <p className="text-xs font-medium text-foreground/85 tabular-nums">
            {t("settings.batch.documents.bookPartsHint", { parts: formatCount(bookParts) })}
          </p>
          <div className="mt-1 flex items-start gap-2 rounded-xl border border-border/85 bg-background px-3 py-2.5 text-xs leading-5 text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0 text-primary" />
            <span>{t("settings.batch.documents.pdfDirectNote")}</span>
          </div>
        </div>
      </div>

      {/* Library card */}
      <div className="settings-card px-4 pt-3.5 pb-1">
        <div className="flex items-start gap-2.5 pb-3">
          <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary">
            <HardDrive className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-foreground">{t("settings.batch.library.title")}</div>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
              {t("settings.batch.library.hint")}
            </p>
          </div>
        </div>

        <div className="divide-y divide-border/70 border-t border-border/70">
          <Row
            label={t("settings.batch.library.skipDoneLabel")}
            htmlFor="settings-batch-skip-done"
            hint={t("settings.batch.library.skipDoneHint")}
          >
            <Switch
              id="settings-batch-skip-done"
              checked={skipDone}
              onCheckedChange={(v) => updateSettings({ batchSkipDone: v })}
            />
          </Row>

          <Row
            label={t("settings.batch.library.storageLabel")}
            hint={t("settings.batch.library.storageHint", {
              items: formatCount(libraryItems.length),
              words: formatCount(totalWords),
            })}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-border/75 bg-background px-2.5 py-1 text-xs font-semibold text-foreground tabular-nums">
                {storageBytes === null ? "—" : formatSize(storageBytes)}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleOpenLibraryFolder()}
                className="rounded-xl"
              >
                <FolderOpen className="size-3.5" data-icon="inline-start" />
                {t("batch.library.footer.openFolder")}
              </Button>
            </div>
          </Row>

          <Row
            label={t("settings.batch.library.clearPdfLabel")}
            hint={t("settings.batch.library.clearPdfHint")}
          >
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={clearingPdf}
              onClick={() => void handleClearPdfChunks()}
              className="rounded-xl"
            >
              {clearingPdf ? (
                <Loader2 className="size-3.5 animate-spin" data-icon="inline-start" />
              ) : (
                <Trash2 className="size-3.5" data-icon="inline-start" />
              )}
              {clearingPdf
                ? t("settings.batch.library.clearingPdf")
                : t("settings.batch.library.clearPdfButton")}
            </Button>
          </Row>
        </div>
      </div>
    </div>
  );
}
