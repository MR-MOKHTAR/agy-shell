import type { ChatMessage, ChatSession } from "./store";

/** How many of the newest answers keep their CLI details (prompt, stderr, steps) on disk. */
export const DETAILED_ANSWERS_KEPT = 20;

/**
 * Drops the bulky CLI details (sent prompt, stderr log, tool steps) from every answer except
 * the newest `keep` ones, so saved chats stay small. Sessions and messages that need no change
 * keep their identity.
 */
export function slimSessionsForStorage(sessions: ChatSession[], keep = DETAILED_ANSWERS_KEPT): ChatSession[] {
  const answers: { id: string; at: number }[] = [];
  for (const sess of sessions) {
    for (const m of sess.messages) {
      if (m.role === "assistant") answers.push({ id: m.id, at: m.finishedAt ?? m.timestamp });
    }
  }
  if (answers.length <= keep) return sessions;
  answers.sort((a, b) => b.at - a.at);
  const detailed = new Set(answers.slice(0, keep).map((a) => a.id));

  return sessions.map((sess) => {
    let changed = false;
    const messages = sess.messages.map((m) => {
      if (m.role !== "assistant" || detailed.has(m.id)) return m;
      if (m.prompt === undefined && m.stderr === undefined && m.steps === undefined) return m;
      changed = true;
      const { prompt: _p, stderr: _e, steps: _s, ...rest } = m;
      void _p;
      void _e;
      void _s;
      return rest;
    });
    return changed ? { ...sess, messages } : sess;
  });
}

/**
 * Keeps the list at `max` sessions by removing the ones changed longest ago. Pinned sessions
 * and the ids in `protectedIds` (such as a chat whose answer is still running) are never removed,
 * even if that leaves the list over `max`. The order of the kept sessions doesn't change.
 */
export function evictSessions(
  sessions: ChatSession[],
  max: number,
  protectedIds: Iterable<string | null | undefined> = [],
): ChatSession[] {
  const overflow = sessions.length - max;
  if (overflow <= 0) return sessions;
  const keep = new Set(protectedIds);
  const candidates = sessions
    .filter((s) => !s.pinned && !keep.has(s.id))
    .sort((a, b) => a.updatedAt - b.updatedAt)
    .slice(0, overflow);
  if (candidates.length === 0) return sessions;
  const drop = new Set(candidates.map((s) => s.id));
  return sessions.filter((s) => !drop.has(s.id));
}

/**
 * The text an answer is compared against in the diff view. Older answers saved it as
 * `sourceText`; newer ones take it from the user message right before them.
 */
export function diffSourceText(messages: ChatMessage[], msg: ChatMessage): string | undefined {
  if (msg.sourceText) return msg.sourceText;
  const idx = messages.findIndex((m) => m.id === msg.id);
  if (idx <= 0) return undefined;
  const prev = messages[idx - 1];
  return prev.role === "user" && prev.text.trim() ? prev.text : undefined;
}
