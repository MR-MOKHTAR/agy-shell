import { act, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { Composer } from "@/components/Composer";
import { INPUT_ID, useApp } from "@/lib/store";
import { renderUi } from "@/test/render";

const box = () => document.getElementById(INPUT_ID) as HTMLTextAreaElement;
const multiline = () => box().closest("[data-multiline]") !== null;
const type = (text: string) => act(() => useApp.getState().setText(text));

describe("Composer", () => {
  beforeEach(() => {
    useApp.setState({ text: "", file: null, pastes: [], runs: {} });
  });

  it("is one row until the text has more than one line", () => {
    renderUi(<Composer />);
    expect(multiline()).toBe(false);
    type("one line");
    expect(multiline()).toBe(false);
    type("one\ntwo");
    expect(multiline()).toBe(true);
    type("one");
    expect(multiline()).toBe(false);
  });

  it("grows when the text no longer fits beside the buttons", () => {
    renderUi(<Composer />);
    // jsdom has no layout: 40 letters fit in the row, each further 40 add a line.
    Object.defineProperty(box(), "clientHeight", { configurable: true, get: () => 32 });
    Object.defineProperty(box(), "scrollHeight", {
      configurable: true,
      get: () => 8 + 24 * Math.max(1, Math.ceil(box().value.length / 40)),
    });
    type("a".repeat(40));
    expect(multiline()).toBe(false);
    type("a".repeat(41));
    expect(multiline()).toBe(true);
    expect(box().style.height).toBe("56px");
  });

  it("keeps the same text box when its layout changes, so typing goes on", () => {
    renderUi(<Composer />);
    const before = box();
    before.focus();
    type("one\ntwo");
    expect(box()).toBe(before);
    expect(document.activeElement).toBe(before);
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
  });
});
