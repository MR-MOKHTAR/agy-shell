import { ArrowDown, MessageCircle } from "lucide-react";
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";

import { AgySetupCard } from "@/components/AgySetupCard";
import { AssistantMessage } from "@/components/chat/AssistantMessage";
import { formatQuickActionLabel, UserMessage } from "@/components/chat/UserMessage";
import { Composer } from "@/components/Composer";
import { LiveSessionView } from "@/components/LiveSessionView";
import { Logo } from "@/components/TaskIcon";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { useStickToBottom } from "@/hooks/useStickToBottom";
import i18n, { isRtlLang } from "@/i18n";
import { inTauri } from "@/lib/agy";
import { fa } from "@/lib/rtl";
import { focusInput, useActiveSession, useApp, type ChatMessage } from "@/lib/store";
import { FOLLOW_UP_TASK, taskText } from "@/lib/tasks";
import { cn } from "@/lib/utils";

const INITIAL_VISIBLE_MESSAGES = 24;
const LOAD_MORE_MESSAGES = 24;

function dayKey(ts: number): string {
  return new Date(ts).toDateString();
}

function dateLocale(lang: string): string {
  if (lang.startsWith("en")) return "en-US";
  if (lang.startsWith("ar")) return "ar";
  return "fa-IR";
}

function dayLabel(ts: number, lang: string): string {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return i18n.t("sidebar.timeGroups.today");
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return i18n.t("sidebar.timeGroups.yesterday");
  try {
    return new Intl.DateTimeFormat(dateLocale(lang), {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(d);
  } catch {
    return d.toLocaleDateString();
  }
}

const DaySeparator = memo(function DaySeparator({ ts }: { ts: number }) {
  const { i18n: i18nInst } = useTranslation();
  return (
    <div className="flex items-center gap-3" role="separator">
      <span className="h-px flex-1 bg-border/40" aria-hidden />
      <span className="text-[0.625rem] text-muted-foreground/70">{dayLabel(ts, i18nInst.language)}</span>
      <span className="h-px flex-1 bg-border/40" aria-hidden />
    </div>
  );
});

/** While typing a follow-up under a task with its own template, offer switching to the free task. */
function FollowUpHint() {
  const { t } = useTranslation();
  const task = useApp((s) => s.tasks.find((item) => item.id === s.taskId));
  const hasFree = useApp((s) => s.tasks.some((item) => item.id === FOLLOW_UP_TASK));
  const typing = useApp((s) => s.text.trim().length > 0);
  const selectTask = useApp((s) => s.selectTask);

  if (!task || !hasFree || task.id === FOLLOW_UP_TASK || !typing) return null;

  return (
    <div className="mb-2 flex items-center justify-center gap-1.5 text-xs text-muted-foreground animate-in fade-in-0 duration-300">
      <span>{t("chat.followUpHint.sendingWithTask", { task: taskText(task, "name") })}</span>
      <button
        type="button"
        onClick={() => {
          selectTask(FOLLOW_UP_TASK);
          focusInput();
        }}
        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium text-primary outline-none hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <MessageCircle className="size-3.5" />
        {t("chat.followUpHint.switchToFree")}
      </button>
    </div>
  );
}

const Messages = memo(function Messages({
  sessionId,
  messages,
  onJumpToMessage,
}: {
  sessionId: string;
  messages: ChatMessage[];
  onJumpToMessage: (msgId: string) => void;
}) {
  return messages.map((m, i) => {
    // No date line above the first message: only a change of day is marked, and quietly.
    const newDay = i > 0 && dayKey(m.timestamp) !== dayKey(messages[i - 1].timestamp);
    return (
      <Fragment key={m.id}>
        {newDay && <DaySeparator ts={m.timestamp} />}
        {m.role === "user" ? (
          <UserMessage sessionId={sessionId} msg={m} onJumpToMessage={onJumpToMessage} />
        ) : (
          <AssistantMessage sessionId={sessionId} msg={m} isLatest={i === messages.length - 1} />
        )}
      </Fragment>
    );
  });
});

function OlderMessagesBanner({
  hiddenCount,
  step,
  scrollRef,
  onLoadMore,
}: {
  hiddenCount: number;
  step: number;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  onLoadMore: () => void;
}) {
  const { t } = useTranslation();
  const sentinelRef = useRef<HTMLDivElement>(null);
  const onLoadMoreRef = useRef(onLoadMore);
  onLoadMoreRef.current = onLoadMore;

  useEffect(() => {
    const root = scrollRef.current;
    const target = sentinelRef.current;
    if (!root || !target) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && root.scrollTop <= 180) {
          onLoadMoreRef.current();
        }
      },
      { root, threshold: 0.1 },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [scrollRef, hiddenCount]);

  const nextBatch = Math.min(step, hiddenCount);
  return (
    <div ref={sentinelRef} className="flex items-center justify-center pb-1">
      <button
        type="button"
        onClick={onLoadMore}
        className="glass rounded-full px-3.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
      >
        {t("chat.olderMessages", { count: nextBatch, batch: fa(nextBatch), total: fa(hiddenCount) })}
      </button>
    </div>
  );
}

function userMsgPreview(msg: ChatMessage, index: number): string {
  if (msg.quickAction) {
    return formatQuickActionLabel(msg.quickAction.kind, msg.language);
  }
  const raw = (msg.text ?? "").replace(/\s+/g, " ").trim();
  if (raw) {
    return raw.length > 52 ? `${raw.slice(0, 52)}…` : raw;
  }
  if (msg.file) {
    return i18n.t("chat.nav.messageWithFile", { n: fa(index + 1), file: msg.file.name });
  }
  return i18n.t("chat.nav.messageNumber", { n: fa(index + 1) });
}

const UserMessagesNav = memo(function UserMessagesNav({
  userMessages,
  scrollRef,
  onJumpTo,
}: {
  userMessages: { msg: ChatMessage; absoluteIndex: number }[];
  scrollRef: React.RefObject<HTMLDivElement | null>;
  onJumpTo: (msgId: string, absoluteIndex: number) => void;
}) {
  const { t, i18n: i18nInst } = useTranslation();
  const isRtl = isRtlLang(i18nInst.language);
  const [activeId, setActiveId] = useState<string | null>(
    userMessages[userMessages.length - 1]?.msg.id ?? null,
  );

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || userMessages.length === 0) return;

    let raf = 0;
    const updateActive = () => {
      const nodes = el.querySelectorAll<HTMLElement>("[data-user-msg-id]");
      if (nodes.length === 0) return;

      const containerRect = el.getBoundingClientRect();
      const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      if (atBottom) {
        const lastNode = nodes[nodes.length - 1];
        const id = lastNode?.getAttribute("data-user-msg-id");
        if (id) setActiveId(id);
        return;
      }

      const threshold = containerRect.top + containerRect.height * 0.35;
      let pickedId = nodes[0]?.getAttribute("data-user-msg-id") ?? null;
      for (const node of nodes) {
        const rect = node.getBoundingClientRect();
        if (rect.top <= threshold) {
          pickedId = node.getAttribute("data-user-msg-id");
        } else {
          break;
        }
      }
      if (pickedId) setActiveId(pickedId);
    };

    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(updateActive);
    };

    updateActive();
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("scroll", onScroll);
    };
  }, [scrollRef, userMessages]);

  if (userMessages.length === 0) return null;

  return (
    <nav
      aria-label={t("chat.nav.ariaLabel")}
      className="pointer-events-none absolute inset-y-4 end-2.5 z-20 flex flex-col items-center justify-center"
    >
      <div className="pointer-events-auto flex max-h-full flex-col items-center gap-1 overflow-y-auto rounded-full px-1.5 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {userMessages.map(({ msg, absoluteIndex }, idx) => {
          const isActive = activeId === msg.id || (!activeId && idx === userMessages.length - 1);
          const label = userMsgPreview(msg, idx);
          return (
            <Tooltip key={msg.id}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={t("chat.nav.jumpToAria", { n: fa(idx + 1), label })}
                  aria-current={isActive ? "true" : undefined}
                  onClick={() => {
                    setActiveId(msg.id);
                    onJumpTo(msg.id, absoluteIndex);
                  }}
                  className="group/dot flex size-4 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <span
                    className={cn(
                      "rounded-full transition-all duration-200",
                      isActive
                        ? "size-2 bg-foreground/75 shadow-[0_0_6px_color-mix(in_oklch,var(--foreground)_35%,transparent)]"
                        : "size-1.5 bg-muted-foreground/35 group-hover/dot:scale-125 group-hover/dot:bg-muted-foreground/70",
                    )}
                  />
                </button>
              </TooltipTrigger>
              <TooltipContent
                side={isRtl ? "right" : "left"}
                sideOffset={6}
                className="max-w-64 truncate text-xs"
                dir="auto"
              >
                <span className="me-1.5 opacity-65 tabular-nums">{fa(idx + 1)}.</span>
                {label}
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>
    </nav>
  );
});

function ComposerDock({
  atBottom,
  scrollToBottom,
}: {
  atBottom: boolean;
  scrollToBottom: (smooth?: boolean) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="relative shrink-0 px-4 pt-2 pb-3">
      <div className="mx-auto w-full max-w-3xl">
        {!atBottom && (
          <button
            type="button"
            aria-label={t("chat.nav.scrollToBottomAria")}
            onClick={() => scrollToBottom()}
            className="glass-strong absolute bottom-full left-1/2 z-10 mb-3 grid size-9 -translate-x-1/2 place-items-center rounded-full text-foreground/80 shadow-lg transition-transform outline-none hover:scale-105 focus-visible:ring-3 focus-visible:ring-ring/40 animate-in fade-in-0 zoom-in-90"
          >
            <ArrowDown className="size-4" />
          </button>
        )}
        <FollowUpHint />
        <Composer />
      </div>
    </div>
  );
}

function EmptyChatSetupNotice() {
  const checking = useAgyStatus((s) => s.checking);
  const info = useAgyStatus((s) => s.info);
  const signedIn = useAgyStatus((s) => s.signedIn);

  if (checking || !info) return null;
  const ok = !!info.version && !info.error;
  if (!ok) {
    return inTauri ? <AgySetupCard mode="install" variant="chat" /> : null;
  }
  if (signedIn === false) {
    return <AgySetupCard mode="login" variant="chat" />;
  }
  return null;
}

/** The answer being written live from the microphone in the open chat, if there is one. */
function useLiveMicMessage(): ChatMessage | null {
  return useApp((s) => {
    const r = s.running;
    if (!r || r.sessionId !== s.activeSessionId) return null;
    const m = s.sessions.find((x) => x.id === r.sessionId)?.messages.find((x) => x.id === r.messageId);
    return m?.sttProgress?.stage === "live" && m.sttProgress.mic ? m : null;
  });
}

export function ChatView() {
  const session = useActiveSession();
  const liveMic = useLiveMicMessage();
  const messages = session?.messages ?? [];
  const last = messages[messages.length - 1];
  const growth =
    (last?.text?.length ?? 0) * 8 +
    (last?.steps?.length ?? 0) * 4 +
    ["running", "done", "error", "canceled"].indexOf(last?.status ?? "");

  const { scrollRef, contentRef, atBottom, scrollToBottom } = useStickToBottom(
    session?.id,
    messages.length,
    growth,
  );

  const [windowState, setWindowState] = useState<{ sessionId?: string; count: number; visible: number }>({
    sessionId: session?.id,
    count: messages.length,
    visible: INITIAL_VISIBLE_MESSAGES,
  });

  let visibleCount = windowState.visible;
  if (windowState.sessionId !== session?.id) {
    visibleCount = INITIAL_VISIBLE_MESSAGES;
    setWindowState({
      sessionId: session?.id,
      count: messages.length,
      visible: INITIAL_VISIBLE_MESSAGES,
    });
  } else if (windowState.count !== messages.length) {
    const delta = messages.length - windowState.count;
    const nextVisible =
      windowState.count === 0
        ? INITIAL_VISIBLE_MESSAGES
        : delta > 0
          ? windowState.visible + delta
          : Math.min(windowState.visible, Math.max(INITIAL_VISIBLE_MESSAGES, messages.length));
    visibleCount = nextVisible;
    setWindowState({
      sessionId: session?.id,
      count: messages.length,
      visible: nextVisible,
    });
  }

  const startIndex = Math.max(0, messages.length - visibleCount);
  const visibleMessages = useMemo(
    () => (startIndex > 0 ? messages.slice(startIndex) : messages),
    [messages, startIndex],
  );
  const hiddenCount = startIndex;

  const scrollAdjustRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);
  const pendingJumpIdRef = useRef<string | null>(null);

  const userMessages = useMemo(
    () =>
      messages.reduce<{ msg: ChatMessage; absoluteIndex: number }[]>((acc, m, idx) => {
        if (m.role === "user") acc.push({ msg: m, absoluteIndex: idx });
        return acc;
      }, []),
    [messages],
  );

  const scrollToMessage = useCallback(
    (msgId: string) => {
      const container = scrollRef.current;
      if (!container) return false;
      const target = container.querySelector<HTMLElement>(`[data-msg-id="${CSS.escape(msgId)}"]`);
      if (!target) return false;
      target.scrollIntoView({ behavior: "smooth", block: "start" });
      target.animate(
        [{ transform: "scale(1)" }, { transform: "scale(1.012)" }, { transform: "scale(1)" }],
        { duration: 360, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
      );
      return true;
    },
    [scrollRef],
  );

  const jumpToMessage = useCallback(
    (msgId: string, absoluteIndex?: number) => {
      if (scrollToMessage(msgId)) return;
      const idx = absoluteIndex ?? messages.findIndex((m) => m.id === msgId);
      if (idx < 0) return;
      const neededVisible = Math.max(INITIAL_VISIBLE_MESSAGES, messages.length - idx + 2);
      pendingJumpIdRef.current = msgId;
      setWindowState((cur) => ({
        ...cur,
        visible: Math.min(messages.length, Math.max(cur.visible, neededVisible)),
      }));
    },
    [messages, scrollToMessage],
  );

  const loadOlderMessages = useCallback(() => {
    const el = scrollRef.current;
    if (el) {
      scrollAdjustRef.current = { scrollHeight: el.scrollHeight, scrollTop: el.scrollTop };
    }
    setWindowState((cur) => ({
      ...cur,
      visible: Math.min(messages.length, cur.visible + LOAD_MORE_MESSAGES),
    }));
  }, [messages.length, scrollRef]);

  useLayoutEffect(() => {
    const jumpId = pendingJumpIdRef.current;
    if (jumpId) {
      pendingJumpIdRef.current = null;
      scrollAdjustRef.current = null;
      scrollToMessage(jumpId);
      return;
    }
    const adj = scrollAdjustRef.current;
    const el = scrollRef.current;
    if (!adj || !el) return;
    scrollAdjustRef.current = null;
    const delta = el.scrollHeight - adj.scrollHeight;
    if (delta > 0) {
      el.scrollTop = adj.scrollTop + delta;
    }
  }, [visibleMessages, scrollRef, scrollToMessage]);

  if (!session || !messages.length) {
    return (
      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[52rem] flex-1 flex-col justify-center gap-7 px-4 py-8">
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="relative">
              <div className="logo-glow pointer-events-none absolute -inset-3 rounded-3xl" aria-hidden />
              <Logo className="relative size-12 rounded-2xl" />
            </div>
            <div className="space-y-1">
              <h1 className="text-xl font-bold tracking-tight text-foreground" dir="ltr">
                AgyShell
              </h1>
              <p className="max-w-md text-xs leading-6 text-muted-foreground sm:text-sm">
                <Trans i18nKey="chat.welcomeSubtitle" components={{ cli: <bdi dir="ltr" /> }} />
              </p>
            </div>
          </div>
          <EmptyChatSetupNotice />
          <Composer large />
        </div>
      </main>
    );
  }

  return (
    <>
      {/* While a recording is written live, only that work is shown. The chat stays mounted
          underneath so its scroll position and state survive. */}
      {liveMic && <LiveSessionView msg={liveMic} />}
    <main className={cn("flex min-h-0 flex-1 flex-col", liveMic && "hidden")}>
      <div className="relative flex min-h-0 flex-1">
        <div
          ref={scrollRef}
          data-scroll-area
          className="chat-scroll min-h-0 flex-1 overflow-y-auto px-4"
        >
          {/* same column as the composer below: padding outside the max width */}
          <div ref={contentRef} className="mx-auto flex w-full max-w-3xl flex-col gap-6 pt-6 pb-10">
            {hiddenCount > 0 && (
              <OlderMessagesBanner
                hiddenCount={hiddenCount}
                step={LOAD_MORE_MESSAGES}
                scrollRef={scrollRef}
                onLoadMore={loadOlderMessages}
              />
            )}
            <Messages sessionId={session.id} messages={visibleMessages} onJumpToMessage={jumpToMessage} />
          </div>
        </div>
        <UserMessagesNav userMessages={userMessages} scrollRef={scrollRef} onJumpTo={jumpToMessage} />
      </div>

      <ComposerDock atBottom={atBottom} scrollToBottom={scrollToBottom} />
    </main>
    </>
  );
}
