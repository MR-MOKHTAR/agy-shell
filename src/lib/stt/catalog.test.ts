import { describe, expect, it } from "vitest";

import { cleanVocabulary, LIVE_LANGUAGE_CODES, LIVE_LANGUAGES, normalizeSttSettings } from "./catalog";

describe("words to recognise", () => {
  it("trims, drops empties and repeats, and keeps the first spelling", () => {
    expect(cleanVocabulary(["  Najaf ", "", "najaf", "اصول", 3, "Kifayah"])).toEqual(["Najaf", "اصول", "Kifayah"]);
  });

  it("keeps at most 1,000", () => {
    expect(cleanVocabulary(Array.from({ length: 1_200 }, (_, i) => `w${i}`))).toHaveLength(1_000);
  });

  it("is cleaned when settings load", () => {
    expect(normalizeSttSettings({ liveVocabulary: [" a ", "A", "b"] }).liveVocabulary).toEqual(["a", "b"]);
    expect(normalizeSttSettings({ liveVocabulary: "a" as never }).liveVocabulary).toEqual([]);
    expect(normalizeSttSettings({}).liveVocabulary).toEqual([]);
  });
});

describe("live languages", () => {
  it("offers Persian + Arabic with both hints and keeps stored choices", () => {
    expect(LIVE_LANGUAGE_CODES.fa_ar).toEqual(["fa-IR", "ar-EG"]);
    for (const l of ["auto", "fa", "ar", "en"] as const) expect(normalizeSttSettings({ liveLanguage: l }).liveLanguage).toBe(l);
    expect(normalizeSttSettings({ liveLanguage: "xx" as never }).liveLanguage).toBe("auto");
    expect(LIVE_LANGUAGES).toContain("fa_ar");
  });
});
