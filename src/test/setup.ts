import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// Tests read English strings.
localStorage.setItem("agyshell-v2", JSON.stringify({ state: { settings: { uiLanguage: "en" } }, version: 8 }));
await import("@/i18n");

afterEach(() => {
  cleanup();
});

// jsdom lacks these browser APIs that Radix and the app's hooks use.
if (!window.matchMedia) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

Element.prototype.scrollIntoView ??= function scrollIntoView() {};
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
