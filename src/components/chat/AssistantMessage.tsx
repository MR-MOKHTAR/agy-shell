import {
  ChevronDown,
  ListPlus,
  MicOff,
  RotateCcw,
  Terminal,
  Trash2,
  TriangleAlert,
  Wrench,
  X,
} from "lucide-react";
import { lazy, memo, Suspense, useEffect, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { Chip } from "@/components/app/Chip";
import { IconButton } from "@/components/app/IconButton";
import { MessageAction } from "@/components/app/MessageAction";
import { effortLabel } from "@/components/ModelPicker";
import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { getCachedModels, retryMessage, sendFollowUp } from "@/lib/agy";
import { deleteExchangeWithUndo } from "@/lib/chatActions";
import { fa, formatSeconds, formatShortSeconds } from "@/lib/rtl";
import { diffSourceText } from "@/lib/sessions";
import { useApp, type ChatMessage, activeRun, runIn, runOfMessage } from "@/lib/store";
import { issueForError, setupAction } from "@/lib/stt/setup";
import type { SttProgress } from "@/lib/stt/types";
import { FOLLOW_UP_TASK, taskTitleForMessage } from "@/lib/tasks";
import { cn } from "@/lib/utils";
import { ErrorDetails } from "@/components/app/ErrorDetails";
import { AnswerActions } from "@/components/chat/AnswerActions";
import { SttProgressText } from "@/components/chat/SttProgressText";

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
function Thinking({ tool, startedAt, progress }: { tool?: string; startedAt: number; progress?: SttProgress }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-3 py-2 text-sm" role="status">
      <span className="thinking-dots" aria-hidden>
        <i />
        <i />
        <i />
      </span>
      {progress ? (
        <bdi className="shimmer-text font-medium">
          <SttProgressText p={progress} />
        </bdi>
      ) : tool ? (
        <span className="flex items-center gap-2 font-medium">
          <span className="shimmer-text">{t("chat.assistant.usingToolPrefix")}</span>
          <code
            dir="ltr"
            className="inline-flex h-5 items-center rounded-md bg-muted px-2 font-mono text-xs text-primary"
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

/** Quick follow-ups: a button under the action row that unfolds the choices beneath it. */
function SuggestionsToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const { t } = useTranslation();
  return (
    <Chip
      aria-expanded={open}
      aria-controls="answer-suggestions"
      onClick={onToggle}
    >
      <ListPlus />
      {t("chat.assistant.suggestions.toggle")}
      <ChevronDown className={cn("size-3 transition-transform duration-200", open && "rotate-180")} />
    </Chip>
  );
}

function SuggestionsPanel({ open, onDone }: { open: boolean; onDone: () => void }) {
  const { t } = useTranslation();
  const busy = useApp((s) => !!activeRun(s));
  return (
    <div
      id="answer-suggestions"
      className="expand-rows"
      data-open={open}
      inert={!open}
    >
      <div className="overflow-hidden">
        <div className="flex flex-wrap justify-end gap-2 pt-2 pb-1">
          {SUGGESTIONS.map((s) => (
            <Button
              key={s.labelKey}
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => {
                onDone();
                void sendFollowUp(s.prompt);
              }}
            >
              {t(s.labelKey)}
            </Button>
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
  const busy = useApp((s) => !!runIn(s, sessionId));
  const issue = issueForError(msg.sttErrorCode);
  const action = msg.sttEngine && issue && setupAction(msg.sttEngine, issue);
  return (
    <div className="flex gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-card text-sm">
      <TriangleAlert className="mt-1 size-4 shrink-0 text-destructive" />
      <div className="min-w-0 flex-1">
        <p className="leading-7 font-medium text-destructive">
          {msg.sttEngine ? (
            t("stt.errorTitle", { engine: t(`stt.engine.short.${msg.sttEngine}`) })
          ) : (
            <Trans i18nKey="chat.assistant.errorTitle" components={{ agy: <bdi dir="ltr" /> }} />
          )}
        </p>
        {msg.error && <ErrorDetails error={msg.error} className="mt-1 leading-6 text-muted-foreground select-text" />}
        {isLatest && (
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void retryMessage(sessionId, msg.id)}
            >
              <RotateCcw data-icon="inline-start" />
              {t("chat.assistant.tryAgain")}
            </Button>
            {action && (
              <Button size="sm" variant="outline" onClick={action.onClick}>{action.label}</Button>
            )}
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
  const busy = useApp((s) => !!runIn(s, sessionId));
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-3 text-sm text-muted-foreground",
        hasContent && "mt-3 border-t border-border pt-3",
      )}
    >
      <span>{msg.error || t("chat.assistant.stoppedDefault")}</span>
      {isLatest && (
        <Button
          size="sm"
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
  const shown = value == null || value === "" ? "—" : typeof value === "number" ? fa(value) : value;
  return (
    <div className="min-w-0 rounded-lg bg-muted p-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd
        className={cn("mt-1 truncate text-xs font-medium text-foreground tabular-nums select-text", mono && "font-mono")}
      >
        {/* An id reads left to right but sits at the start of the cell in either direction. */}
        {mono ? <bdi dir="ltr">{shown}</bdi> : shown}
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
    <div className="mt-3 space-y-4 border-t border-border pt-4 text-sm">
      {msg.command && (
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <Terminal className="size-4" />
            {t("chat.assistant.cli.executedCommand")}
          </div>
          <code
            dir="ltr"
            className="block rounded-lg bg-muted/80 px-3 py-2 text-start font-mono text-xs break-all text-foreground select-text"
          >
            {msg.command}
          </code>
        </div>
      )}

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {msg.conversationId && (
          <CliMetaItem label={t("chat.assistant.cli.conversationId")} value={msg.conversationId} mono />
        )}
        {msg.model && <CliMetaItem label={t("chat.assistant.cli.model")} value={msg.model} mono />}
        {msg.effort && (
          <CliMetaItem label={t("chat.assistant.cli.thinkingEffort")} value={effortLabel(msg.effort)} />
        )}
        <CliMetaItem label={t("chat.assistant.cli.inputTokens")} value={usage?.input_tokens} />
        <CliMetaItem label={t("chat.assistant.cli.outputTokens")} value={usage?.output_tokens} />
        <CliMetaItem label={t("chat.assistant.cli.thinkingTokens")} value={usage?.thinking_tokens} />
        <CliMetaItem label={t("chat.assistant.cli.totalTokens")} value={usage?.total_tokens} />
      </dl>

      {steps.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <Wrench className="size-4" />
            {t("chat.assistant.cli.toolSteps", { n: fa(steps.length) })}
          </div>
          <ol className="space-y-2">
            {steps.map((s) => (
              <li
                key={s.index}
                className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2 text-xs"
              >
                <span
                  className={cn(
                    "mt-1 size-2 shrink-0 rounded-full",
                    s.state === "DONE" ? "bg-success" : "animate-pulse bg-primary",
                  )}
                />
                <div className="min-w-0 flex-1 text-start select-text" dir="ltr">
                  <span className="font-mono font-medium text-foreground">{s.tool ?? s.type}</span>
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
          <CollapsibleTrigger className="group flex items-center gap-2 text-xs font-semibold text-muted-foreground outline-none hover:text-foreground">
            <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180" />
            {t("chat.assistant.cli.sentPrompt")}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <pre
              dir="auto"
              className="mt-2 max-h-72 overflow-auto rounded-lg bg-muted/80 p-3 font-sans text-xs leading-6 whitespace-pre-wrap select-text"
            >
              {msg.prompt}
            </pre>
          </CollapsibleContent>
        </Collapsible>
      )}

      <Collapsible defaultOpen={msg.status === "error" && stderr.length > 0}>
        <CollapsibleTrigger className="group flex items-center gap-2 text-xs font-semibold text-muted-foreground outline-none hover:text-foreground">
          <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180" />
          {t("chat.assistant.cli.stderrLog", {
            lines: t("units.line", { count: stderr.length, n: fa(stderr.length) }),
          })}
        </CollapsibleTrigger>
        <CollapsibleContent>
          <pre
            dir="ltr"
            className="mt-2 max-h-72 overflow-auto rounded-lg border border-border bg-muted p-3 text-start font-mono text-xs text-foreground select-text"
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
  const { t } = useTranslation();
  const live = useApp((s) => !!runOfMessage(s, msg.id));
  // Words a live transcript may still change: drawn muted after the finished text.
  const interim = live && msg.sttProgress?.stage === "live" ? msg.sttProgress.interim : undefined;
  const startedAt = useApp((s) => runOfMessage(s, msg.id)?.startedAt ?? msg.timestamp);
  const busy = useApp((s) => (isLatest ? !!runIn(s, sessionId) : false));
  const tasks = useApp((s) => s.tasks);
  const models = useAgyStatus((s) => s.models);
  const diffSource = useApp((s) =>
    msg.showDiff ? diffSourceText(s.sessions.find((x) => x.id === sessionId)?.messages ?? [], msg) : undefined,
  );

  const docRef = useRef<HTMLDivElement>(null);
  const [showDiffView, setShowDiffView] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);

  const hasFree = tasks.some((item) => item.id === FOLLOW_UP_TASK);

  const status = msg.status ?? "done";
  const hasContent = msg.text.length > 0;
  const waiting = live && !hasContent;
  const streaming = live && hasContent;
  const finished = !live && hasContent;
  const canDiff = !!msg.showDiff && !!diffSource && !!msg.text.trim();
  const diffActive = showDiffView && canDiff;
  const showSuggest = SHOW_SUGGESTIONS && hasFree && isLatest && status === "done" && finished;
  const lastTool = msg.steps?.at(-1)?.tool;
  const hasDetailsActivity = (msg.steps?.length ?? 0) > 0 || (msg.stderr?.length ?? 0) > 0;

  const durationSeconds =
    msg.duration ?? (msg.finishedAt ? Math.max(0, (msg.finishedAt - msg.timestamp) / 1000) : 0);

  const taskTitle = taskTitleForMessage(msg.taskId, msg.taskTitle, tasks);

  const metaParts: React.ReactNode[] = [];
  if (taskTitle) metaParts.push(<span key="task">{taskTitle}</span>);
  if (msg.model) {
    // agy answers carry the CLI slug; show its readable name (the slug stays in the CLI drawer).
    const label = msg.sttEngine
      ? msg.model
      : ((models.length ? models : getCachedModels()).find((m) => m.slug === msg.model)?.label ?? msg.model);
    metaParts.push(
      <bdi dir="ltr" key="model">
        {label}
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

  if (finished && durationSeconds > 0) {
    metaParts.push(
      <Tooltip key="duration">
        <TooltipTrigger asChild>
          <span className="tabular-nums">{formatShortSeconds(durationSeconds)}</span>
        </TooltipTrigger>
        <TooltipContent side="top">{formatSeconds(durationSeconds)}</TooltipContent>
      </Tooltip>,
    );
  }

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
          <div className="mb-2 flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            {metaParts.map((part, idx) => (
              <span key={idx} className="inline-flex min-w-0 items-center gap-2 wrap-anywhere">
                {idx > 0 && <span className="size-1 rounded-full bg-muted-foreground/40" />}
                {part}
              </span>
            ))}
          </div>
        )}

        <div className="rounded-lg border border-border bg-card p-card">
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
                  <DiffView before={diffSource!} after={msg.text.trim()} />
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

          {interim && (
            <p dir="auto" className={cn("break-words whitespace-pre-wrap text-muted-foreground", hasContent && "mt-1")}>
              {interim}
            </p>
          )}

          {streaming && msg.sttProgress && (
            <div className="mt-2 border-t border-border pt-1">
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
            <Alert variant="warning" className="mt-3">
              <TriangleAlert />
              <AlertDescription dir="auto">
                {msg.notice}
                {msg.noticeRetry && isLatest && (
                  <div className="mt-2">
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => void retryMessage(sessionId, msg.id)}>
                      <RotateCcw data-icon="inline-start" />
                      {t("stt.retryWhole")}
                    </Button>
                  </div>
                )}
              </AlertDescription>
              <AlertAction>
                <IconButton
                  size="icon-sm"
                  label={t("chat.assistant.dismissNotice")}
                  onClick={() =>
                    useApp
                      .getState()
                      .patchMessage(sessionId, msg.id, () => ({ notice: undefined, noticeTone: undefined, noticeRetry: undefined }))
                  }
                >
                  <X />
                </IconButton>
              </AlertAction>
            </Alert>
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
          <AnswerActions
            sessionId={sessionId}
            msg={msg}
            isLatest={isLatest}
            diff={canDiff ? { on: diffActive, toggle: () => setShowDiffView((v) => !v) } : undefined}
            details={msg.sttEngine ? undefined : { on: detailsOpen, toggle: () => setDetailsOpen((v) => !v) }}
            getDoc={() => docRef.current}
          />
        )}

        {!live && !hasContent && (status === "error" || status === "canceled") && (
          <div className="mt-2 flex items-center gap-1">
            {!msg.sttEngine && (
            <MessageAction
              label={detailsOpen ? t("chat.assistant.closeCliDetails") : t("chat.assistant.cliDetails")}
              active={detailsOpen}
              onClick={() => setDetailsOpen((v) => !v)}
            >
              <span className="relative inline-flex">
                <Terminal className="size-4" />
                {hasDetailsActivity && !detailsOpen && (
                  <span className="absolute -top-1 -end-1 size-2 rounded-full bg-primary" />
                )}
              </span>
            </MessageAction>
            )}
            <MessageAction
              label={t("chat.assistant.deleteExchange")}
              onClick={() => void deleteExchangeWithUndo(sessionId, msg.id)}
            >
              <Trash2 />
            </MessageAction>
          </div>
        )}

        {showSuggest && (
          <>
            <SuggestionsToggle open={suggestOpen} onToggle={() => setSuggestOpen((o) => !o)} />
            <SuggestionsPanel open={suggestOpen} onDone={() => setSuggestOpen(false)} />
          </>
        )}
      </div>
    </article>
  );
});
