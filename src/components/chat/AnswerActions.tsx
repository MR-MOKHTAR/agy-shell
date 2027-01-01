import {
  ArrowRightLeft,
  Check,
  ChevronDown,
  Copy,
  CornerDownLeft,
  CornerDownRight,
  Download,
  FileCode2,
  FileText,
  FileType,
  FileType2,
  GitCompareArrows,
  RefreshCw,
  Terminal,
  Trash2,
} from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { Chip } from "@/components/app/Chip";
import { MessageAction } from "@/components/app/MessageAction";
import { TaskIcon } from "@/components/TaskIcon";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { isRtlLang } from "@/i18n";
import { retryMessage, runQuickAction } from "@/lib/agy";
import { deleteExchangeWithUndo } from "@/lib/chatActions";
import { openAnswerInWord, saveAnswer } from "@/lib/export/exporting";
import { copyText } from "@/lib/io";
import { focusInput, runIn, useApp, type ChatMessage, type QuickActionKind } from "@/lib/store";
import { LANGUAGE_CODE_BY_VALUE, LANGUAGES, taskText, type TaskPreset } from "@/lib/tasks";
import { cn } from "@/lib/utils";

/** A free answer shorter than this is not worth translating or summarizing. */
const FREE_MIN_WORDS = 300;

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function nextStepKinds(taskId: string | undefined, text: string): QuickActionKind[] {
  switch (taskId) {
    case "transcribe":
      return ["correct", "translate", "summarize"];
    case "correct":
      return ["translate", "summarize"];
    case "translate":
      return ["summarize"];
    case "summarize":
      return ["translate"];
    case "free":
      return countWords(text) >= FREE_MIN_WORDS ? ["translate", "summarize"] : [];
    default:
      return [];
  }
}

const FORMATS = [
  { format: "docx", icon: FileType2, labelKey: "export.formats.word" },
  { format: "pdf", icon: FileText, labelKey: "export.formats.pdf" },
  { format: "txt", icon: FileText, labelKey: "export.formats.plainText" },
  { format: "md", icon: FileCode2, labelKey: "export.formats.markdown" },
] as const;

/** Download button that opens the file formats. Ctrl+S saves the latest answer in the format used last. */
function SaveMenu({ msg, isLatest, getDoc }: { msg: ChatMessage; isLatest: boolean; getDoc: () => HTMLElement | null }) {
  const { t } = useTranslation();
  const lastExportFormat = useApp((s) => s.settings.lastExportFormat);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <MessageAction label={t("export.menuAria")}>
          <Download />
        </MessageAction>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" className="w-56">
        {FORMATS.map(({ format, icon: Icon, labelKey }) => (
          <DropdownMenuItem key={format} onSelect={() => void saveAnswer(format, { msg, el: getDoc() })}>
            <Icon />
            {t(labelKey)}
            {isLatest && format === lastExportFormat && <DropdownMenuShortcut dir="ltr">Ctrl+S</DropdownMenuShortcut>}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void openAnswerInWord({ msg, el: getDoc() })}>
          <FileType />
          {t("export.openInWord")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The languages to translate into, with the one used last on top. Choosing one starts the translation. */
function TranslateSubmenu({ task, disabled, onTranslate }: {
  task: TaskPreset;
  disabled: boolean;
  onTranslate: (language: string) => void;
}) {
  const { t } = useTranslation();
  const preferred = useApp((s) => s.settings.quickTranslateLanguage) || task.defaultLanguage || LANGUAGES[0];

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger disabled={disabled}>
        <TaskIcon icon={task.icon} id={task.id} className="size-4" />
        {t("chat.assistant.nextSteps.translate")}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-h-72 w-48 overflow-y-auto">
        {[preferred, ...LANGUAGES.filter((lang) => lang !== preferred)].map((lang) => {
          const code = LANGUAGE_CODE_BY_VALUE[lang];
          return (
            <DropdownMenuItem key={lang} className="justify-between" onSelect={() => onTranslate(lang)}>
              <span dir="auto" className="truncate">
                {code ? t(`languages.${code}`) : lang}
              </span>
              {lang === preferred && <Check className="text-primary" />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

/** A view of the answer that is switched from the menu, such as the comparison or the CLI details. */
export interface AnswerToggle {
  on: boolean;
  toggle: () => void;
}

/**
 * The row under a finished answer: Copy, Save, and one Actions menu that holds everything else.
 * A view that is on (the comparison, the CLI details) also shows its button in the row, to turn it off again.
 */
export function AnswerActions({
  sessionId,
  msg,
  isLatest,
  diff,
  details,
  getDoc,
  className,
}: {
  sessionId: string;
  msg: ChatMessage;
  isLatest: boolean;
  /** Compare with the original; left out when the answer has nothing to compare with. */
  diff?: AnswerToggle;
  /** CLI details; left out when agy did not write the answer. */
  details?: AnswerToggle;
  /** The rendered answer, read when it is exported. */
  getDoc: () => HTMLElement | null;
  className?: string;
}) {
  const { t, i18n } = useTranslation();
  const SendToTaskIcon = isRtlLang(i18n.language) ? CornerDownLeft : CornerDownRight;
  const tasks = useApp((s) => s.tasks);
  const busy = useApp((s) => !!runIn(s, sessionId));
  const sendToComposer = useApp((s) => s.sendToComposer);
  const updateSettings = useApp((s) => s.updateSettings);
  const [copied, setCopied] = useState(false);
  const sentToInput = useRef(false);

  const textTasks = tasks.filter((item) => item.input === "text");
  const nextSteps =
    (msg.status ?? "done") === "done" && msg.text.trim()
      ? nextStepKinds(msg.taskId, msg.text).flatMap((kind) => {
          const task = tasks.find((item) => item.id === kind);
          return task ? [{ kind, task }] : [];
        })
      : [];

  const copy = async () => {
    try {
      await copyText(msg.text.trim());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      toast.error(t("common.toasts.copyFailed"), { description: String(e) });
    }
  };

  const sendToInput = (taskId?: string) => {
    sentToInput.current = true;
    sendToComposer(msg.text.trim(), taskId);
  };

  const diffLabel = diff?.on ? t("chat.assistant.normalView") : t("chat.assistant.compareOriginal");
  const detailsLabel = details?.on ? t("chat.assistant.closeCliDetails") : t("chat.assistant.cliDetails");

  return (
    <div
      className={cn(
        "mt-2 flex flex-wrap items-center gap-1 transition-opacity duration-200",
        // An open menu takes the focus and the pointer away from the row, so it is named here too.
        !(isLatest || diff?.on || details?.on) &&
          "opacity-0 group-hover/answer:opacity-100 focus-within:opacity-100 has-aria-expanded:opacity-100",
        className,
      )}
    >
      <MessageAction
        label={copied ? t("common.copied") : t("common.copy")}
        shortcut={isLatest ? "Ctrl+Shift+C" : undefined}
        onClick={() => void copy()}
      >
        {copied ? <Check className="text-success" /> : <Copy />}
      </MessageAction>

      <SaveMenu msg={msg} isLatest={isLatest} getDoc={getDoc} />

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Chip>
            {t("chat.assistant.actions")}
            <ChevronDown className="size-3" />
          </Chip>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side="top"
          className="w-60"
          onCloseAutoFocus={(e) => {
            // The closing menu takes the focus back from the message box, so give it again here.
            if (!sentToInput.current) return;
            sentToInput.current = false;
            e.preventDefault();
            focusInput();
          }}
        >
          {nextSteps.length > 0 && (
            <>
              <DropdownMenuGroup>
                <DropdownMenuLabel>{t("chat.assistant.nextSteps.label")}</DropdownMenuLabel>
                {nextSteps.map(({ kind, task }) =>
                  kind === "translate" ? (
                    <TranslateSubmenu
                      key={kind}
                      task={task}
                      disabled={busy}
                      onTranslate={(language) => {
                        updateSettings({ quickTranslateLanguage: language });
                        void runQuickAction(sessionId, msg.id, "translate", language);
                      }}
                    />
                  ) : (
                    <DropdownMenuItem
                      key={kind}
                      disabled={busy}
                      onSelect={() => void runQuickAction(sessionId, msg.id, kind)}
                    >
                      <TaskIcon icon={task.icon} id={task.id} className="size-4" />
                      {t(`chat.assistant.nextSteps.${kind}`)}
                    </DropdownMenuItem>
                  ),
                )}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
            </>
          )}

          {diff && (
            <DropdownMenuItem onSelect={diff.toggle}>
              <GitCompareArrows />
              {diffLabel}
            </DropdownMenuItem>
          )}
          {isLatest && (
            <DropdownMenuItem disabled={busy} onSelect={() => void retryMessage(sessionId, msg.id)}>
              <RefreshCw />
              {t("chat.assistant.regenerate")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => sendToInput()}>
            <ArrowRightLeft />
            {t("chat.assistant.sendToInput")}
          </DropdownMenuItem>
          {textTasks.length > 0 && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <SendToTaskIcon />
                {t("chat.assistant.sendToTask")}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-72 w-52 overflow-y-auto">
                {textTasks.map((item) => (
                  <DropdownMenuItem key={item.id} onSelect={() => sendToInput(item.id)}>
                    <TaskIcon icon={item.icon} id={item.id} className="size-4" />
                    <span className="truncate">{taskText(item, "name")}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          {details && (
            <DropdownMenuItem onSelect={details.toggle}>
              <Terminal />
              {detailsLabel}
            </DropdownMenuItem>
          )}

          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => void deleteExchangeWithUndo(sessionId, msg.id)}>
            <Trash2 />
            {t("chat.assistant.deleteExchange")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {diff?.on && (
        <MessageAction label={diffLabel} active onClick={diff.toggle}>
          <GitCompareArrows />
        </MessageAction>
      )}
      {details?.on && (
        <MessageAction label={detailsLabel} active onClick={details.toggle}>
          <Terminal />
        </MessageAction>
      )}
    </div>
  );
}
