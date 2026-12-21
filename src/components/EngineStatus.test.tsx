import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { EngineStatus } from "@/components/EngineStatus";
import { useAgyStatus } from "@/hooks/use-agy-status";
import { updateSttSettings, useApp } from "@/lib/store";
import { renderUi } from "@/test/render";

const textTask = () => useApp.getState().tasks.find((t) => t.input !== "audio")!.id;
const audioTask = () => useApp.getState().tasks.find((t) => t.input === "audio" && !t.autoCorrect)!.id;

describe("header engine status", () => {
  beforeEach(() => {
    useApp.setState({ settingsOpen: false, settingsTab: "appearance", runs: {} });
    updateSttSettings({ engine: "agy" });
    useAgyStatus.setState({
      info: { version: "1.0" },
      checking: false,
      signedIn: true,
      quota: null,
      quotaLoading: false,
      quotaError: undefined,
    });
  });

  it("shows one agy chip for a text task, and its card opens agy's settings", () => {
    useApp.setState({ taskId: textTask() });
    useAgyStatus.setState({ info: { version: null, error: "not_found" } });
    renderUi(<EngineStatus />);

    const chip = screen.getByRole("button", { name: "agy status and quota" });
    expect(chip.textContent).toContain("not connected");
    fireEvent.click(chip);
    fireEvent.click(screen.getByRole("button", { name: "agy settings" }));
    expect(useApp.getState().settingsOpen).toBe(true);
    expect(useApp.getState().settingsTab).toBe("agy");
  });

  it("keeps the agy chip for an audio task sent to agy", () => {
    useApp.setState({ taskId: audioTask() });
    renderUi(<EngineStatus />);
    expect(screen.getByRole("button", { name: "agy status and quota" })).toBeTruthy();
  });

  it("shows the chosen engine's status instead of agy's for an audio task sent elsewhere", () => {
    useApp.setState({ taskId: audioTask() });
    updateSttSettings({ engine: "groq" });
    renderUi(<EngineStatus />);

    expect(screen.queryByRole("button", { name: "agy status and quota" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Groq engine status" }));
    fireEvent.click(screen.getByRole("button", { name: "Speech-to-text settings" }));
    expect(useApp.getState().settingsTab).toBe("stt");
  });
});
