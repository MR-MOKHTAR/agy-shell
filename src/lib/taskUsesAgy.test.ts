import { describe, expect, it } from "vitest";

import { taskUsesAgy } from "./tasks";

describe("taskUsesAgy", () => {
  it("text tasks always need agy", () => {
    expect(taskUsesAgy({ input: "text" }, "gemini")).toBe(true);
  });

  it("audio tasks need agy only with the agy engine or automatic correction", () => {
    expect(taskUsesAgy({ input: "audio" }, "agy")).toBe(true);
    expect(taskUsesAgy({ input: "audio" }, "gemini")).toBe(false);
    expect(taskUsesAgy({ input: "audio" }, "groq")).toBe(false);
    expect(taskUsesAgy({ input: "audio" }, "cohere")).toBe(false);
    expect(taskUsesAgy({ input: "audio" }, "local")).toBe(false);
    expect(taskUsesAgy({ input: "audio", autoCorrect: true }, "gemini")).toBe(true);
  });

  it("assumes agy when there is no task", () => {
    expect(taskUsesAgy(undefined, "gemini")).toBe(true);
  });
});
