import { join } from "@tauri-apps/api/path";
import {
  AudioLines,
  ClipboardPaste,
  CornerDownLeft,
  Eraser,
  FileText,
  FolderSync,
  Loader2,
  Plus,
  Square,
  X,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { AttachmentChip, DropOverlay } from "@/components/Attachments";
import { Chip } from "@/components/Chip";
import { LanguagePicker } from "@/components/LanguagePicker";
import { ModelPicker } from "@/components/ModelPicker";
import { QuotaRingButton } from "@/components/QuotaIndicator";
import { TaskPicker } from "@/components/TaskPicker";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { isRtlLang } from "@/i18n";
import { cancelActiveRun, inTauri, runFromComposer } from "@/lib/agy";
import { appdataRoot, appdataWrite, inspectFiles, type ScannedFile, type ScanResult } from "@/lib/batch-api";
import { pickAudioFile, pickTextFile, readClipboardText } from "@/lib/io";
import { countWords } from "@/lib/jobs/chunking";
import { clampSetting } from "@/lib/jobs/limits";
import { newSafeId } from "@/lib/library/types";
import { fa } from "@/lib/rtl";
import { focusInput, INPUT_ID, useActiveTask, useApp } from "@/lib/store";
import { FOLLOW_UP_TASK, taskText } from "@/lib/tasks";
import { cn } from "@/lib/utils";

function SendButton({ ready }: { ready: boolean }) {
  const { t, i18n } = useTranslation();
  const uiDir = isRtlLang(i18n.language) ? "rtl" : "ltr";
  const busy = useApp((s) => !!s.running);
  const here = useApp((s) => !!s.running && s.running.sessionId === s.activeSessionId);

  if (busy && !here) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={0}
            className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground outline-none"
          >
            <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" align="end" collisionPadding={8} dir={uiDir}>
          {t("composer.busyOtherChat")}
        </TooltipContent>
      </Tooltip>
    );
  }

  if (busy) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => void cancelActiveRun()}
            aria-label={t("composer.stop")}
            className="relative grid size-8 shrink-0 place-items-center rounded-full bg-foreground text-background transition-opacity outline-none hover:opacity-85 focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
          >
            <span className="absolute -inset-0.5 animate-spin rounded-full border-2 border-transparent border-t-primary" />
            <Square className="size-3 fill-current" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" align="end" collisionPadding={8} dir={uiDir}>
          {t("composer.stop")} <Kbd dir="ltr">Ctrl+Enter</Kbd>
        </TooltipContent>
      </Tooltip>
    );
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={() => void runFromComposer()}
          aria-label={t("composer.run")}
          className={cn(
            "grid size-8 shrink-0 place-items-center rounded-lg transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 active:scale-95",
            ready
              ? "bg-primary-solid text-primary-foreground hover:bg-primary-solid/90"
              : "bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          <CornerDownLeft className="size-4" strokeWidth={2.1} />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" align="end" collisionPadding={8} dir={uiDir}>
        {t("composer.run")} <Kbd dir="ltr">Ctrl+Enter</Kbd>
      </TooltipContent>
    </Tooltip>
  );
}

const LINE_PX = 24;
const VERTICAL_PAD_PX = 8;

function useAutoGrow(
  ref: React.RefObject<HTMLTextAreaElement | null>,
  value: string,
  min: number,
  max: number,
) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    const h = Math.min(
      Math.max(el.scrollHeight, min * LINE_PX + VERTICAL_PAD_PX),
      max * LINE_PX + VERTICAL_PAD_PX,
    );
    el.style.height = `${h}px`;
    el.style.overflowY = el.scrollHeight > h ? "auto" : "hidden";
  }, [ref, value, min, max]);
}

export function Composer({ large = false }: { large?: boolean }) {
  const { t, i18n } = useTranslation();
  const isRtl = isRtlLang(i18n.language);
  const task = useActiveTask();
  const text = useApp((s) => s.text);
  const file = useApp((s) => s.file);
  const pendingBatchDoc = useApp((s) => s.pendingBatchDoc);
  const translateChunkWords = useApp((s) => s.settings.translateChunkWords);
  const busy = useApp((s) => !!s.running);
  const dragging = useApp((s) => s.dragging);
  const inChat = useApp((s) => !!s.activeSessionId);
  const setText = useApp((s) => s.setText);
  const setFile = useApp((s) => s.setFile);
  const setPendingBatchDoc = useApp((s) => s.setPendingBatchDoc);
  const openBatchWizard = useApp((s) => s.openBatchWizard);
  const clearInput = useApp((s) => s.clearInput);

  const caret = useRef<[number, number] | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const [dismissedLongHint, setDismissedLongHint] = useState(false);
  const [preparingBatch, setPreparingBatch] = useState(false);

  useAutoGrow(box, text, large ? 3 : 1, large ? 9 : 8);

  const chunkLimit = clampSetting("chunkWords", translateChunkWords);
  const trimmed = text.trim();
  const words = countWords(trimmed);
  const isTranslateTask = task?.id === "translate";
  const isLongTranslateText = isTranslateTask && words > chunkLimit;
  const hasBatchDoc = isTranslateTask && !!pendingBatchDoc;

  useEffect(() => {
    if (!isLongTranslateText) {
      setDismissedLongHint(false);
    }
  }, [isLongTranslateText]);

  useEffect(() => {
    if (!isTranslateTask && pendingBatchDoc) {
      setPendingBatchDoc(null);
    }
  }, [isTranslateTask, pendingBatchDoc, setPendingBatchDoc]);

  if (!task) return null;

  const isAudio = task.input === "audio";
  const needFile = isAudio && !file;
  const ready = isAudio ? !!file : !!trimmed;
  const showBatchSuggestion = !busy && (hasBatchDoc || (isLongTranslateText && !dismissedLongHint));

  const placeholder = needFile
    ? t("composer.audioPlaceholder")
    : inChat && task.id === FOLLOW_UP_TASK
      ? t("composer.followUpPlaceholder")
      : taskText(task, "placeholder") || taskText(task, "description") || t("composer.defaultPlaceholder");

  const onComposerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape" || e.defaultPrevented || e.nativeEvent.isComposing) return;
    if (rootRef.current?.querySelector('[aria-expanded="true"]')) return;
    if (document.activeElement instanceof HTMLElement && rootRef.current?.contains(document.activeElement)) {
      e.preventDefault();
      document.activeElement.blur();
    }
  };

  const attachAudio = async () => {
    try {
      const picked = await pickAudioFile();
      if (picked) setFile(picked);
    } catch (e) {
      toast.error(t("composer.toasts.pickAudioFailed"), { description: String(e) });
    }
  };

  const loadTextFile = async () => {
    try {
      const res = await pickTextFile(isTranslateTask);
      if (!res) return;
      if (res.attachment) {
        setPendingBatchDoc(res.attachment);
        return;
      }
      if (res.text !== undefined) {
        setPendingBatchDoc(null);
        setText(res.text.trim());
        focusInput();
      }
    } catch (e) {
      toast.error(t("composer.toasts.readFileFailed"), { description: String(e) });
    }
  };

  const handleOpenBatchSuggestion = async () => {
    if (preparingBatch) return;
    setPreparingBatch(true);
    try {
      if (pendingBatchDoc) {
        const inspected = await inspectFiles([pendingBatchDoc.path]);
        const docs = inspected.filter((f) => f.kind !== "audio");
        if (docs.length === 0) {
          toast.error(t("batch.wizard.source.emptyError"));
          return;
        }
        const scan: ScanResult = {
          root: "",
          files: docs,
          skipped: [],
          totalSize: docs.reduce((acc, f) => acc + f.size, 0),
          totalDurationSecs: 0,
          totalPages: docs.reduce((acc, f) => acc + (f.pages ?? 0), 0),
          totalWords: docs.reduce((acc, f) => acc + (f.words ?? 0), 0),
          truncated: false,
        };
        const targetPath = pendingBatchDoc.path;
        setPendingBatchDoc(null);
        openBatchWizard("translate", {
          kind: "translate",
          source: { paths: [targetPath] },
          scan,
        });
        return;
      }

      if (!trimmed) return;
      const fileName = `composer-${newSafeId()}.txt`;
      const rel = `temp/${fileName}`;
      await appdataWrite(rel, trimmed);
      const root = await appdataRoot();
      const fullPath = inTauri ? await join(root, "temp", fileName) : `${root}/${rel}`;
      const size = new TextEncoder().encode(trimmed).length;
      const scannedFile: ScannedFile = {
        path: fullPath,
        name: fileName,
        relDir: "",
        ext: "txt",
        kind: "text",
        size,
        modified: Date.now(),
        durationSecs: null,
        pages: null,
        words,
      };
      const scan: ScanResult = {
        root: "",
        files: [scannedFile],
        skipped: [],
        totalSize: size,
        totalDurationSecs: 0,
        totalPages: 0,
        totalWords: words,
        truncated: false,
      };
      openBatchWizard("translate", {
        kind: "translate",
        source: { paths: [fullPath] },
        scan,
      });
    } catch (err) {
      toast.error(t("composer.longTextSuggestion.prepareFailed"), { description: String(err) });
    } finally {
      setPreparingBatch(false);
    }
  };

  const paste = async () => {
    try {
      const clip = await readClipboardText();
      if (!clip) {
        toast(t("composer.toasts.clipboardEmpty"));
        return;
      }
      const [a, b] = caret.current ?? [text.length, text.length];
      const next = caret.current ? text.slice(0, a) + clip + text.slice(b) : text ? `${text}\n${clip}` : clip;
      setText(next);
      const at = caret.current ? a + clip.length : next.length;
      requestAnimationFrame(() => {
        const el = document.getElementById(INPUT_ID) as HTMLTextAreaElement | null;
        el?.focus();
        el?.setSelectionRange(at, at);
      });
    } catch (e) {
      toast.error(t("composer.toasts.clipboardReadFailed"), { description: String(e) });
    }
  };

  return (
    <div
      ref={rootRef}
      data-composer-root=""
      onKeyDown={onComposerKeyDown}
      className={cn("mx-auto w-full", large ? "max-w-[52rem]" : "max-w-3xl")}
    >
      {/* Inline batch suggestion for long translation text or attached .pdf/.docx */}
      {showBatchSuggestion && (
        <div
          role="status"
          className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/25 bg-primary/8 px-3 py-2 text-xs text-foreground"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <FolderSync className="size-4 shrink-0 text-primary" />
            <span className="min-w-0 flex-1 leading-5" dir="auto">
              {pendingBatchDoc
                ? t("composer.longTextSuggestion.docMessage", { name: pendingBatchDoc.name })
                : t("composer.longTextSuggestion.message")}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              disabled={preparingBatch}
              onClick={() => void handleOpenBatchSuggestion()}
              className="rounded-lg font-semibold"
            >
              {preparingBatch && <Loader2 className="size-3 animate-spin" />}
              {preparingBatch
                ? t("composer.longTextSuggestion.preparing")
                : t("composer.longTextSuggestion.action")}
            </Button>
            <button
              type="button"
              aria-label={t("composer.longTextSuggestion.dismiss")}
              onClick={() => {
                if (pendingBatchDoc) setPendingBatchDoc(null);
                else setDismissedLongHint(true);
              }}
              className="grid size-6 place-items-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main rounded input box */}
      <section className={cn("composer relative w-full overflow-hidden", dragging && "min-h-28")}>
        <div dir="ltr" className="flex items-end gap-1.5 py-2 pl-3.5 pr-2">
          <textarea
            id={INPUT_ID}
            ref={box}
            dir={text ? "auto" : isRtl ? "rtl" : "ltr"}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={() => {
              caret.current = null;
            }}
            onBlur={(e) => {
              caret.current = [e.currentTarget.selectionStart, e.currentTarget.selectionEnd];
            }}
            placeholder={placeholder}
            spellCheck={false}
            rows={1}
            className="block min-w-0 flex-1 resize-none bg-transparent py-1 text-[0.9375rem] leading-6 outline-none placeholder:text-muted-foreground/75"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
                if (e.nativeEvent.isComposing) return;
                if (ready && !busy) {
                  e.preventDefault();
                  void runFromComposer();
                }
              }
            }}
          />

          {isAudio && file && (
            <AttachmentChip file={file} disabled={busy} onRemove={() => setFile(null)} className="shrink-0" />
          )}

          <SendButton ready={ready} />
        </div>

        {dragging && <DropOverlay task={task} />}
      </section>

      {/* Minimal ghost toolbar row below the box */}
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild disabled={busy}>
                  <Chip
                    className={cn(
                      "size-7 justify-center rounded-lg p-0",
                      needFile
                        ? "bg-primary/12 text-primary hover:bg-primary/18 hover:text-primary aria-expanded:bg-primary/18"
                        : "text-muted-foreground hover:bg-foreground/6 hover:text-foreground aria-expanded:bg-foreground/6 aria-expanded:text-foreground",
                    )}
                    aria-label={t("composer.addAria")}
                  >
                    <Plus className="size-4" />
                  </Chip>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent side="top" align="start" collisionPadding={8}>
                {isAudio ? t("composer.addTooltipAudio") : t("composer.addTooltipText")}
              </TooltipContent>
            </Tooltip>
            <DropdownMenuContent side="top" align="start" sideOffset={8} collisionPadding={8} className="w-64">
              {isAudio && (
                <DropdownMenuItem onSelect={() => void attachAudio()}>
                  <AudioLines />
                  {file ? t("composer.replaceAudioEllipsis") : t("composer.selectAudioEllipsis")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => void loadTextFile()}>
                <FileText />
                {t("composer.readTextFile")}
                <span className="ms-auto text-xs text-muted-foreground">
                  {isTranslateTask ? "PDF, DOCX, TXT" : t("composer.textExtensionsHint")}
                </span>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void paste()}>
                <ClipboardPaste />
                {t("composer.pasteClipboard")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                disabled={!text && !file}
                onSelect={() => {
                  clearInput();
                  focusInput();
                }}
              >
                <Eraser />
                {t("composer.clearInput")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <TaskPicker />
          <LanguagePicker />
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {words > 0 && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="hidden cursor-default px-1 text-[0.7rem] text-muted-foreground/80 tabular-nums sm:inline">
                  {t("units.word", { count: words, n: fa(words) })}
                </span>
              </TooltipTrigger>
              <TooltipContent side="top" align="end" collisionPadding={8}>
                {t("units.char", { count: text.length, n: fa(text.length) })}
              </TooltipContent>
            </Tooltip>
          )}
          <ModelPicker variant="plain" />
          <QuotaRingButton />
        </div>
      </div>
    </div>
  );
}
