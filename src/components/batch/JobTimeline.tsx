import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  Circle,
  Folder,
  MinusCircle,
  RotateCcw,
  SkipForward,
  Slash,
  TriangleAlert,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Job, JobFile, JobItem } from "@/lib/jobs/types";
import { fa } from "@/lib/rtl";
import { cn } from "@/lib/utils";
import { formatCount, formatDurationClock, isLatinName } from "./batch-format";

const GROUP_PAGE_SIZE = 80;

function FileStatusIcon({ status }: { status: JobFile["status"] }) {
  switch (status) {
    case "done":
      return <CheckCircle2 className="size-4 shrink-0 text-success" />;
    case "running":
    case "preparing":
      return (
        <span
          className="size-4 shrink-0 animate-spin rounded-full border-2 border-primary/25 border-t-primary"
          aria-hidden
        />
      );
    case "error":
      return <TriangleAlert className="size-4 shrink-0 text-destructive" />;
    case "skipped":
      return <MinusCircle className="size-4 shrink-0 text-muted-foreground/70" />;
    case "canceled":
      return <Slash className="size-4 shrink-0 text-muted-foreground/70" />;
    default:
      return <Circle className="size-3.5 shrink-0 text-muted-foreground/45" />;
  }
}

function ChunkPills({ file, items }: { file: JobFile; items: JobItem[] }) {
  const { t } = useTranslation();
  const total = file.chunkCount || items.length;
  if (total <= 1) return null;

  const done = items.length > 0 ? items.filter((it) => it.status === "done").length : file.chunksDone;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge variant="secondary" className="h-5 rounded-full px-2 text-[0.625rem] tabular-nums">
        {t("batch.job.timeline.partBadge", { done: fa(done), total: fa(total) })}
      </Badge>
      {items.length > 0 && items.length <= 16 ? (
        <span className="inline-flex items-center gap-1" aria-hidden>
          {items.map((it) => (
            <span
              key={it.id}
              className={cn(
                "size-2 rounded-full transition-colors",
                it.status === "done"
                  ? "bg-success"
                  : it.status === "running"
                    ? "animate-pulse bg-primary"
                    : it.status === "error"
                      ? "bg-destructive"
                      : it.status === "skipped"
                        ? "bg-muted-foreground/30"
                        : "bg-muted-foreground/20",
              )}
            />
          ))}
        </span>
      ) : (
        <span className="h-1.5 w-16 overflow-hidden rounded-full bg-muted" aria-hidden>
          <span
            className="block h-full rounded-full bg-primary transition-[width] duration-300"
            style={{ width: `${Math.min(100, Math.round((done / total) * 100))}%` }}
          />
        </span>
      )}
    </div>
  );
}

export function JobTimeline({
  job,
  scrollContainerRef,
  onMoveFile,
  onSkipFile,
  onRetryFile,
}: {
  job: Job;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  onMoveFile: (fromIndex: number, toIndex: number) => void;
  onSkipFile: (fileId: string) => void;
  onRetryFile: (fileId: string) => void;
}) {
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();

  const [collapsedDirs, setCollapsedDirs] = useState<Record<string, boolean>>({});
  const [groupLimits, setGroupLimits] = useState<Record<string, number>>({});
  const userScrolledAwayRef = useRef(false);
  const lastScrolledRunningIdRef = useRef<string | null>(null);

  // Track whether the user manually scrolled the job view away from auto-follow.
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    let lastAutoScrollAt = 0;
    const onScroll = () => {
      if (Date.now() - lastAutoScrollAt < 250) return;
      userScrolledAwayRef.current = true;
    };
    const onAuto = () => {
      lastAutoScrollAt = Date.now();
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("agyshell:autoscroll", onAuto);
    return () => {
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("agyshell:autoscroll", onAuto);
    };
  }, [scrollContainerRef]);

  const itemsByFile = useMemo(() => {
    const map = new Map<string, JobItem[]>();
    for (const it of job.items) {
      const arr = map.get(it.fileId);
      if (arr) arr.push(it);
      else map.set(it.fileId, [it]);
    }
    return map;
  }, [job.items]);

  // Group files by relDir while preserving each file's global index in `job.files`.
  const groups = useMemo(() => {
    const map = new Map<string, { relDir: string; entries: { file: JobFile; globalIndex: number }[] }>();
    job.files.forEach((file, globalIndex) => {
      const key = file.relDir || "";
      let group = map.get(key);
      if (!group) {
        group = { relDir: key, entries: [] };
        map.set(key, group);
      }
      group.entries.push({ file, globalIndex });
    });
    return Array.from(map.values());
  }, [job.files]);

  const runningFile = useMemo(
    () => job.files.find((f) => f.status === "running" || f.status === "preparing"),
    [job.files],
  );

  // Auto-scroll the running row into view ONLY if the user hasn't scrolled away.
  useEffect(() => {
    if (!runningFile) {
      lastScrolledRunningIdRef.current = null;
      return;
    }
    if (lastScrolledRunningIdRef.current === runningFile.id) return;
    lastScrolledRunningIdRef.current = runningFile.id;
    if (userScrolledAwayRef.current) return;

    const container = scrollContainerRef.current;
    if (!container) return;
    const row = container.querySelector<HTMLElement>(`[data-job-file-id="${CSS.escape(runningFile.id)}"]`);
    if (!row) return;
    container.dispatchEvent(new CustomEvent("agyshell:autoscroll"));
    row.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "nearest" });
  }, [runningFile, scrollContainerRef, reducedMotion]);

  // Precompute previous/next pending index for quick move up/down buttons.
  const pendingIndices = useMemo(() => {
    const arr: number[] = [];
    job.files.forEach((f, idx) => {
      if (f.status === "pending") arr.push(idx);
    });
    return arr;
  }, [job.files]);

  const allowRowMotion = !reducedMotion && job.files.length <= 200;

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
      <div className="flex items-center justify-between border-b border-border/70 px-5 py-3.5">
        <h3 className="text-sm font-bold text-foreground">
          {t("batch.job.timeline.heading", { n: formatCount(job.files.length) })}
        </h3>
      </div>

      <div className="divide-y divide-border/60">
        {groups.map((group) => {
          const key = group.relDir || "__root";
          const isCollapsed = !!collapsedDirs[key];
          const doneCount = group.entries.filter((e) => e.file.status === "done").length;
          const limit = groupLimits[key] ?? GROUP_PAGE_SIZE;
          const runningPos = group.entries.findIndex(
            (e) => e.file.status === "running" || e.file.status === "preparing",
          );
          const effectiveLimit = runningPos >= limit ? runningPos + 15 : limit;
          const shown =
            group.entries.length > effectiveLimit ? group.entries.slice(0, effectiveLimit) : group.entries;
          const remaining = Math.max(0, group.entries.length - shown.length);

          return (
            <div key={key}>
              {groups.length > 1 && (
                <button
                  type="button"
                  onClick={() => setCollapsedDirs((c) => ({ ...c, [key]: !c[key] }))}
                  className="flex w-full items-center gap-2 bg-muted/35 px-5 py-2 text-start text-xs font-semibold text-muted-foreground transition-colors outline-none hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
                >
                  <ChevronDown className={cn("size-3.5 transition-transform", isCollapsed && "-rotate-90")} />
                  <Folder className="size-3.5 text-primary/80" />
                  <span className="min-w-0 flex-1 truncate" title={group.relDir || t("batch.units.rootFolder")}>
                    {group.relDir ? (
                      <bdi dir={isLatinName(group.relDir) ? "ltr" : "auto"}>{group.relDir}</bdi>
                    ) : (
                      t("batch.units.rootFolder")
                    )}
                  </span>
                  <span className="shrink-0 text-[0.6875rem] tabular-nums">
                    {fa(doneCount)} / {fa(group.entries.length)}
                  </span>
                </button>
              )}

              {!isCollapsed && (
                <div className="divide-y divide-border/45">
                  {shown.map(({ file, globalIndex }) => {
                    const fItems = itemsByFile.get(file.id) ?? [];
                    const isRunning = file.status === "running" || file.status === "preparing";
                    const isPending = file.status === "pending";
                    const isError = file.status === "error";
                    const pendingPos = isPending ? pendingIndices.indexOf(globalIndex) : -1;
                    const prevPendingIdx = pendingPos > 0 ? pendingIndices[pendingPos - 1] : null;
                    const nextPendingIdx =
                      pendingPos >= 0 && pendingPos < pendingIndices.length - 1
                        ? pendingIndices[pendingPos + 1]
                        : null;

                    const RowWrapper = allowRowMotion ? motion.div : "div";
                    const rowMotionProps = allowRowMotion
                      ? { layout: "position" as const, transition: { duration: 0.2 } }
                      : {};

                    return (
                      <RowWrapper
                        key={file.id}
                        data-job-file-id={file.id}
                        {...rowMotionProps}
                        className={cn(
                          "group/row flex flex-col gap-1.5 px-5 py-3 transition-colors",
                          isRunning
                            ? "bg-primary/6"
                            : file.status === "skipped" || file.status === "canceled"
                              ? "opacity-60"
                              : "hover:bg-muted/35",
                        )}
                      >
                        <div className="flex items-center gap-3">
                          <FileStatusIcon status={file.status} />

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={cn("max-w-full truncate text-xs font-semibold", isRunning && "text-primary")}
                                title={file.name}
                              >
                                <bdi dir={isLatinName(file.name) ? "ltr" : "auto"}>{file.name}</bdi>
                              </span>
                              <ChunkPills file={file} items={fItems} />
                            </div>

                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[0.6875rem] text-muted-foreground tabular-nums">
                              {file.durationSecs != null && <span>{formatDurationClock(file.durationSecs)}</span>}
                              {file.pages != null && (
                                <span>{t("batch.units.page", { n: formatCount(file.pages) })}</span>
                              )}
                              {file.status === "skipped" && file.skippedReason && (
                                <span>{t(`batch.job.timeline.skippedReasons.${file.skippedReason}`)}</span>
                              )}
                            </div>
                          </div>

                          {/* Row actions */}
                          <div className="flex shrink-0 items-center gap-1">
                            {isError && (
                              <Button
                                variant="outline"
                                size="xs"
                                className="h-7 rounded-lg text-xs"
                                onClick={() => onRetryFile(file.id)}
                              >
                                <RotateCcw className="size-3" />
                                {t("batch.job.timeline.retry")}
                              </Button>
                            )}

                            {isPending && (
                              <div className="flex items-center gap-0.5 opacity-80 transition-opacity group-hover/row:opacity-100">
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      variant="ghost"
                                      size="icon-sm"
                                      disabled={prevPendingIdx === null}
                                      aria-label={t("batch.job.timeline.moveUp")}
                                      className="size-7 rounded-lg"
                                      onClick={() => prevPendingIdx !== null && onMoveFile(globalIndex, prevPendingIdx)}
                                    >
                                      <ArrowUp className="size-3.5" />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent>{t("batch.job.timeline.moveUp")}</TooltipContent>
                                </Tooltip>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      variant="ghost"
                                      size="icon-sm"
                                      disabled={nextPendingIdx === null}
                                      aria-label={t("batch.job.timeline.moveDown")}
                                      className="size-7 rounded-lg"
                                      onClick={() => nextPendingIdx !== null && onMoveFile(globalIndex, nextPendingIdx)}
                                    >
                                      <ArrowDown className="size-3.5" />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent>{t("batch.job.timeline.moveDown")}</TooltipContent>
                                </Tooltip>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      variant="ghost"
                                      size="icon-sm"
                                      aria-label={t("batch.job.timeline.skip")}
                                      className="size-7 rounded-lg text-muted-foreground hover:text-foreground"
                                      onClick={() => onSkipFile(file.id)}
                                    >
                                      <SkipForward className="size-3.5" />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent>{t("batch.job.timeline.skip")}</TooltipContent>
                                </Tooltip>
                              </div>
                            )}
                          </div>
                        </div>

                        {isError && file.error && (
                          <p
                            dir="auto"
                            className="ms-7 rounded-lg border border-destructive/20 bg-destructive/6 px-2.5 py-1.5 text-[0.6875rem] leading-5 text-destructive select-text"
                          >
                            {file.error}
                          </p>
                        )}
                      </RowWrapper>
                    );
                  })}

                  {remaining > 0 && (
                    <div className="p-2.5 text-center">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="rounded-xl text-xs"
                        onClick={() =>
                          setGroupLimits((cur) => ({
                            ...cur,
                            [key]: (cur[key] ?? GROUP_PAGE_SIZE) + GROUP_PAGE_SIZE,
                          }))
                        }
                      >
                        {t("batch.job.timeline.showMore", {
                          n: formatCount(Math.min(GROUP_PAGE_SIZE, remaining)),
                        })}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
