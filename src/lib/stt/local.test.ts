import { describe, expect, it } from "vitest";

import type { LocalCatalog, LocalModelInfo } from "./api";
import { DEFAULT_STT_SETTINGS, LOCAL_MODEL_LABELS } from "./catalog";
import { needsLocalEngine, pickLocalModel } from "./local";
import { localIssue } from "./setup";

const model = (id: string, family: string, installed: boolean): LocalModelInfo => ({
  id,
  family,
  file: id,
  sizeBytes: 1,
  installed,
  recommended: false,
  languages: [],
});

const catalog = (models: LocalModelInfo[]): LocalCatalog => ({
  supported: true,
  version: "1",
  engines: [],
  models,
  hasNvidia: false,
  cuda: { gpus: [], minComputeCap: 6, missingLibs: null },
  folder: "",
});

describe("local model choice", () => {
  const settings = { ...DEFAULT_STT_SETTINGS, localModel: "whisper-turbo-q5" };

  it("keeps the chosen model when it is installed, else takes the first installed one", () => {
    const tiny = model("tinyasr-fa", "tinyasr", true);
    expect(pickLocalModel(catalog([tiny, model("whisper-turbo-q5", "whisper", true)]), settings)?.id).toBe("whisper-turbo-q5");
    expect(pickLocalModel(catalog([model("whisper-turbo-q5", "whisper", false), tiny]), settings)?.id).toBe("tinyasr-fa");
    expect(pickLocalModel(catalog([model("whisper-turbo-q5", "whisper", false)]), settings)).toBeNull();
  });

  it("asks for an engine download for every model but TinyASR", () => {
    expect(needsLocalEngine({ family: "tinyasr" })).toBe(false);
    expect(needsLocalEngine({ family: "whisper" })).toBe(true);
    expect(needsLocalEngine({ family: "cohere" })).toBe(true);
  });

  it("names the TinyASR models", () => {
    for (const id of ["tinyasr-fa", "tinyasr-ar", "tinyasr-en-fa"]) expect(LOCAL_MODEL_LABELS[id]).toContain("TinyASR");
  });
});

describe("offline setup guidance", () => {
  it("asks for the selected download before any engine and never silently changes a pinned choice", () => {
    const settings = { ...DEFAULT_STT_SETTINGS, localModel: "tinyasr-fa", localModelPinned: true };
    const data = catalog([model("whisper", "whisper", true), model("tinyasr-fa", "tinyasr", false)]);
    expect(pickLocalModel(data, settings)).toBeNull();
    expect(localIssue(data, settings)).toBe("model_missing");
    data.models[1].installed = true;
    expect(localIssue(data, settings)).toBeNull();
    expect(localIssue(data, { ...settings, localModel: "whisper" })).toBe("engine_missing");
    expect(localIssue({ ...data, supported: false }, settings)).toBe("unsupported");
  });
});
