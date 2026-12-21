import { describe, expect, it } from "vitest";

import { PASTE_MIN_CHARS, PASTE_MIN_LINES, isLongText, joinComposerText, pasteTitle } from "./pastes";

describe("isLongText", () => {
  it("keeps short text in the box", () => {
    expect(isLongText("hello")).toBe(false);
    expect(isLongText("a".repeat(PASTE_MIN_CHARS - 1))).toBe(false);
  });

  it("turns long or many-line text into a card", () => {
    expect(isLongText("a".repeat(PASTE_MIN_CHARS))).toBe(true);
    expect(isLongText(Array.from({ length: PASTE_MIN_LINES }, () => "x").join("\n"))).toBe(true);
  });

  it("does not count spaces and blank lines at the ends", () => {
    expect(isLongText(`\n\n\n${"a".repeat(10)}\n\n\n${" ".repeat(PASTE_MIN_CHARS)}`)).toBe(false);
  });
});

describe("joinComposerText", () => {
  it("sends the box's text as it is when there are no cards", () => {
    expect(joinComposerText([], "  typed  ")).toBe("  typed  ");
  });

  it("puts the cards first, then the typed text, with an empty line between", () => {
    const pastes = [
      { id: "1", text: " first " },
      { id: "2", text: "second" },
    ];
    expect(joinComposerText(pastes, "note")).toBe("first\n\nsecond\n\nnote");
    expect(joinComposerText(pastes, "  ")).toBe("first\n\nsecond");
  });

  it("leaves out an emptied card", () => {
    expect(joinComposerText([{ id: "1", text: "  " }], "note")).toBe("note");
  });
});

describe("pasteTitle", () => {
  it("is the first line that has text", () => {
    expect(pasteTitle("\n  بسم الله  \nsecond")).toBe("بسم الله");
    expect(pasteTitle("   ")).toBe("");
  });
});
