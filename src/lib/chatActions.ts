import { toast } from "sonner";
import i18n from "@/i18n";
import { cancelActiveRun } from "./agy";
import { useApp } from "./store";

/** How long the Undo button stays on the toast after a delete, in ms. */
export const UNDO_WINDOW_MS = 6000;

/** How long to wait for a canceled run to finish before deleting anyway, in ms. */
const CANCEL_WAIT_MS = 3000;

/** Resolves once no run writes into `sessionId` any more, or after `timeout`. */
function waitForRunToEnd(sessionId: string, timeout = CANCEL_WAIT_MS): Promise<void> {
  if (useApp.getState().running?.sessionId !== sessionId) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      unsubscribe();
      resolve();
    };
    const timer = setTimeout(done, timeout);
    const unsubscribe = useApp.subscribe((s) => {
      if (s.running?.sessionId !== sessionId) done();
    });
  });
}

/** Stops the answer being written in `sessionId`, if there is one, and waits for it to end. */
async function stopRunIn(sessionId: string, messageIds?: ReadonlySet<string>) {
  const running = useApp.getState().running;
  if (!running || running.sessionId !== sessionId) return;
  if (messageIds && !messageIds.has(running.messageId)) return;
  await cancelActiveRun();
  await waitForRunToEnd(sessionId);
}

/**
 * Deletes a chat. An answer still being written in it is stopped first. A toast offers Undo
 * for a few seconds, which puts the chat back where it was in the list.
 */
export async function deleteChatWithUndo(sessionId: string) {
  await stopRunIn(sessionId);
  const st = useApp.getState();
  const index = st.sessions.findIndex((x) => x.id === sessionId);
  if (index < 0) return;
  const session = st.sessions[index];
  const wasActive = st.activeSessionId === sessionId;
  st.deleteSession(sessionId);
  toast(i18n.t("chat.deletedToast"), {
    id: `delete-chat-${sessionId}`,
    description: session.title,
    duration: UNDO_WINDOW_MS,
    action: {
      label: i18n.t("common.undo"),
      onClick: () => useApp.getState().restoreSession(session, index, wasActive),
    },
  });
}

/**
 * Deletes an answer and the request right before it. If that leaves the chat empty, the whole
 * chat goes, as with {@link deleteChatWithUndo}. Undo puts the messages back in place.
 */
export async function deleteExchangeWithUndo(sessionId: string, assistantMsgId: string) {
  const before = useApp.getState().sessions.find((x) => x.id === sessionId);
  if (!before) return;
  const idx = before.messages.findIndex((m) => m.id === assistantMsgId);
  if (idx < 0) return;
  const start = idx > 0 && before.messages[idx - 1].role === "user" ? idx - 1 : idx;
  const ids = new Set(before.messages.slice(start, idx + 1).map((m) => m.id));
  if (ids.size === before.messages.length) {
    await deleteChatWithUndo(sessionId);
    return;
  }

  await stopRunIn(sessionId, ids);
  const st = useApp.getState();
  const sessIndex = st.sessions.findIndex((x) => x.id === sessionId);
  const sess = st.sessions[sessIndex];
  if (!sess) return;
  const removed = sess.messages.filter((m) => ids.has(m.id));
  const at = sess.messages.findIndex((m) => ids.has(m.id));
  if (removed.length === 0 || at < 0) return;
  st.deleteExchange(sessionId, assistantMsgId);
  toast(i18n.t("chat.exchangeDeletedToast"), {
    id: `delete-exchange-${assistantMsgId}`,
    duration: UNDO_WINDOW_MS,
    action: {
      label: i18n.t("common.undo"),
      onClick: () => {
        const app = useApp.getState();
        if (app.sessions.some((x) => x.id === sessionId)) {
          app.restoreMessages(sessionId, removed, at);
        } else {
          // The exchange was the last thing left in the chat, so the chat went with it.
          app.restoreSession(sess, sessIndex, true);
        }
      },
    },
  });
}
