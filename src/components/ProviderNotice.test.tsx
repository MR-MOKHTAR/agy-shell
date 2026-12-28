import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { Composer } from "@/components/Composer";
import { SettingsPage } from "@/components/settings/SettingsPage";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { runFromComposer, retryMessage } from "@/lib/agy";
import { agyQuotaIssue } from "@/lib/agyReadiness";
import { useApp, updateSttSettings } from "@/lib/store";
import { DEFAULT_STT_SETTINGS } from "@/lib/stt/catalog";
import { keyIssue, setupAction } from "@/lib/stt/setup";
import { useSttUsage } from "@/lib/stt/usage";
import { renderUi } from "@/test/render";

const file = { name: "speech.wav", path: "/speech.wav", ext: "wav", size: 3000 };
const info = { version: "1" };
const bucket = { id: "gemini", name: "Gemini", description: "", window: "5h", remaining_fraction: 0 };

beforeEach(() => {
  useApp.setState({
    taskId: "transcribe", settingsOpen: false, setupTarget: null, text: "note", file, activeSessionId: null, sessions: [],
  });
  useApp.getState().updateSettings({ stt: { ...DEFAULT_STT_SETTINGS } });
  useAgyStatus.setState({ checking: false, info, signedIn: true, apiKeyMode: false, quota: null, setupDialogKind: null });
});

describe("Provider setup", () => {
  it.each(["gemini", "groq", "cohere"] as const)("opens the %s key input and keeps the draft on a refused send", async (engine) => {
    updateSttSettings({ engine });
    const view = renderUi(<Composer />);
    const add = await screen.findByRole("button", { name: "Add API key" });
    await act(() => runFromComposer());
    expect(useApp.getState()).toMatchObject({ text: "note", file, sessions: [] });
    fireEvent.click(add);
    expect(useApp.getState().settingsTab).toBe("stt");
    view.rerender(<SettingsPage />);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByPlaceholderText("API key")));
    expect(document.getElementById("provider-" + engine)?.getAttribute("aria-checked")).toBe("true");
  });

  it("can manage a different provider without changing the default", async () => {
    setupAction("cohere", "rejected").onClick();
    renderUi(<SettingsPage />);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByPlaceholderText("API key")));
    expect(screen.getByRole("button", { name: "Configure Cohere" }).getAttribute("aria-expanded")).toBe("true");
    expect(useApp.getState().settings.stt.engine).toBe("agy");
  });

  it("keeps the previous response when retry lacks a key", async () => {
    updateSttSettings({ engine: "gemini" });
    const session = {
      id: "chat", createdAt: 1, updatedAt: 2, taskId: "transcribe", title: "audio",
      messages: [
        { id: "u", role: "user" as const, text: "note", file, timestamp: 1 },
        { id: "a", role: "assistant" as const, text: "previous", timestamp: 2 },
      ],
    };
    useApp.setState({ activeSessionId: "chat", sessions: [session] });
    await retryMessage("chat", "a");
    expect(useApp.getState().sessions).toEqual([session]);
  });

  it("distinguishes all rejected, spent, and usable keys without mixing providers", () => {
    const stt = DEFAULT_STT_SETTINGS;
    const key = { id: "one", hint: "", label: "", addedAt: 0 };
    const keys = { gemini: [key], groq: [], cohere: [] };
    const usage = { ...useSttUsage.getState(), invalid: { one: "invalid" } };
    expect(keyIssue("gemini", keys, stt, usage)).toBe("rejected");
    expect(keyIssue("groq", keys, stt, usage)).toBe("no_keys");
    keys.gemini.push({ ...key, id: "two" });
    expect(keyIssue("gemini", keys, stt, usage)).toBeNull();
    const spent = { [`two|${stt.geminiModel}`]: true as const };
    expect(keyIssue("gemini", keys, stt, { ...usage, spent })).toBe("quota");
    expect(keyIssue("gemini", keys, stt, { ...usage, spent, day: "yesterday" })).toBeNull();
  });

  it("offers installation, then sign-in, without starting an unconfigured turn", async () => {
    useAgyStatus.setState({ info: { error: "not_found: agy" }, signedIn: null });
    renderUi(<Composer />);
    fireEvent.click(screen.getByRole("button", { name: /Install agy/ }));
    expect(useAgyStatus.getState().setupDialogKind).toBe("install");
    act(() => useAgyStatus.setState({ info, signedIn: false }));
    fireEvent.click(screen.getByRole("button", { name: "Connect account" }));
    expect(useAgyStatus.getState().setupDialogKind).toBe("login");
    await act(() => runFromComposer());
    expect(useApp.getState()).toMatchObject({ text: "note", file, sessions: [] });
  });

  it("uses the matching group and the latest exhausted reset, ignoring stale API-key quota", () => {
    const g1 = { name: "Gemini", description: "", buckets: [
      { ...bucket, reset_time: "2030-05-01T00:00:00Z" },
      { ...bucket, reset_time: "2030-05-04T00:00:00Z" },
    ] };
    const g2 = { name: "Claude", description: "", buckets: [{ ...bucket, id: "3p", remaining_fraction: 1 }] };
    const status = { quota: { groups: [g1, g2] }, apiKeyMode: false };
    const model = { displayFamily: "Gemini" };
    expect(agyQuotaIssue(status, model)).toMatchObject({ kind: "exhausted", alternative: true, reset: "2030-05-04T00:00:00.000Z" });
    expect(agyQuotaIssue(status, { displayFamily: "Claude" })).toBeNull();
    expect(agyQuotaIssue({ ...status, apiKeyMode: true }, model)).toBeNull();
    expect(agyQuotaIssue({ ...status, quotaError: "timeout" }, model)?.kind).toBe("unverified");
  });
});
