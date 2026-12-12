import { describe, expect, it } from "vitest";

import { diffSourceText, evictSessions, slimSessionsForStorage } from "./sessions";
import type { ChatMessage, ChatSession } from "./store";

function session(id: string, updatedAt: number, extra: Partial<ChatSession> = {}): ChatSession {
  return { id, title: id, taskId: "t", createdAt: updatedAt, updatedAt, messages: [], ...extra };
}

function answer(id: string, at: number): ChatMessage {
  return { id, role: "assistant", text: "a", timestamp: at, prompt: "p", stderr: ["e"], steps: [] };
}

describe("evictSessions", () => {
  it("removes the sessions changed longest ago", () => {
    const list = [session("new", 5), session("old", 1), session("mid", 3)];
    expect(evictSessions(list, 2).map((s) => s.id)).toEqual(["new", "mid"]);
  });

  it("never removes pinned or protected sessions", () => {
    const list = [session("a", 5), session("pinned", 1, { pinned: true }), session("running", 2), session("b", 3)];
    expect(evictSessions(list, 2, ["running"]).map((s) => s.id)).toEqual(["pinned", "running"]);
  });

  it("keeps the list as it is when nothing can go", () => {
    const list = [session("a", 1, { pinned: true }), session("b", 2, { pinned: true })];
    expect(evictSessions(list, 1)).toBe(list);
  });

  it("does nothing under the limit", () => {
    const list = [session("a", 1)];
    expect(evictSessions(list, 5)).toBe(list);
  });
});

describe("slimSessionsForStorage", () => {
  it("keeps CLI details only on the newest answers", () => {
    const sessions = [
      session("s1", 1, { messages: [answer("a1", 1), answer("a2", 2)] }),
      session("s2", 2, { messages: [answer("a3", 3)] }),
    ];
    const slim = slimSessionsForStorage(sessions, 2);
    const byId = Object.fromEntries(slim.flatMap((s) => s.messages).map((m) => [m.id, m]));
    expect(byId.a1.prompt).toBeUndefined();
    expect(byId.a1.stderr).toBeUndefined();
    expect(byId.a1.steps).toBeUndefined();
    expect(byId.a2.prompt).toBe("p");
    expect(byId.a3.prompt).toBe("p");
    expect(slim[1]).toBe(sessions[1]);
  });

  it("returns the same list when there are few answers", () => {
    const sessions = [session("s1", 1, { messages: [answer("a1", 1)] })];
    expect(slimSessionsForStorage(sessions, 20)).toBe(sessions);
  });
});

describe("diffSourceText", () => {
  const user: ChatMessage = { id: "u", role: "user", text: "before", timestamp: 1 };
  const reply: ChatMessage = { id: "r", role: "assistant", text: "after", timestamp: 2, showDiff: true };

  it("uses the user message right before the answer", () => {
    expect(diffSourceText([user, reply], reply)).toBe("before");
  });

  it("prefers a saved sourceText from older answers", () => {
    const old = { ...reply, sourceText: "saved" };
    expect(diffSourceText([user, old], old)).toBe("saved");
  });

  it("has nothing to compare without a user message before it", () => {
    expect(diffSourceText([reply], reply)).toBeUndefined();
  });
});
