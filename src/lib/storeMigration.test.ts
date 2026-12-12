import { beforeEach, describe, expect, it } from "vitest";

import { useApp } from "@/lib/store";

const KEY = "agyshell-v2";

describe("loading older saved settings", () => {
  beforeEach(() => localStorage.clear());

  it("drops the removed palette theme and keeps the rest", async () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        version: 5,
        state: { settings: { background: "dracula", backgroundMotion: true, theme: "dark", batchConcurrency: 3 } },
      }),
    );
    await useApp.persist.rehydrate();
    const settings = useApp.getState().settings as unknown as Record<string, unknown>;
    expect(settings.theme).toBe("dark");
    expect(settings).not.toHaveProperty("background");
    expect(settings).not.toHaveProperty("backgroundMotion");
    expect(settings).not.toHaveProperty("batchConcurrency");
  });

  it("loads current settings that still carry an old background value", async () => {
    localStorage.setItem(KEY, JSON.stringify({ version: 8, state: { settings: { background: "nord", theme: "light" } } }));
    await useApp.persist.rehydrate();
    const settings = useApp.getState().settings as unknown as Record<string, unknown>;
    expect(settings.theme).toBe("light");
    expect(settings).not.toHaveProperty("background");
  });
});
