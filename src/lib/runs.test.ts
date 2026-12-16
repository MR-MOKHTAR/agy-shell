import { beforeEach, describe, expect, it } from "vitest";
import { activeRun, anyRun, runIn, runOfMessage, useApp } from "./store";

describe("runs by chat", () => {
  beforeEach(() => useApp.setState({ runs: {}, activeSessionId: null }));

  it("keeps one run per chat, side by side", () => {
    const st = useApp.getState();
    st.startRun({ runId: "r1", sessionId: "a", messageId: "a2", startedAt: 1 });
    st.startRun({ runId: "r2", sessionId: "b", messageId: "b2", startedAt: 2 });
    const s = useApp.getState();
    expect(anyRun(s)).toBe(true);
    expect(runIn(s, "a")?.runId).toBe("r1");
    expect(runIn(s, "b")?.runId).toBe("r2");
    expect(runOfMessage(s, "b2")?.sessionId).toBe("b");
  });

  it("only the open chat's run makes the composer busy", () => {
    useApp.getState().startRun({ runId: "r1", sessionId: "a", messageId: "a2", startedAt: 1 });
    expect(activeRun(useApp.getState())).toBeUndefined();
    useApp.setState({ activeSessionId: "b" });
    expect(activeRun(useApp.getState())).toBeUndefined();
    useApp.setState({ activeSessionId: "a" });
    expect(activeRun(useApp.getState())?.runId).toBe("r1");
  });

  it("ending a run leaves the others, and an old run id does not end a newer run", () => {
    const st = useApp.getState();
    st.startRun({ runId: "r1", sessionId: "a", messageId: "a2", startedAt: 1 });
    st.startRun({ runId: "r2", sessionId: "b", messageId: "b2", startedAt: 2 });
    st.endRun("r1");
    expect(runIn(useApp.getState(), "a")).toBeUndefined();
    expect(runIn(useApp.getState(), "b")?.runId).toBe("r2");
    st.startRun({ runId: "r3", sessionId: "b", messageId: "b4", startedAt: 3 });
    st.endRun("r2");
    expect(runIn(useApp.getState(), "b")?.runId).toBe("r3");
    st.endRun("r3");
    expect(anyRun(useApp.getState())).toBe(false);
  });
});
