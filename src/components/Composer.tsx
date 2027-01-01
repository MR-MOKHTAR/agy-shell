import {
  ArrowUp,
  AudioLines,
  ClipboardPaste,
  Eraser,
  FileText,
  Plus,
  Square,
} from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { IconButton } from "@/components/app/IconButton";
import { AudioAttachmentCard, DropOverlay, PasteAttachmentCard } from "@/components/Attachments";
import { AgyNotice, SttNotice } from "@/components/ProviderNotice";
import { useSttSetup } from "@/hooks/use-stt-setup";
import { Chip } from "@/components/app/Chip";
import { LanguagePicker } from "@/components/LanguagePicker";
import { ModelPicker } from "@/components/ModelPicker";
import { RecordBar, RecordButton } from "@/components/RecordBar";
import { useRecorder } from "@/lib/stt/recorder";
import { SttEnginePicker } from "@/components/SttEnginePicker";
import { SttModelPicker } from "@/components/SttModelPicker";
import { TaskPicker } from "@/components/TaskPicker";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { isRtlLang } from "@/i18n";
import { cancelActiveRun, inTauri, runFromComposer } from "@/lib/agy";
import { pickAudioFile, pickTextFile, readClipboardText } from "@/lib/io";
import { countWords, fa } from "@/lib/rtl";
import { activeRun, composerText, focusInput, INPUT_ID, useActiveTask, useApp } from "@/lib/store";
import { FOLLOW_UP_TASK, taskText, taskUsesAgy } from "@/lib/tasks";
import { cn } from "@/lib/utils";

function SendButton({ ready }: { ready: boolean }) {
  const { t } = useTranslation();
  // Only an answer in this chat turns Send into Stop: other chats run on their own.
  const busy = useApp((s) => !!activeRun(s));
  // While a recording runs, the record bar's own Stop is the only stop: a second one beside it
  // looked the same and did a different thing.
  const recording = useRecorder((s) => s.status !== "idle");

  if (recording) return null;

  if (busy) {
    return (
      <IconButton
        label={t("composer.stop")}
        shortcut="Ctrl+Enter"
        side="top"
        variant="secondary"
        size="icon-sm"
        onClick={() => void cancelActiveRun()}
        className="shrink-0"
      >
        <Square className="size-3 fill-current" />
      </IconButton>
    );
  }

  return (
    <IconButton
      label={t("composer.run")}
      shortcut="Ctrl+Enter"
      side="top"
      variant={ready ? "default" : "secondary"}
      size="icon-sm"
      disabled={!ready}
      onClick={() => void runFromComposer()}
    >
      <ArrowUp />
    </IconButton>
  );
}

/**
 * The box is one row (+, text, Send) while the text fits beside the buttons, and puts the text
 * on rows of its own above them once it does not. Whether it fits is always measured in the
 * one-row layout: the other one is wider, so measuring there would flip back and forth.
 */
function fitTextArea(el: HTMLTextAreaElement, row: HTMLElement) {
  row.removeAttribute("data-multiline");
  el.style.height = "auto";
  // An empty box is one row even when its placeholder is longer than that.
  if (!el.value) return;
  row.toggleAttribute("data-multiline", el.value.includes("\n") || el.scrollHeight > el.clientHeight);
  el.style.height = `${el.scrollHeight}px`;
}

// The row height and CSS max-height follow the UI scale. Remeasure when wrapping changes.
function useAutoGrow(
  ref: React.RefObject<HTMLTextAreaElement | null>,
  rowRef: React.RefObject<HTMLDivElement | null>,
  value: string,
) {
  useLayoutEffect(() => {
    if (ref.current && rowRef.current) fitTextArea(ref.current, rowRef.current);
  }, [ref, rowRef, value]);

  useLayoutEffect(() => {
    const el = ref.current;
    const row = rowRef.current;
    if (!el || !row || typeof ResizeObserver === "undefined") return;
    let width = el.offsetWidth;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      if (el.offsetWidth === width) return;
      // Changing height during ResizeObserver delivery would notify this observer again.
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        fitTextArea(el, row);
        width = el.offsetWidth;
      });
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [ref, rowRef]);
}

export function Composer({ large = false }: { large?: boolean }) {
  const { t, i18n } = useTranslation();
  const isRtl = isRtlLang(i18n.language);
  // The + stays on the left in the LTR toolbar, but Radix aligns portals in the UI language.
  const addAlign = isRtl ? "end" : "start";
  const task = useActiveTask();
  const text = useApp((s) => s.text);
  const file = useApp((s) => s.file);
  const pastes = useApp((s) => s.pastes);
  const busy = useApp((s) => !!activeRun(s));
  const dragging = useApp((s) => s.dragging);
  const inChat = useApp((s) => !!s.activeSessionId);
  const sttEngine = useApp((s) => s.settings.stt.engine);
  const setText = useApp((s) => s.setText);
  const setFile = useApp((s) => s.setFile);
  const attachLongText = useApp((s) => s.attachLongText);
  const loadComposerText = useApp((s) => s.loadComposerText);
  const clearInput = useApp((s) => s.clearInput);

  const [modelMenu, setModelMenu] = useState(false);
  const { missing } = useSttSetup(task?.input === "audio");
  const caret = useRef<[number, number] | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useAutoGrow(box, row, text);

  // What Send sends: the cards of long text above the box, then the typed text.
  const message = composerText({ pastes, text });
  const trimmed = message.trim();
  const words = countWords(trimmed);

  if (!task) return null;

  const isAudio = task.input === "audio";
  const usesOtherEngine = isAudio && sttEngine !== "agy";
  const needFile = isAudio && !file;
  const ready = isAudio ? !!file : !!trimmed;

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
      const res = await pickTextFile();
      if (!res) return;
      loadComposerText(res.text.trim());
      focusInput();
    } catch (e) {
      toast.error(t("composer.toasts.readFileFailed"), { description: String(e) });
    }
  };

  const paste = async () => {
    try {
      const clip = await readClipboardText();
      if (!clip) {
        toast(t("composer.toasts.clipboardEmpty"));
        return;
      }
      if (attachLongText(clip)) {
        focusInput();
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
      className={cn("mx-auto w-full", large ? "max-w-4xl" : "max-w-3xl")}
    >
      {!busy && (
        <div className="mb-3 empty:hidden">
          {usesOtherEngine && missing[sttEngine] ? (
            <SttNotice provider={sttEngine} issue={missing[sttEngine]} />
          ) : taskUsesAgy(task, sttEngine) ? (
            <AgyNotice chooseModel={usesOtherEngine ? undefined : () => setModelMenu(true)} />
          ) : null}
        </div>
      )}
      {/* Main rounded input box */}
      <section
        className={cn(
          "relative w-full overflow-hidden rounded-lg border border-input bg-card transition-colors duration-150 ease-out focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/25",
          dragging && "min-h-28",
        )}
      >
        {isAudio && <RecordBar />}
        <div dir="ltr" className="flex flex-col gap-1 px-2 pt-2 pb-2">
          {/* Attachments sit in a row above the text, from the left edge, like Claude's message box. */}
          {((isAudio && file) || pastes.length > 0) && (
            <div className="flex flex-wrap items-start gap-2 px-1 pt-1 pb-1">
              {isAudio && file && <AudioAttachmentCard file={file} disabled={busy} onRemove={() => setFile(null)} />}
              {pastes.map((p) => (
                <PasteAttachmentCard key={p.id} paste={p} disabled={busy} />
              ))}
            </div>
          )}
          <div ref={row} className="group/row flex flex-wrap items-center gap-x-2 gap-y-1">
            <textarea
              id={INPUT_ID}
              ref={box}
              dir={text ? "auto" : isRtl ? "rtl" : "ltr"}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onPaste={(e) => {
                // Long text becomes a card above the box instead of filling it.
                const clip = e.clipboardData.getData("text/plain");
                if (clip && attachLongText(clip)) e.preventDefault();
              }}
              onFocus={() => {
                caret.current = null;
              }}
              onBlur={(e) => {
                caret.current = [e.currentTarget.selectionStart, e.currentTarget.selectionEnd];
              }}
              placeholder={placeholder}
              spellCheck={false}
              rows={1}
              className={cn(
                "order-2 block min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-2 py-1 text-sm leading-6 outline-none placeholder:truncate placeholder:text-muted-foreground",
                "group-data-multiline/row:order-first group-data-multiline/row:w-full group-data-multiline/row:flex-none",
                large ? "max-h-56" : "max-h-50",
              )}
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
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild disabled={busy}>
                    <Chip shape="icon" className="order-1" tone={needFile ? "primary" : "default"} aria-label={t("composer.addAria")}>
                      <Plus className="size-5" />
                    </Chip>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                <TooltipContent side="top" align={addAlign} collisionPadding={8}>
                  {isAudio ? t("composer.addTooltipAudio") : t("composer.addTooltipText")}
                </TooltipContent>
              </Tooltip>
              <DropdownMenuContent
                side="top"
                align={addAlign}
                sideOffset={8}
                collisionPadding={8}
                className="w-72 p-2"
              >
                {isAudio && (
                  <DropdownMenuItem className="min-h-control gap-3" onSelect={() => void attachAudio()}>
                    <AudioLines className="size-5" />
                    {file ? t("composer.replaceAudioEllipsis") : t("composer.selectAudioEllipsis")}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem className="min-h-control gap-3" onSelect={() => void loadTextFile()}>
                  <FileText className="size-5" />
                  {t("composer.readTextFile")}
                  <span className="ms-auto text-xs text-muted-foreground">
                    {t("composer.textExtensionsHint")}
                  </span>
                </DropdownMenuItem>
                <DropdownMenuItem className="min-h-control gap-3" onSelect={() => void paste()}>
                  <ClipboardPaste className="size-5" />
                  {t("composer.pasteClipboard")}
                </DropdownMenuItem>
                <DropdownMenuSeparator className="mx-2" />
                <DropdownMenuItem
                  className="min-h-control gap-3"
                  variant="destructive"
                  disabled={!text && !file && pastes.length === 0}
                  onSelect={() => {
                    clearInput();
                    focusInput();
                  }}
                >
                  <Eraser className="size-5" />
                  {t("composer.clearInput")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <div className="order-3 ms-auto flex items-center gap-2">
              {isAudio && !file && inTauri && <RecordButton disabled={busy} />}
              <SendButton ready={ready} />
            </div>
          </div>
        </div>

        {dragging && <DropOverlay task={task} />}
      </section>

      {/* Minimal ghost toolbar row below the box */}
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 px-1">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          <TaskPicker />
          {isAudio && <SttEnginePicker />}
          <LanguagePicker />
        </div>

        <div className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-2">
          {words > 0 && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="hidden cursor-default px-1 text-xs text-muted-foreground tabular-nums sm:inline">
                  {t("units.word", { count: words, n: fa(words) })}
                </span>
              </TooltipTrigger>
              <TooltipContent side="top" align="end" collisionPadding={8}>
                {t("units.char", { count: message.length, n: fa(message.length) })}
              </TooltipContent>
            </Tooltip>
          )}
          {usesOtherEngine ? (
            <SttModelPicker />
          ) : (
            <ModelPicker variant="plain" open={modelMenu} onOpenChange={setModelMenu} />
          )}
        </div>
      </div>
    </div>
  );
}
