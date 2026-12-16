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
import { Chip } from "@/components/app/Chip";
import { ConfirmDialog } from "@/components/app/ConfirmDialog";
import { MessageAction } from "@/components/app/MessageAction";
import { Button } from "@/components/ui/button";
import { editAndResend, laterMessageCount } from "@/lib/agy";
import { AUDIO_EXTENSIONS, copyText } from "@/lib/io";
import { fa, formatSize } from "@/lib/rtl";
import { useApp, type ChatMessage, type QuickActionKind, runIn } from "@/lib/store";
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
  const busy = useApp((s) => !!runIn(s, sessionId));
  const tasks = useApp((s) => s.tasks);
  const textRef = useRef<HTMLParagraphElement>(null);
  const [long, setLong] = useState(false);
  const [open, setOpen] = useState(false);
  const [showQuickText, setShowQuickText] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmEdit, setConfirmEdit] = useState<number | null>(null);

  // Edit and resend removes everything after this request; ask first when that is more than its own answer.
  const requestEdit = () => {
    const later = laterMessageCount(sessionId, msg.id);
    if (later > 0) setConfirmEdit(later);
    else editAndResend(sessionId, msg.id);
  };
  const editConfirm = (
    <ConfirmDialog
      open={confirmEdit !== null}
      onOpenChange={(o) => !o && setConfirmEdit(null)}
      icon={<PencilLine />}
      title={t("chat.userMessage.editConfirm.title")}
      description={t("chat.userMessage.editConfirm.description", { count: confirmEdit ?? 0, n: fa(confirmEdit ?? 0) })}
      confirmLabel={t("chat.userMessage.editConfirm.confirm")}
      onConfirm={() => editAndResend(sessionId, msg.id)}
    />
  );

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
        className="group/user msg-in flex flex-col items-start gap-2"
      >
        <div className="flex max-w-full flex-wrap items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                onClick={() => onJumpToMessage?.(msg.quickAction!.fromMessageId)}
                className="max-w-full"
              >
                <JumpIcon className="text-primary" />
                <span className="truncate" dir="auto">
                  {quickLabel}
                </span>
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("chat.userMessage.jumpToSource")}</TooltipContent>
          </Tooltip>

          {msg.text && (
            <Chip aria-expanded={showQuickText} onClick={() => setShowQuickText((v) => !v)}>
              <span>{showQuickText ? t("chat.userMessage.hideText") : t("chat.userMessage.showText")}</span>
              <ChevronDown className={cn("size-3 transition-transform duration-200", showQuickText && "rotate-180")} />
            </Chip>
          )}
        </div>

        {showQuickText && msg.text && (
          <div className="w-full rounded-lg bg-muted px-4 py-2">
            <p dir="auto" className="text-sm leading-7 break-words whitespace-pre-wrap select-text">
              {msg.text}
            </p>
          </div>
        )}

        <div className="flex items-center gap-1 opacity-0 transition-opacity duration-200 group-hover/user:opacity-100 focus-within:opacity-100">
          <span className="px-2 text-xs text-muted-foreground tabular-nums">{timeOf(msg.timestamp)}</span>
          {msg.text && (
            <MessageAction label={copied ? t("common.copied") : t("common.copy")} onClick={() => void copy()}>
              {copied ? <Check className="text-success" /> : <Copy />}
            </MessageAction>
          )}
          <MessageAction
            label={t("chat.userMessage.editAndResend")}
            disabled={busy}
            onClick={requestEdit}
          >
            <PencilLine />
          </MessageAction>
        </div>
        {editConfirm}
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
    <div className="flex items-center gap-1 opacity-0 transition-opacity duration-200 group-hover/user:opacity-100 focus-within:opacity-100">
      <span className="px-2 text-xs text-muted-foreground tabular-nums">{timeOf(msg.timestamp)}</span>
      {showTaskBadge && (
        <span className="me-1 inline-flex h-5 items-center rounded-full bg-muted px-2 text-xs font-medium text-muted-foreground">
          {taskTitle}
        </span>
      )}
      {msg.text && (
        <MessageAction label={copied ? t("common.copied") : t("common.copy")} onClick={() => void copy()}>
          {copied ? <Check className="text-success" /> : <Copy />}
        </MessageAction>
      )}
      <MessageAction
        label={t("chat.userMessage.editAndResend")}
        disabled={busy}
        onClick={requestEdit}
      >
        <PencilLine />
      </MessageAction>
    </div>
  );

  return (
    <div
      id={`user-msg-${msg.id}`}
      data-user-msg-id={msg.id}
      data-msg-id={msg.id}
      className="group/user msg-in -mb-2 flex flex-col items-start gap-2"
    >
      {(file || msg.language) && (
        <div className="flex w-full flex-wrap items-center justify-start gap-2">
          {file && (
            <span
              title={file.path} // ui-lint-allow: full path of a truncated file name
              className="flex h-control-sm max-w-72 items-center gap-2 rounded-lg border border-border bg-muted/50 px-2 text-xs text-foreground"
            >
              {isAudioFile ? (
                <AudioLines className="size-4 shrink-0 text-primary" />
              ) : (
                <FileText className="size-4 shrink-0 text-primary" />
              )}
              <span className="truncate font-medium" dir="auto">
                {file.name}
              </span>
              {file.size > 0 && (
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {formatSize(file.size)}
                </span>
              )}
            </span>
          )}
          {languageLabel && (
            <span className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs text-muted-foreground">
              <Languages className="size-4 shrink-0 text-primary" />
              <span dir="auto" className="font-medium text-foreground">
                {languageLabel}
              </span>
            </span>
          )}
          {!msg.text && actions}
        </div>
      )}

      {msg.text && (
        <div className="relative w-full rounded-lg bg-muted px-4 py-2">
          <p
            ref={textRef}
            dir="auto"
            className={cn(
              "text-sm leading-7 break-words whitespace-pre-wrap select-text",
              long && !open && "max-h-58 overflow-hidden", // max-h-58 = COLLAPSED_PX
            )}
          >
            {msg.text}
          </p>
          {long && (
            <Button variant="link" size="sm" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="w-full">
              {open ? t("chat.userMessage.showLess") : t("chat.userMessage.showMore")}
              <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
            </Button>
          )}
        </div>
      )}

      {msg.text && actions}
      {editConfirm}
    </div>
  );
});
