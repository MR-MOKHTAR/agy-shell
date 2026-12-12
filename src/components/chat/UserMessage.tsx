import {
  AudioLines,
  Check,
  ChevronDown,
  Copy,
  CornerDownLeft,
  CornerDownRight,
  FileText,
  Languages,
  PencilLine,
} from "lucide-react";
import { memo, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import i18n, { isRtlLang } from "@/i18n";
import { editAndResend } from "@/lib/agy";
import { AUDIO_EXTENSIONS, copyText } from "@/lib/io";
import { fa, formatSize } from "@/lib/rtl";
import { useApp, type ChatMessage, type QuickActionKind } from "@/lib/store";
import { FOLLOW_UP_TASK, LANGUAGE_CODE_BY_VALUE, taskTitleForMessage } from "@/lib/tasks";
import { cn } from "@/lib/utils";

export function formatQuickActionLabel(kind: QuickActionKind, language?: string): string {
  if (kind === "correct") return i18n.t("chat.userMessage.quickAction.correct");
  if (kind === "summarize") return i18n.t("chat.userMessage.quickAction.summarize");
  if (language) {
    const code = LANGUAGE_CODE_BY_VALUE[language];
    const langLabel = code ? i18n.t(`languages.${code}`) : language;
    return i18n.t("chat.userMessage.quickAction.translate", { language: langLabel });
  }
  return i18n.t("chat.userMessage.quickAction.translateNoLang");
}

const COLLAPSED_PX = 232; // ~8 lines

function timeOf(ts: number): string {
  const d = new Date(ts);
  return fa(`${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`);
}

function SmallAction({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
          className="grid size-7 place-items-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-foreground/6 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-3.5"
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** The user's message: an aligned full-width bubble with collapsible long text. */
export const UserMessage = memo(function UserMessage({
  sessionId,
  msg,
  onJumpToMessage,
}: {
  sessionId: string;
  msg: ChatMessage;
  onJumpToMessage?: (msgId: string) => void;
}) {
  const { t, i18n: i18nInst } = useTranslation();
  const isRtl = isRtlLang(i18nInst.language);
  const JumpIcon = isRtl ? CornerDownLeft : CornerDownRight;
  const busy = useApp((s) => !!s.running);
  const tasks = useApp((s) => s.tasks);
  const textRef = useRef<HTMLParagraphElement>(null);
  const [long, setLong] = useState(false);
  const [open, setOpen] = useState(false);
  const [showQuickText, setShowQuickText] = useState(false);
  const [copied, setCopied] = useState(false);

  useLayoutEffect(() => {
    if (msg.quickAction) return;
    const el = textRef.current;
    if (el) setLong(el.scrollHeight > COLLAPSED_PX + 40);
  }, [msg.text, msg.quickAction]);

  const copy = async () => {
    try {
      await copyText(msg.text ?? "");
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch (e) {
      toast.error(t("common.toasts.copyFailed"), { description: String(e) });
    }
  };

  if (msg.quickAction) {
    const quickLabel = formatQuickActionLabel(msg.quickAction.kind, msg.language);
    return (
      <div
        id={`user-msg-${msg.id}`}
        data-user-msg-id={msg.id}
        data-msg-id={msg.id}
        className="group/user msg-in flex flex-col items-start gap-1.5"
      >
        <div className="flex max-w-full flex-wrap items-center gap-1.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => onJumpToMessage?.(msg.quickAction!.fromMessageId)}
                className="glass inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium text-foreground/80 transition-colors outline-none hover:border-primary/40 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/40"
              >
                <JumpIcon className="size-3.5 shrink-0 text-primary/80" />
                <span className="truncate" dir="auto">
                  {quickLabel}
                </span>
              </button>
            </TooltipTrigger>
            <TooltipContent>{t("chat.userMessage.jumpToSource")}</TooltipContent>
          </Tooltip>

          {msg.text && (
            <button
              type="button"
              aria-expanded={showQuickText}
              onClick={() => setShowQuickText((v) => !v)}
              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[0.6875rem] font-medium text-muted-foreground transition-colors outline-none hover:bg-foreground/6 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <span>{showQuickText ? t("chat.userMessage.hideText") : t("chat.userMessage.showText")}</span>
              <ChevronDown className={cn("size-3 transition-transform duration-200", showQuickText && "rotate-180")} />
            </button>
          )}
        </div>

        {showQuickText && msg.text && (
          <div className="user-bubble w-full">
            <p dir="auto" className="text-[0.925rem] leading-7 break-words whitespace-pre-wrap select-text">
              {msg.text}
            </p>
          </div>
        )}

        <div className="flex items-center gap-0.5 opacity-0 transition-opacity duration-200 group-hover/user:opacity-100 focus-within:opacity-100">
          <span className="px-1.5 text-[0.6875rem] text-muted-foreground tabular-nums">{timeOf(msg.timestamp)}</span>
          {msg.text && (
            <SmallAction label={copied ? t("common.copied") : t("common.copy")} onClick={() => void copy()}>
              {copied ? <Check className="text-success" /> : <Copy />}
            </SmallAction>
          )}
          <SmallAction
            label={t("chat.userMessage.editAndResend")}
            disabled={busy}
            onClick={() => editAndResend(sessionId, msg.id)}
          >
            <PencilLine />
          </SmallAction>
        </div>
      </div>
    );
  }

  const file = msg.file;
  const isAudioFile = file ? AUDIO_EXTENSIONS.includes(file.ext.toLowerCase()) : false;
  const taskTitle = taskTitleForMessage(msg.taskId, msg.taskTitle, tasks);
  const showTaskBadge = !!taskTitle && msg.taskId !== FOLLOW_UP_TASK;
  const languageCode = msg.language ? LANGUAGE_CODE_BY_VALUE[msg.language] : undefined;
  const languageLabel = msg.language ? (languageCode ? t(`languages.${languageCode}`) : msg.language) : undefined;

  // Time, task and the small buttons appear on hover. With no text they sit on the file's own line,
  // so a recording or file does not leave an empty row under it.
  const actions = (
    <div className="flex items-center gap-0.5 opacity-0 transition-opacity duration-200 group-hover/user:opacity-100 focus-within:opacity-100">
      <span className="px-1.5 text-[0.6875rem] text-muted-foreground tabular-nums">{timeOf(msg.timestamp)}</span>
      {showTaskBadge && (
        <span className="me-1 rounded-full bg-foreground/5 px-2 py-0.5 text-[0.625rem] font-medium text-muted-foreground">
          {taskTitle}
        </span>
      )}
      {msg.text && (
        <SmallAction label={copied ? t("common.copied") : t("common.copy")} onClick={() => void copy()}>
          {copied ? <Check className="text-success" /> : <Copy />}
        </SmallAction>
      )}
      <SmallAction
        label={t("chat.userMessage.editAndResend")}
        disabled={busy}
        onClick={() => editAndResend(sessionId, msg.id)}
      >
        <PencilLine />
      </SmallAction>
    </div>
  );

  return (
    <div
      id={`user-msg-${msg.id}`}
      data-user-msg-id={msg.id}
      data-msg-id={msg.id}
      className="group/user msg-in -mb-2 flex flex-col items-start gap-1.5"
    >
      {(file || msg.language) && (
        <div className="flex w-full flex-wrap items-center justify-start gap-1.5">
          {file && (
            <span
              title={file.path}
              className="flex max-w-72 items-center gap-1.5 rounded-lg border border-border/50 bg-foreground/[0.03] px-2 py-0.5 text-xs text-foreground/85"
            >
              {isAudioFile ? (
                <AudioLines className="size-3.5 shrink-0 text-primary" />
              ) : (
                <FileText className="size-3.5 shrink-0 text-primary" />
              )}
              <span className="truncate font-medium" dir="auto">
                {file.name}
              </span>
              {file.size > 0 && (
                <span className="shrink-0 text-[0.625rem] text-muted-foreground tabular-nums">
                  {formatSize(file.size)}
                </span>
              )}
            </span>
          )}
          {languageLabel && (
            <span className="glass inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs text-muted-foreground">
              <Languages className="size-3.5 shrink-0 text-primary" />
              <span dir="auto" className="font-medium text-foreground/85">
                {languageLabel}
              </span>
            </span>
          )}
          {!msg.text && actions}
        </div>
      )}

      {msg.text && (
        <div className="user-bubble relative w-full">
          <p
            ref={textRef}
            dir="auto"
            className={cn(
              "text-[0.975rem] leading-8 break-words whitespace-pre-wrap select-text",
              long && !open && "overflow-hidden",
            )}
            style={long && !open ? { maxHeight: COLLAPSED_PX } : undefined}
          >
            {msg.text}
          </p>
          {long && (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className={cn(
                "flex w-full items-center justify-center gap-1 pt-1 text-xs font-medium text-primary outline-none hover:underline",
                !open && "user-bubble-fade absolute inset-x-0 bottom-0 rounded-b-[inherit] pt-10 pb-2",
              )}
            >
              {open ? t("chat.userMessage.showLess") : t("chat.userMessage.showMore")}
              <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
            </button>
          )}
        </div>
      )}

      {msg.text && actions}
    </div>
  );
});
