import {
  ArrowRightLeft,
  Check,
  ChevronDown,
  Copy,
  CornerDownLeft,
  CornerDownRight,
  Download,
  Ellipsis,
  FileCode2,
  FileText,
  FileType,
  FileType2,
  GitCompareArrows,
  ListPlus,
  MicOff,
  RefreshCw,
  RotateCcw,
  Terminal,
  Trash2,
  TriangleAlert,
  Wrench,
  X,
} from "lucide-react";
import { lazy, memo, Suspense, useEffect, useRef, useState } from "react";
import type { TFunction } from "i18next";
import { Trans, useTranslation } from "react-i18next";
import { toast } from "sonner";

import { effortLabel } from "@/components/ModelPicker";
import { TaskIcon } from "@/components/TaskIcon";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { isRtlLang } from "@/i18n";
import { retryMessage, runQuickAction, sendFollowUp } from "@/lib/agy";
import { exportFormatLabel, openAnswerInWord, saveAnswer } from "@/lib/export/exporting";
import { copyText } from "@/lib/io";
import { fa, formatSeconds, formatShortSeconds } from "@/lib/rtl";
import { useApp, type ChatMessage, type ExportFormat, type QuickActionKind } from "@/lib/store";
import type { SttProgress } from "@/lib/stt/types";
import { FOLLOW_UP_TASK, LANGUAGE_CODE_BY_VALUE, LANGUAGES, taskText, taskTitleForMessage } from "@/lib/tasks";
import { cn } from "@/lib/utils";

const Markdown = lazy(() => import("@/components/markdown").then((m) => ({ default: m.Markdown })));
const DiffView = lazy(() => import("@/components/diff-view").then((m) => ({ default: m.DiffView })));

/* ─── elapsed time of the running request ─── */
function Elapsed({ startedAt }: { startedAt: number }) {
  useTranslation();
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <span className="tabular-nums">
      {formatSeconds(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)))}
    </span>
  );
}

/* ─── waiting for the first response chunks ─── */
export function sttProgressText(t: TFunction, p: SttProgress): string {
  switch (p.stage) {
    case "prepare":
      return t("stt.progress.prepare");
    case "upload":
      return t("stt.progress.upload", { model: p.model, key: p.key });
    case "transcribe":
      return p.parts && p.parts > 1
        ? t("stt.progress.part", { model: p.model, part: fa(p.part ?? 1), parts: fa(p.parts) })
        : t("stt.progress.transcribe", { model: p.model });
    case "retry":
      return t("stt.progress.retry", { model: p.model, n: fa(p.attempt) });
    case "wait":
      return t("stt.progress.wait", { n: fa(p.seconds) });
    case "local":
      return t("stt.progress.local", { model: p.model, percent: fa(p.percent) });
    case "live":
      if (p.state === "retrying" && p.attempt) return t("stt.progress.live.retryingN", { model: p.model, n: fa(p.attempt) });
      if (p.mic && p.state === "listening") return t("stt.progress.live.listeningMic", { model: p.model });
      return t(`stt.progress.live.${p.state}` as const, { model: p.model, percent: fa(p.percent) });
  }
}

function Thinking({ tool, startedAt, progress }: { tool?: string; startedAt: number; progress?: SttProgress }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-3 py-1.5 text-sm" role="status">
      <span className="thinking-dots" aria-hidden>
        <i />
        <i />
        <i />
      </span>
      {progress ? (
        <bdi className="shimmer-text font-medium">{sttProgressText(t, progress)}</bdi>
      ) : tool ? (
        <span className="flex items-center gap-1.5 font-medium">
          <span className="shimmer-text">{t("chat.assistant.usingToolPrefix")}</span>
          <code
            dir="ltr"
            className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs text-primary"
          >
            {tool}
          </code>
          <span className="shimmer-text">…</span>
        </span>
      ) : (
        <span className="shimmer-text font-medium">{t("chat.assistant.agyProcessing")}</span>
      )}
      <span className="text-xs text-muted-foreground">
        <Elapsed startedAt={startedAt} />
      </span>
    </div>
  );
}

/* ─── small icon button with tooltip ─── */
function ActionButton({
  label,
  shortcut,
  onClick,
  disabled,
  active,
  children,
}: {
  label: string;
  shortcut?: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
          className={cn(
            "rounded-lg text-muted-foreground hover:text-foreground",
            active && "bg-primary/12 text-primary hover:text-primary",
          )}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        {label} {shortcut && <Kbd dir="ltr">{shortcut}</Kbd>}
      </TooltipContent>
    </Tooltip>
  );
}

const FREE_MIN_WORDS = 300;

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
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

/* ─── one-click "next step" quick actions under finished answers ─── */
function NextStepActions({ sessionId, msg }: { sessionId: string; msg: ChatMessage }) {
  const { t } = useTranslation();
  const tasks = useApp((s) => s.tasks);
  const anyRunning = useApp((s) => !!s.running);
  const quickTranslateLanguage = useApp((s) => s.settings.quickTranslateLanguage);
  const updateSettings = useApp((s) => s.updateSettings);

  const items = nextStepKinds(msg.taskId, msg.text)
    .map((kind) => {
      const task = tasks.find((item) => item.id === kind);
      return task ? { kind, task } : null;
    })
    .filter((entry): entry is { kind: QuickActionKind; task: (typeof tasks)[number] } => entry !== null);

  if (items.length === 0) return null;

  return (
    <div
      role="group"
      aria-label={t("chat.assistant.nextSteps.ariaLabel")}
      className="flex flex-wrap items-center gap-0.5"
    >
      <span className="mx-1.5 h-4 w-px bg-border/60" aria-hidden />
      {items.map(({ kind, task }) => {
        if (kind === "translate") {
          const quickLang = quickTranslateLanguage || task.defaultLanguage || LANGUAGES[0];
          const quickLangCode = LANGUAGE_CODE_BY_VALUE[quickLang];
          const quickLangLabel = quickLangCode ? t(`languages.${quickLangCode}`) : quickLang;

          return (
            <div
              key={kind}
              className={cn(
                "inline-flex h-7 items-center overflow-hidden rounded-lg text-xs text-muted-foreground transition-colors",
                !anyRunning && "hover:bg-foreground/[0.04]",
                anyRunning && "opacity-45",
              )}
            >
              <button
                type="button"
                disabled={anyRunning}
                title={t("chat.assistant.nextSteps.translateTitle", { language: quickLangLabel })}
                onClick={() => void runQuickAction(sessionId, msg.id, "translate", quickLang)}
                className="inline-flex h-full items-center gap-1.5 ps-2 pe-1.5 transition-colors outline-none hover:bg-foreground/6 hover:text-foreground focus-visible:bg-foreground/8 focus-visible:text-foreground disabled:pointer-events-none"
              >
                <TaskIcon icon={task.icon} id={task.id} className="size-3.5" />
                <span>{t("chat.assistant.nextSteps.translate")}</span>
                <span className="text-[0.6875rem] text-muted-foreground/70" dir="auto">
                  {quickLangLabel}
                </span>
              </button>
              <span className="h-3.5 w-px bg-border/50" aria-hidden />
              <DropdownMenu>
                <DropdownMenuTrigger asChild disabled={anyRunning}>
                  <button
                    type="button"
                    disabled={anyRunning}
                    aria-label={t("chat.assistant.nextSteps.chooseLanguageAria")}
                    className="inline-flex h-full items-center px-1 transition-colors outline-none hover:bg-foreground/6 hover:text-foreground focus-visible:bg-foreground/8 focus-visible:text-foreground disabled:pointer-events-none"
                  >
                    <ChevronDown className="size-3 opacity-75" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top" align="start" sideOffset={6} className="max-h-72 w-48 overflow-y-auto">
                  {LANGUAGES.map((lang) => {
                    const code = LANGUAGE_CODE_BY_VALUE[lang];
                    const label = code ? t(`languages.${code}`) : lang;
                    const selected = lang === quickLang;
                    return (
                      <DropdownMenuItem
                        key={lang}
                        onSelect={() => {
                          updateSettings({ quickTranslateLanguage: lang });
                          void runQuickAction(sessionId, msg.id, "translate", lang);
                        }}
                        className="justify-between"
                      >
                        <span dir="auto" className={cn("truncate", selected && "font-semibold text-primary")}>
                          {label}
                        </span>
                        {selected && <Check className="size-3.5 shrink-0 text-primary" />}
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        }

        return (
          <button
            key={kind}
            type="button"
            disabled={anyRunning}
            onClick={() => void runQuickAction(sessionId, msg.id, kind)}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-xs text-muted-foreground transition-colors outline-none hover:bg-foreground/6 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-45"
          >
            <TaskIcon icon={task.icon} id={task.id} className="size-3.5" />
            <span>{t(`chat.assistant.nextSteps.${kind}`)}</span>
          </button>
        );
      })}
    </div>
  );
}

// Temporarily disabled at the owner's request; set to true to re-enable follow-up suggestions.
const SHOW_SUGGESTIONS = false;

const SUGGESTIONS = [
  {
    labelKey: "chat.assistant.suggestions.shorter",
    prompt: "پاسخ قبلی‌ات را کوتاه‌تر و فشرده‌تر کن.",
  },
  {
    labelKey: "chat.assistant.suggestions.formal",
    prompt: "پاسخ قبلی‌ات را با لحنی رسمی‌تر بازنویسی کن.",
  },
  {
    labelKey: "chat.assistant.suggestions.simpler",
    prompt: "پاسخ قبلی‌ات را به زبان ساده و قابل‌فهم برای همه توضیح بده.",
  },
  {
    labelKey: "chat.assistant.suggestions.toEnglish",
    prompt: "پاسخ قبلی‌ات را به انگلیسی ترجمه کن.",
  },
] as const;

/** Quick follow-ups: a button at the end of the action row that unfolds the choices beneath it. */
function SuggestionsToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls="answer-suggestions"
      onClick={onToggle}
      className={cn(
        "ms-auto flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium transition-all duration-300 outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
        open ? "bg-primary/14 text-primary" : "text-muted-foreground hover:bg-foreground/6 hover:text-foreground",
      )}
    >
      <ListPlus className="size-3.5" />
      {t("chat.assistant.suggestions.toggle")}
      <ChevronDown className={cn("size-3 transition-transform duration-300", open && "rotate-180")} />
    </button>
  );
}

function SuggestionsPanel({ open, onDone }: { open: boolean; onDone: () => void }) {
  const { t } = useTranslation();
  const busy = useApp((s) => !!s.running);
  return (
    <div
      id="answer-suggestions"
      className={cn(
        "grid transition-[grid-template-rows,opacity] duration-400 ease-out",
        open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
      )}
      inert={!open}
    >
      <div className="overflow-hidden">
        <div className="flex flex-wrap justify-end gap-2 px-0.5 pt-2.5 pb-1">
          {SUGGESTIONS.map((s, i) => (
            <button
              key={s.labelKey}
              type="button"
              disabled={busy}
              onClick={() => {
                onDone();
                void sendFollowUp(s.prompt);
              }}
              style={{ transitionDelay: open ? `${80 + (SUGGESTIONS.length - 1 - i) * 60}ms` : "0ms" }}
              className={cn(
                "glass rounded-full px-3.5 py-1.5 text-xs font-medium text-foreground/80 transition-all duration-300 ease-out outline-none hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-50",
                open ? "translate-y-0 scale-100 opacity-100" : "-translate-y-2 scale-90 opacity-0",
              )}
            >
              {t(s.labelKey)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ─── error inside the answer ─── */
function ErrorNote({
  sessionId,
  msg,
  isLatest,
}: {
  sessionId: string;
  msg: ChatMessage;
  isLatest: boolean;
}) {
  const { t } = useTranslation();
  const busy = useApp((s) => !!s.running);
  return (
    <div className="flex gap-3 rounded-xl border border-destructive/25 bg-destructive/6 p-3.5 text-sm">
      <TriangleAlert className="mt-1 size-4 shrink-0 text-destructive" />
      <div className="min-w-0 flex-1">
        <p className="leading-7 font-medium text-destructive">
          {msg.sttEngine ? (
            t("stt.errorTitle", { engine: t(`stt.engine.short.${msg.sttEngine}`) })
          ) : (
            <Trans i18nKey="chat.assistant.errorTitle" components={{ agy: <bdi dir="ltr" /> }} />
          )}
        </p>
        {msg.error && (
          <p className="mt-1 text-xs leading-6 break-words whitespace-pre-wrap text-muted-foreground select-text" dir="auto">
            {msg.error}
          </p>
        )}
        {isLatest && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Button
              size="xs"
              variant="outline"
              disabled={busy}
              onClick={() => void retryMessage(sessionId, msg.id)}
            >
              <RotateCcw data-icon="inline-start" />
              {t("chat.assistant.tryAgain")}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ─── stopped / canceled ─── */
function StoppedNote({
  sessionId,
  msg,
  isLatest,
  hasContent,
}: {
  sessionId: string;
  msg: ChatMessage;
  isLatest: boolean;
  hasContent: boolean;
}) {
  const { t } = useTranslation();
  const busy = useApp((s) => !!s.running);
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-3 text-sm text-muted-foreground",
        hasContent && "mt-3 border-t border-border/60 pt-3",
      )}
    >
      <span>{msg.error || t("chat.assistant.stoppedDefault")}</span>
      {isLatest && (
        <Button
          size="xs"
          variant="outline"
          disabled={busy}
          onClick={() => void retryMessage(sessionId, msg.id)}
        >
          <RotateCcw data-icon="inline-start" />
          {t("chat.assistant.resend")}
        </Button>
      )}
    </div>
  );
}

/* ─── collapsible CLI details drawer ─── */
function CliMetaItem({ label, value, mono }: { label: string; value?: string | number; mono?: boolean }) {
  const { i18n } = useTranslation();
  const isRtl = isRtlLang(i18n.language);
  return (
    <div className="min-w-0 rounded-lg bg-foreground/4 px-2.5 py-1.5">
      <dt className="text-[0.6875rem] text-muted-foreground">{label}</dt>
      <dd
        className={cn("mt-0.5 truncate text-xs font-medium text-foreground/90 tabular-nums select-text", mono && "font-mono")}
        dir={mono ? "ltr" : undefined}
        style={mono ? { textAlign: isRtl ? "right" : "left" } : undefined}
      >
        {value == null || value === "" ? "—" : typeof value === "number" ? fa(value) : value}
      </dd>
    </div>
  );
}

function CliDetailsDrawer({ msg }: { msg: ChatMessage }) {
  const { t } = useTranslation();
  const steps = msg.steps ?? [];
  const stderr = msg.stderr ?? [];
  const usage = msg.usage;

  return (
    <div className="mt-3 space-y-4 border-t border-border/60 pt-3.5 text-sm">
      {msg.command && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <Terminal className="size-3.5" />
            {t("chat.assistant.cli.executedCommand")}
          </div>
          <code
            dir="ltr"
            className="block rounded-xl bg-muted/80 px-3 py-2.5 text-start font-mono text-xs break-all text-foreground/90 select-text"
          >
            {msg.command}
          </code>
        </div>
      )}

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {msg.conversationId && (
          <CliMetaItem label={t("chat.assistant.cli.conversationId")} value={msg.conversationId} mono />
        )}
        {msg.effort && (
          <CliMetaItem label={t("chat.assistant.cli.thinkingEffort")} value={effortLabel(msg.effort)} />
        )}
        <CliMetaItem label={t("chat.assistant.cli.inputTokens")} value={usage?.input_tokens} />
        <CliMetaItem label={t("chat.assistant.cli.outputTokens")} value={usage?.output_tokens} />
        <CliMetaItem label={t("chat.assistant.cli.thinkingTokens")} value={usage?.thinking_tokens} />
        <CliMetaItem label={t("chat.assistant.cli.totalTokens")} value={usage?.total_tokens} />
      </dl>

      {steps.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <Wrench className="size-3.5" />
            {t("chat.assistant.cli.toolSteps", { n: fa(steps.length) })}
          </div>
          <ol className="space-y-1.5">
            {steps.map((s) => (
              <li
                key={s.index}
                className="flex items-start gap-2 rounded-xl bg-foreground/4 px-3 py-2 text-xs"
              >
                <span
                  className={cn(
                    "mt-1.5 size-1.5 shrink-0 rounded-full",
                    s.state === "DONE" ? "bg-success" : "animate-pulse bg-primary",
                  )}
                />
                <div className="min-w-0 flex-1 select-text" dir="ltr" style={{ textAlign: "left" }}>
                  <span className="font-mono font-medium text-foreground/90">{s.tool ?? s.type}</span>
                  {s.detail && <span className="ms-2 break-all text-muted-foreground">{s.detail}</span>}
                </div>
                {s.duration != null && (
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {t("units.shortSec", { n: fa(s.duration.toFixed(1)) })}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}

      {msg.prompt && (
        <Collapsible>
          <CollapsibleTrigger className="group flex items-center gap-1.5 text-xs font-semibold text-muted-foreground outline-none hover:text-foreground">
            <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" />
            {t("chat.assistant.cli.sentPrompt")}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <pre
              dir="auto"
              className="mt-2 max-h-72 overflow-auto rounded-xl bg-muted/80 p-3 font-sans text-xs leading-6 whitespace-pre-wrap select-text"
            >
              {msg.prompt}
            </pre>
          </CollapsibleContent>
        </Collapsible>
      )}

      <Collapsible defaultOpen={msg.status === "error" && stderr.length > 0}>
        <CollapsibleTrigger className="group flex items-center gap-1.5 text-xs font-semibold text-muted-foreground outline-none hover:text-foreground">
          <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" />
          {t("chat.assistant.cli.stderrLog", {
            lines: t("units.line", { count: stderr.length, n: fa(stderr.length) }),
          })}
        </CollapsibleTrigger>
        <CollapsibleContent>
          <pre
            dir="ltr"
            className="mt-2 max-h-72 overflow-auto rounded-xl bg-zinc-950 p-3 text-start font-mono text-[11px] leading-5 text-zinc-300 select-text"
          >
            {stderr.length ? stderr.join("\n") : "—"}
          </pre>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

export const AssistantMessage = memo(function AssistantMessage({
  sessionId,
  msg,
  isLatest,
}: {
  sessionId: string;
  msg: ChatMessage;
  isLatest: boolean;
}) {
  const { t, i18n } = useTranslation();
  const isRtl = isRtlLang(i18n.language);
  const SendToTaskIcon = isRtl ? CornerDownLeft : CornerDownRight;

  const live = useApp((s) => s.running?.messageId === msg.id);
  const startedAt = useApp((s) => (s.running?.messageId === msg.id ? s.running.startedAt : msg.timestamp));
  const busy = useApp((s) => (isLatest ? !!s.running : false));
  const tasks = useApp((s) => s.tasks);
  const lastExportFormat = useApp((s) => s.settings.lastExportFormat);
  const sendToComposer = useApp((s) => s.sendToComposer);
  const deleteExchange = useApp((s) => s.deleteExchange);

  const docRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const [showDiffView, setShowDiffView] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);

  const hasFree = tasks.some((item) => item.id === FOLLOW_UP_TASK);
  const textTasks = tasks.filter((item) => item.input === "text");

  const status = msg.status ?? "done";
  const hasContent = msg.text.length > 0;
  const waiting = live && !hasContent;
  const streaming = live && hasContent;
  const finished = !live && hasContent;
  const canDiff = !!msg.showDiff && !!msg.sourceText && !!msg.text.trim();
  const diffActive = showDiffView && canDiff;
  const showNextSteps = !live && status === "done" && msg.text.trim().length > 0;
  const showSuggest = SHOW_SUGGESTIONS && hasFree && isLatest && status === "done" && finished;
  const lastTool = msg.steps?.at(-1)?.tool;
  const hasDetailsActivity = (msg.steps?.length ?? 0) > 0 || (msg.stderr?.length ?? 0) > 0;

  const durationSeconds =
    msg.duration ?? (msg.finishedAt ? Math.max(0, (msg.finishedAt - msg.timestamp) / 1000) : 0);

  const taskTitle = taskTitleForMessage(msg.taskId, msg.taskTitle, tasks);

  const metaParts: React.ReactNode[] = [];
  if (taskTitle) metaParts.push(<span key="task">{taskTitle}</span>);
  if (msg.model) {
    metaParts.push(
      <bdi dir="ltr" key="model">
        {msg.model}
      </bdi>,
    );
  }
  if (msg.usage?.total_tokens) {
    metaParts.push(
      <span key="tokens" className="tabular-nums">
        {t("units.token", { count: msg.usage.total_tokens, n: fa(msg.usage.total_tokens) })}
      </span>,
    );
  }

  const copy = async () => {
    try {
      await copyText(msg.text.trim());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      toast.error(t("common.toasts.copyFailed"), { description: String(e) });
    }
  };

  const handleSave = async (format: ExportFormat) => {
    await saveAnswer(format, { msg, el: docRef.current });
  };

  const handleOpenInWord = async () => {
    await openAnswerInWord({ msg, el: docRef.current });
  };

  const saveMainLabel = t("export.saveAs", { format: exportFormatLabel(lastExportFormat) });

  return (
    <article
      id={`assistant-msg-${msg.id}`}
      data-msg-id={msg.id}
      data-answer
      data-title={taskTitle || t("chat.assistant.resultTitle")}
      className="group/answer msg-in"
    >
      <div className="min-w-0 flex-1">
        {metaParts.length > 0 && (
          <div className="mb-1.5 flex h-6 flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {metaParts.map((part, idx) => (
              <span key={idx} className="inline-flex items-center gap-2">
                {idx > 0 && <span className="size-1 rounded-full bg-muted-foreground/40" />}
                {part}
              </span>
            ))}
          </div>
        )}

        <div className="answer-card">
          {waiting && <Thinking tool={lastTool} startedAt={startedAt} progress={msg.sttProgress} />}

          {hasContent && (
            <>
              {diffActive && (
                <Suspense
                  fallback={
                    <div className="py-4 text-center text-xs text-muted-foreground">
                      {t("chat.assistant.loadingDiff")}
                    </div>
                  }
                >
                  <DiffView before={msg.sourceText!} after={msg.text.trim()} />
                </Suspense>
              )}
              <div
                ref={docRef}
                aria-hidden={diffActive || undefined}
                className={cn("doc", streaming && "streaming", diffActive && "hidden")}
              >
                <Suspense
                  fallback={
                    <pre dir="auto" className="font-sans break-words whitespace-pre-wrap">
                      {msg.text}
                    </pre>
                  }
                >
                  <Markdown text={msg.text} />
                </Suspense>
              </div>
            </>
          )}

          {streaming && msg.sttProgress && (
            <div className="mt-2 border-t border-border/60 pt-1">
              <Thinking startedAt={startedAt} progress={msg.sttProgress} />
            </div>
          )}

          {msg.notice && !live && msg.noticeTone === "info" && (
            <div className={cn("flex items-center gap-2 text-sm text-muted-foreground", hasContent && "mt-3")}>
              <MicOff className="size-4 shrink-0 opacity-70" />
              <span dir="auto">{msg.notice}</span>
            </div>
          )}

          {msg.notice && !live && msg.noticeTone !== "info" && (
            <div className="mt-3 flex gap-2 rounded-xl border border-amber-500/30 bg-amber-500/8 py-2 ps-3 pe-1.5 text-xs leading-6 text-foreground/85">
              <TriangleAlert className="mt-1 size-3.5 shrink-0 text-amber-500" />
              <span dir="auto" className="flex-1">
                {msg.notice}
              </span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label={t("chat.assistant.dismissNotice")}
                    onClick={() =>
                      useApp.getState().patchMessage(sessionId, msg.id, () => ({ notice: undefined, noticeTone: undefined }))
                    }
                    className="grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    <X className="size-3.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>{t("chat.assistant.dismissNotice")}</TooltipContent>
              </Tooltip>
            </div>
          )}

          {status === "error" && (
            <div className={cn(hasContent && "mt-3")}>
              <ErrorNote sessionId={sessionId} msg={msg} isLatest={isLatest} />
            </div>
          )}

          {status === "canceled" && !live && (
            <StoppedNote sessionId={sessionId} msg={msg} isLatest={isLatest} hasContent={hasContent} />
          )}

          {streaming && !msg.sttProgress && (
            <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
              <span className="shimmer-text">{t("chat.assistant.writingResponse")}</span>
              <Elapsed startedAt={startedAt} />
            </div>
          )}

          {detailsOpen && <CliDetailsDrawer msg={msg} />}
        </div>

        {finished && (
          <div
            className={cn(
              "mt-1.5 flex flex-wrap items-center gap-0.5 transition-opacity duration-200",
              isLatest || diffActive || detailsOpen
                ? "opacity-100"
                : "opacity-0 group-hover/answer:opacity-100 focus-within:opacity-100",
            )}
          >
            <ActionButton
              label={copied ? t("common.copied") : t("common.copy")}
              shortcut={isLatest ? "Ctrl+Shift+C" : undefined}
              onClick={() => void copy()}
            >
              {copied ? <Check className="text-success" /> : <Copy />}
            </ActionButton>

            <div className="inline-flex h-7 items-center overflow-hidden rounded-lg border border-transparent transition-colors hover:border-border/60 hover:bg-foreground/[0.04]">
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label={saveMainLabel}
                    onClick={() => void handleSave(lastExportFormat)}
                    className="inline-flex h-full items-center justify-center ps-2 pe-1.5 text-muted-foreground transition-colors outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:bg-foreground/8 focus-visible:text-foreground"
                  >
                    <Download className="size-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  {saveMainLabel} {isLatest && <Kbd dir="ltr">Ctrl+S</Kbd>}
                </TooltipContent>
              </Tooltip>
              <span className="h-3.5 w-px bg-border/60" aria-hidden />
              <DropdownMenu>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label={t("export.menuAria")}
                        className="inline-flex h-full items-center justify-center px-1 text-muted-foreground transition-colors outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:bg-foreground/8 focus-visible:text-foreground data-[state=open]:bg-foreground/8 data-[state=open]:text-foreground"
                      >
                        <ChevronDown className="size-3.5" />
                      </button>
                    </DropdownMenuTrigger>
                  </TooltipTrigger>
                  <TooltipContent>{t("export.menuAria")}</TooltipContent>
                </Tooltip>
                <DropdownMenuContent side="top" align="start" sideOffset={6} className="w-56">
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

            {canDiff && (
              <ActionButton
                label={diffActive ? t("chat.assistant.normalView") : t("chat.assistant.compareOriginal")}
                active={diffActive}
                onClick={() => setShowDiffView((v) => !v)}
              >
                <GitCompareArrows />
              </ActionButton>
            )}

            {!msg.sttEngine && (
            <ActionButton
              label={detailsOpen ? t("chat.assistant.closeCliDetails") : t("chat.assistant.cliDetails")}
              active={detailsOpen}
              onClick={() => setDetailsOpen((v) => !v)}
            >
              <span className="relative inline-flex">
                <Terminal className="size-4" />
                {hasDetailsActivity && !detailsOpen && (
                  <span className="absolute -top-0.5 -end-0.5 size-1.5 rounded-full bg-primary" />
                )}
              </span>
            </ActionButton>
            )}

            {isLatest && (
              <ActionButton
                label={t("chat.assistant.regenerate")}
                disabled={busy}
                onClick={() => void retryMessage(sessionId, msg.id)}
              >
                <RefreshCw />
              </ActionButton>
            )}


            {durationSeconds > 0 && (
              <span
                title={formatSeconds(durationSeconds)}
                className="ms-2 text-[0.6875rem] text-muted-foreground/80 tabular-nums"
              >
                {formatShortSeconds(durationSeconds)}
              </span>
            )}

            {showSuggest && (
              <SuggestionsToggle open={suggestOpen} onToggle={() => setSuggestOpen((o) => !o)} />
            )}

            {showNextSteps && <NextStepActions sessionId={sessionId} msg={msg} />}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("chat.assistant.moreOptions")}
                  className="rounded-lg text-muted-foreground hover:text-foreground"
                >
                  <Ellipsis />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" sideOffset={6} className="w-60">
                <DropdownMenuItem onSelect={() => sendToComposer(msg.text.trim())}>
                  <ArrowRightLeft />
                  {t("chat.assistant.sendToInput")}
                </DropdownMenuItem>
                {textTasks.length > 0 && (
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>
                      <SendToTaskIcon />
                      {t("chat.assistant.sendToTask")}
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="w-52">
                      {textTasks.map((item) => (
                        <DropdownMenuItem
                          key={item.id}
                          onSelect={() => sendToComposer(msg.text.trim(), item.id)}
                        >
                          <TaskIcon icon={item.icon} id={item.id} className="size-4" />
                          <span className="truncate">{taskText(item, "name")}</span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => deleteExchange(sessionId, msg.id)}
                >
                  <Trash2 />
                  {t("chat.assistant.deleteExchange")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}

        {!live && !hasContent && (status === "error" || status === "canceled") && (
          <div className="mt-1.5 flex items-center gap-0.5">
            {!msg.sttEngine && (
            <ActionButton
              label={detailsOpen ? t("chat.assistant.closeCliDetails") : t("chat.assistant.cliDetails")}
              active={detailsOpen}
              onClick={() => setDetailsOpen((v) => !v)}
            >
              <span className="relative inline-flex">
                <Terminal className="size-4" />
                {hasDetailsActivity && !detailsOpen && (
                  <span className="absolute -top-0.5 -end-0.5 size-1.5 rounded-full bg-primary" />
                )}
              </span>
            </ActionButton>
            )}
            <ActionButton
              label={t("chat.assistant.deleteExchange")}
              onClick={() => deleteExchange(sessionId, msg.id)}
            >
              <Trash2 />
            </ActionButton>
          </div>
        )}

        {showSuggest && <SuggestionsPanel open={suggestOpen} onDone={() => setSuggestOpen(false)} />}
      </div>
    </article>
  );
});
