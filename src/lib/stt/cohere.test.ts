import { describe, expect, it } from "vitest";

import { COHERE_MODELS, DEFAULT_STT_SETTINGS, normalizeSttSettings, STT_ENGINES } from "./catalog";
import { cohereErrorText, cohereText } from "./cohere";

describe("cohere", () => {
  it("is an engine with Transcribe 2 as the default model", () => {
    expect(STT_ENGINES).toContain("cohere");
    expect(COHERE_MODELS.map((m) => m.id)).toEqual(["cohere-transcribe-2.0", "cohere-transcribe-2.0-nano"]);
    expect(DEFAULT_STT_SETTINGS.cohereModel).toBe("cohere-transcribe-2.0");
  });

  it("keeps stored choices only when they are valid", () => {
    const s = normalizeSttSettings({ engine: "cohere", cohereModel: "nope", cohereLanguage: "fa" as never });
    expect(s.engine).toBe("cohere");
    expect(s.cohereModel).toBe("cohere-transcribe-2.0");
    expect(s.cohereLanguage).toBe("auto");
    expect(normalizeSttSettings({ cohereLanguage: "ar" }).cohereLanguage).toBe("ar");
  });

  it("reads the answer and error bodies", () => {
    expect(cohereText('{"text":" hello "}')).toBe("hello");
    expect(cohereText("not json")).toBe("");
    expect(cohereErrorText('{"message":"invalid api token"}')).toBe("invalid api token");
    expect(cohereErrorText("plain")).toBe("plain");
  });
});
