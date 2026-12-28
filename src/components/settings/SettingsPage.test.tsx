import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { SettingsPage } from "@/components/settings/SettingsPage";
import { useApp } from "@/lib/store";
import { DEFAULT_STT_SETTINGS } from "@/lib/stt/catalog";
import { renderUi } from "@/test/render";

describe("Settings sections", () => {
  beforeEach(() => {
    useApp.setState({ settingsOpen: true, settingsTab: "model" });
    useApp.getState().updateSettings({ model: "", stt: { ...DEFAULT_STT_SETTINGS } });
  });

  it("keeps direct links to transcription and agy in the models section", () => {
    renderUi(<SettingsPage />);
    const section = screen.getByRole("button", { name: "Models & providers" });
    for (const [id, name] of [["stt", "Transcription"], ["agy", "agy connection"], ["model", "Text & chat"]] as const) {
      act(() => useApp.getState().openSettings(id));
      expect(section.getAttribute("aria-current")).toBe("page");
      expect(screen.getByRole("tab", { name }).getAttribute("aria-selected")).toBe("true");
    }
  });

  it("edits a custom model in place and restores it on return", () => {
    renderUi(<SettingsPage />);
    fireEvent.click(screen.getByRole("button", { name: "Enter a model ID" }));
    fireEvent.change(screen.getByLabelText("Enter a model ID"), { target: { value: "custom-text-model" } });
    expect(useApp.getState().settings.model).toBe("custom-text-model");
    fireEvent.click(screen.getByRole("button", { name: "Recording" }));
    expect(screen.getByRole("heading", { name: "Recording" }).classList.contains("sr-only")).toBe(true);
    expect(screen.queryByText("Microphone and save folder")).toBeNull();
    expect(screen.queryByRole("radiogroup")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Models & providers" }));
    expect(screen.getByDisplayValue("custom-text-model")).toBeTruthy();
  });

  it("separates browsing provider settings from picking the default and isolates key drafts", () => {
    useApp.getState().openSettings("stt");
    renderUi(<SettingsPage />);
    expect(screen.getByRole("radio", { name: "agy" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByPlaceholderText("API key")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Configure Gemini" }));
    fireEvent.change(screen.getByPlaceholderText("API key"), { target: { value: "unsaved" } });
    fireEvent.click(screen.getByRole("button", { name: "Configure Groq" }));
    expect((screen.getByPlaceholderText("API key") as HTMLInputElement).value).toBe("");
    expect(useApp.getState().settings.stt.engine).toBe("agy");
    fireEvent.click(screen.getByRole("radio", { name: "Gemini" }));
    expect(useApp.getState().settings.stt.engine).toBe("gemini");
    expect(screen.getByRole("button", { name: "Configure Gemini" }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getAllByRole("radio")).toHaveLength(5);
  });
});
