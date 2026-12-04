import {
  Check,
  ChevronDown,
  Clock,
  FileAudio2,
  FileText,
  Folder,
  HardDrive,
  Info,
  Layers,
  ScanSearch,
  Send,
  TriangleAlert,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { ScannedFile, ScanResult } from "@/lib/batch-api";
import { estimateFileChunks, estimateJobRequests } from "@/lib/jobs/planner";
import type { JobKind } from "@/lib/jobs/types";
import { fa, formatSize } from "@/lib/rtl";
import { cn } from "@/lib/utils";
import { AnimatedNumber } from "./AnimatedNumber";
import {
  estimateBatchDurationRange,
  formatCount,
  formatDurationClock,
  formatDurationLong,
  formatTimeRange,
  isLatinName,
} from "./batch-format";

const INITIAL_FILE_ROWS = 300;
const FILE_ROWS_STEP = 300;

interface StatTileProps {
  icon: typeof Layers;
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
}

function StatTile({ icon: Icon, label, value, sub }: StatTileProps) {
  return (
    <div className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-3.5 shadow-xs">
      <div className="flex items-center gap-1.5 text-[0.6875rem] font-medium text-muted-foreground">
        <Icon className="size-3.5 text-primary/80" />
        <span className="truncate">{label}</span>
      </div>
      <div className="text-base font-bold text-foreground tabular-nums">{value}</div>
      {sub && <div className="truncate text-[0.6875rem] text-muted-foreground">{sub}</div>}
    </div>
  );
}

export function WizardStepReview({
  kind,
  scan,
  selectedPaths,
  duplicatePaths,
  chunkWords,
  concurrency,
  delaySec,
  autoCorrect,
  onTogglePath,
  onSelectAll,
  onSelectNone,
  onSelectOnlyNew,
  onChangeSource,
}: {
  kind: JobKind;
  scan: ScanResult;
  selectedPaths: ReadonlySet<string>;
  duplicatePaths: ReadonlySet<string>;
  chunkWords: number;
  concurrency: number;
  delaySec: number;
  autoCorrect: boolean;
  onTogglePath: (path: string) => void;
  onSelectAll: () => void;
  onSelectNone: () => void;
  onSelectOnlyNew: () => void;
  onChangeSource: () => void;
}) {
  const { t } = useTranslation();
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_FILE_ROWS);
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [skippedOpen, setSkippedOpen] = useState(false);
  const isAudio = kind === "transcribe";

  const selectedFiles = useMemo(
    () => scan.files.filter((f) => selectedPaths.has(f.path)),
    [scan.files, selectedPaths],
  );

  const totals = useMemo(() => {
    let size = 0;
    let durationSecs = 0;
    let pages = 0;
    let words = 0;
    for (const f of selectedFiles) {
      size += f.size;
      durationSecs += f.durationSecs ?? 0;
      pages += f.pages ?? 0;
      words += f.words ?? 0;
    }
    const requests = estimateJobRequests(selectedFiles, kind, { chunkWords, autoCorrect });
    const [minSecs, maxSecs] = estimateBatchDurationRange(selectedFiles, kind, {
      concurrency,
      delaySec,
      chunkWords,
      autoCorrect,
    });
    return { size, durationSecs, pages, words, requests, minSecs, maxSecs };
  }, [selectedFiles, kind, chunkWords, autoCorrect, concurrency, delaySec]);

  const formatCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const f of scan.files) {
      const ext = (f.ext || "?").toLowerCase();
      map.set(ext, (map.get(ext) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [scan.files]);

  const folderGroups = useMemo(() => {
    const map = new Map<string, { relDir: string; count: number; durationSecs: number; pages: number; words: number }>();
    for (const f of scan.files) {
      const key = f.relDir || "";
      const cur = map.get(key) ?? { relDir: key, count: 0, durationSecs: 0, pages: 0, words: 0 };
      cur.count++;
      cur.durationSecs += f.durationSecs ?? 0;
      cur.pages += f.pages ?? 0;
      cur.words += f.words ?? 0;
      map.set(key, cur);
    }
    return Array.from(map.values());
  }, [scan.files]);

  const visibleFiles = useMemo(
    () => (scan.files.length > visibleLimit ? scan.files.slice(0, visibleLimit) : scan.files),
    [scan.files, visibleLimit],
  );
  const remainingFiles = Math.max(0, scan.files.length - visibleFiles.length);

  const renderDocMeta = (f: ScannedFile) => {
    const parts: string[] = [];
    if (f.pages && f.pages > 0) {
      parts.push(t("batch.units.page", { n: formatCount(f.pages) }));
    }
    if (f.words && f.words > 0) {
      parts.push(t("batch.wizard.review.stats.wordsApprox", { words: formatCount(f.words) }));
    }
    const chunks = estimateFileChunks(f, chunkWords);
    if (chunks > 1) {
      parts.push(t("batch.units.part", { n: fa(chunks) }));
    }
    return parts.join(" • ") || "—";
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-foreground">{t("batch.wizard.review.heading")}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{t("batch.wizard.review.hint")}</p>
        </div>
        <Button variant="outline" size="sm" className="rounded-xl" onClick={onChangeSource}>
          {t("batch.wizard.source.changeSource")}
        </Button>
      </div>

      {scan.truncated && (
        <div className="flex items-start gap-2.5 rounded-xl border border-warning/35 bg-warning/10 px-4 py-3 text-xs text-warning">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <span>{t("batch.wizard.review.truncatedWarning", { max: formatCount(2000) })}</span>
        </div>
      )}

      {/* Animated Stat Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile
          icon={isAudio ? FileAudio2 : FileText}
          label={t("batch.wizard.review.stats.files")}
          value={<AnimatedNumber value={selectedFiles.length} />}
          sub={t("batch.wizard.review.stats.selectedOfTotal", {
            selected: formatCount(selectedFiles.length),
            total: formatCount(scan.files.length),
          })}
        />

        {isAudio ? (
          <StatTile
            icon={Clock}
            label={t("batch.wizard.review.stats.duration")}
            value={<AnimatedNumber value={totals.durationSecs} format={(n) => formatDurationLong(n)} />}
          />
        ) : (
          <StatTile
            icon={Layers}
            label={t("batch.wizard.review.stats.pagesAndWords")}
            value={
              totals.pages > 0 ? (
                <AnimatedNumber
                  value={totals.pages}
                  format={(n) => t("batch.wizard.review.stats.pagesOnly", { pages: formatCount(n) })}
                />
              ) : (
                <AnimatedNumber
                  value={totals.words}
                  format={(n) => t("batch.wizard.review.stats.wordsApprox", { words: formatCount(n) })}
                />
              )
            }
            sub={
              totals.pages > 0 && totals.words > 0
                ? t("batch.wizard.review.stats.wordsApprox", { words: formatCount(totals.words) })
                : undefined
            }
          />
        )}

        <StatTile
          icon={HardDrive}
          label={t("batch.wizard.review.stats.size")}
          value={<AnimatedNumber value={totals.size} format={(n) => formatSize(Math.max(0, n))} />}
        />

        <StatTile
          icon={Send}
          label={t("batch.wizard.review.stats.requests")}
          value={<AnimatedNumber value={totals.requests} />}
          sub={
            isAudio
              ? autoCorrect
                ? t("batch.wizard.review.stats.requestsAutoCorrectHint")
                : undefined
              : t("batch.wizard.review.stats.requestsChunksHint", { n: formatCount(chunkWords) })
          }
        />

        <StatTile
          icon={Clock}
          label={t("batch.wizard.review.stats.estimate")}
          value={formatTimeRange(totals.minSecs, totals.maxSecs)}
          sub={t("batch.wizard.review.stats.estimateLabel")}
        />
      </div>

      {/* Format breakdown chips + collapsible sub-folder breakdown */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-muted-foreground">
            {t("batch.wizard.review.formatsHeading")}:
          </span>
          {formatCounts.map(([ext, count]) => (
            <Badge key={ext} variant="secondary" className="gap-1 rounded-full px-2.5 py-0.5 text-xs">
              <bdi dir="ltr" className="font-mono uppercase">
                {ext}
              </bdi>
              <span className="text-muted-foreground tabular-nums">×{fa(count)}</span>
            </Badge>
          ))}
        </div>

        {folderGroups.length > 1 && (
          <Collapsible open={foldersOpen} onOpenChange={setFoldersOpen} className="border-t border-border/60 pt-2.5">
            <CollapsibleTrigger className="flex items-center gap-1.5 rounded-lg text-xs font-semibold text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50">
              <ChevronDown className={cn("size-3.5 transition-transform", foldersOpen && "rotate-180")} />
              <Folder className="size-3.5 text-primary/80" />
              <span>{t("batch.wizard.review.foldersHeading", { n: fa(folderGroups.length) })}</span>
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2.5 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {folderGroups.map((g) => (
                <div
                  key={g.relDir || "__root"}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-background/70 px-3 py-2 text-xs"
                >
                  <span className="min-w-0 truncate font-medium text-foreground" title={g.relDir || t("batch.units.rootFolder")}>
                    {g.relDir ? (
                      <bdi dir={isLatinName(g.relDir) ? "ltr" : "auto"}>{g.relDir}</bdi>
                    ) : (
                      t("batch.units.rootFolder")
                    )}
                  </span>
                  <span className="shrink-0 text-[0.6875rem] text-muted-foreground tabular-nums">
                    {t("batch.units.file", { n: fa(g.count) })}
                    {isAudio && g.durationSecs > 0
                      ? ` • ${formatDurationLong(g.durationSecs)}`
                      : !isAudio && g.pages > 0
                        ? ` • ${t("batch.units.page", { n: formatCount(g.pages) })}`
                        : ""}
                  </span>
                </div>
              ))}
            </CollapsibleContent>
          </Collapsible>
        )}
      </div>

      {/* File list with checkboxes */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-3">
          <div className="text-xs font-bold text-foreground">
            {t("batch.wizard.review.filesHeading")} ({formatCount(selectedFiles.length)} / {formatCount(scan.files.length)})
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button variant="ghost" size="xs" onClick={onSelectAll}>
              {t("batch.wizard.review.selectAll")}
            </Button>
            <Button variant="ghost" size="xs" onClick={onSelectNone}>
              {t("batch.wizard.review.selectNone")}
            </Button>
            {duplicatePaths.size > 0 && (
              <Button variant="ghost" size="xs" onClick={onSelectOnlyNew}>
                {t("batch.wizard.review.selectOnlyNew")}
              </Button>
            )}
          </div>
        </div>

        <div className="max-h-96 overflow-y-auto">
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0 z-10 border-b border-border/70 bg-muted/80 backdrop-blur-xs">
              <tr className="text-start text-[0.6875rem] font-semibold text-muted-foreground">
                <th className="w-10 px-3 py-2 text-center" aria-label={t("batch.wizard.review.selectAll")} />
                <th className="px-2 py-2 text-start">{t("batch.wizard.review.cols.name")}</th>
                <th className="hidden px-2 py-2 text-start sm:table-cell">{t("batch.wizard.review.cols.folder")}</th>
                <th className="px-2 py-2 text-start">
                  {isAudio ? t("batch.wizard.review.cols.metaAudio") : t("batch.wizard.review.cols.metaDoc")}
                </th>
                <th className="px-3 py-2 text-end">{t("batch.wizard.review.cols.size")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/50">
              {visibleFiles.map((file) => {
                const checked = selectedPaths.has(file.path);
                const isDup = duplicatePaths.has(file.path);
                const isScannedPdf = file.kind === "pdf" && (!file.words || file.words === 0);

                return (
                  <tr
                    key={file.path}
                    onClick={() => onTogglePath(file.path)}
                    className={cn(
                      "cursor-pointer transition-colors hover:bg-muted/45",
                      !checked && "opacity-60",
                    )}
                  >
                    <td className="px-3 py-2.5 text-center">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        onClick={(e) => {
                          e.stopPropagation();
                          onTogglePath(file.path);
                        }}
                        className={cn(
                          "inline-grid size-4.5 place-items-center rounded-md border transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                          checked
                            ? "border-primary-solid bg-primary-solid text-primary-foreground"
                            : "border-input bg-background",
                        )}
                      >
                        {checked && <Check className="size-3" strokeWidth={2.7} />}
                      </button>
                    </td>
                    <td className="max-w-xs px-2 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="max-w-full truncate font-medium text-foreground" title={file.name}>
                          <bdi dir={isLatinName(file.name) ? "ltr" : "auto"}>{file.name}</bdi>
                        </span>
                        {isDup && (
                          <Badge variant="secondary" className="h-4.5 rounded-full px-2 text-[0.625rem]">
                            {t("batch.wizard.review.alreadyDoneBadge")}
                          </Badge>
                        )}
                        {isScannedPdf && (
                          <Badge
                            variant="outline"
                            className="h-4.5 gap-1 rounded-full border-primary/35 bg-primary/6 px-2 text-[0.625rem] text-primary"
                          >
                            <ScanSearch className="size-2.5" />
                            {t("batch.wizard.review.scannedPdfBadge")}
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td
                      className="hidden max-w-40 truncate px-2 py-2.5 text-muted-foreground sm:table-cell"
                      title={file.relDir || t("batch.units.rootFolder")}
                    >
                      {file.relDir ? (
                        <bdi dir={isLatinName(file.relDir) ? "ltr" : "auto"}>{file.relDir}</bdi>
                      ) : (
                        <span className="opacity-60">{t("batch.units.rootFolder")}</span>
                      )}
                    </td>
                    <td className="px-2 py-2.5 whitespace-nowrap text-muted-foreground tabular-nums">
                      {isAudio
                        ? file.durationSecs != null
                          ? formatDurationClock(file.durationSecs)
                          : "—"
                        : renderDocMeta(file)}
                    </td>
                    <td className="px-3 py-2.5 text-end whitespace-nowrap text-muted-foreground tabular-nums">
                      {formatSize(file.size)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {remainingFiles > 0 && (
          <div className="border-t border-border/60 p-2.5 text-center">
            <Button
              variant="ghost"
              size="sm"
              className="rounded-xl text-xs"
              onClick={() => setVisibleLimit((cur) => cur + FILE_ROWS_STEP)}
            >
              {t("batch.wizard.review.showMoreFiles", {
                n: formatCount(Math.min(FILE_ROWS_STEP, remainingFiles)),
                remaining: formatCount(remainingFiles),
              })}
            </Button>
          </div>
        )}
      </div>

      {/* Collapsible skipped files */}
      {scan.skipped.length > 0 && (
        <Collapsible
          open={skippedOpen}
          onOpenChange={setSkippedOpen}
          className="rounded-2xl border border-border/70 bg-card/60 px-4 py-3"
        >
          <CollapsibleTrigger className="flex w-full items-center gap-2 rounded-lg text-start text-xs font-semibold text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50">
            <ChevronDown className={cn("size-3.5 transition-transform", skippedOpen && "rotate-180")} />
            <Info className="size-3.5 text-warning" />
            <span>{t("batch.wizard.review.skippedHeading", { n: fa(scan.skipped.length) })}</span>
          </CollapsibleTrigger>
          <CollapsibleContent className="mt-2.5 space-y-1.5 border-t border-border/50 pt-2.5">
            {scan.skipped.slice(0, 100).map((sk) => (
              <div key={sk.path} className="flex items-center justify-between gap-3 text-xs">
                <span className="min-w-0 truncate text-foreground/80" title={sk.name}>
                  <bdi dir={isLatinName(sk.name) ? "ltr" : "auto"}>{sk.name}</bdi>
                </span>
                <span className="shrink-0 text-[0.6875rem] text-muted-foreground">
                  {t(`batch.wizard.review.skipReasons.${sk.reason}`)}
                </span>
              </div>
            ))}
          </CollapsibleContent>
        </Collapsible>
      )}

      {selectedFiles.length === 0 && (
        <p className="text-center text-xs font-medium text-destructive">
          {t("batch.wizard.review.noSelectionHint")}
        </p>
      )}
    </div>
  );
}
