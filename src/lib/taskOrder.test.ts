import { describe, expect, it } from "vitest";
import { DEFAULT_TASKS, type TaskPreset, withBuiltinTasks } from "./tasks";

describe("task order", () => {
  it("puts transcription first", () => {
    expect(DEFAULT_TASKS.map((t) => t.id)).toEqual(["transcribe", "correct", "translate", "summarize", "free"]);
  });

  it("puts a saved list in the built-in order, with the user's own tasks after", () => {
    const byId = (id: string) => DEFAULT_TASKS.find((t) => t.id === id)!;
    const mine: TaskPreset = { ...byId("free"), id: "mine", name: "Mine", builtin: false };
    // The order saved by older versions, with a custom task in the middle.
    const saved = [byId("correct"), mine, byId("transcribe"), byId("translate"), byId("summarize"), byId("free")];
    expect(withBuiltinTasks(saved).map((t) => t.id)).toEqual([
      "transcribe",
      "correct",
      "translate",
      "summarize",
      "free",
      "mine",
    ]);
  });
});
