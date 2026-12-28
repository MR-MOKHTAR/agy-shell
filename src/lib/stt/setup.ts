import { create } from "zustand";
import i18n from "@/i18n";
import { useApp } from "../store";
import { listKeys, type KeyList, type LocalCatalog } from "./api";
import { geminiModel, LOCAL_MODEL_LABELS, type SttEngine, type SttSettings } from "./catalog";
import { needsLocalEngine, pickLocalModel } from "./local";
import { pacificDay, useSttUsage } from "./usage";

// Only metadata is shared. An earlier read must not overwrite keys just edited in Settings.
let request = 0;
export const useKeyList = create<{ keys: KeyList | null; failed: boolean }>(() => ({ keys: null, failed: false }));

export async function refreshKeys() {
  const id = ++request;
  try {
    const keys = await listKeys();
    if (id === request) useKeyList.setState({ keys, failed: false });
    return keys;
  } catch {
    if (id === request) useKeyList.setState({ keys: null, failed: true });
    return null;
  }
}

export type SetupTarget = {
  provider: SttEngine;
  section: "keys" | "models" | "engines" | "providers" | "options";
};
export type SttMissing = "no_keys" | "rejected" | "engine_missing" | "model_missing" | "unsupported" | "quota" | "unavailable";

export function localIssue(catalog: LocalCatalog | null, stt: SttSettings): SttMissing | null {
  if (!catalog) return null;
  if (!catalog.supported) return "unsupported";
  const model = pickLocalModel(catalog, stt);
  if (!model) return "model_missing";
  return needsLocalEngine(model) && !catalog.engines.some((e) => e.installed) ? "engine_missing" : null;
}

export function keyIssue(
  provider: keyof KeyList, keys: KeyList | null, stt: SttSettings, usage = useSttUsage.getState(),
): SttMissing | null {
  if (!keys) return null;
  if (!keys[provider].length) return "no_keys";
  const valid = keys[provider].filter((key) => !usage.invalid[key.id]);
  if (!valid.length) return "rejected";
  const model = geminiModel(stt.geminiModel);
  if (provider === "gemini" && model && usage.day === pacificDay() && valid.every(({ id }) => {
    const pair = `${id}|${model.id}`;
    return usage.spent[pair] || (model.dailyLimit > 0 && (usage.counts[pair] ?? 0) >= model.dailyLimit);
  })) return "quota";
  return null;
}

export function setupAction(provider: SttEngine, issue: SttMissing | null) {
  const section = issue === "unsupported" ? "providers"
    : issue === "engine_missing" ? "engines"
    : issue === "model_missing" ? "models"
    : issue === "no_keys" || issue === "rejected" ? "keys"
    : "options";
  const label = issue ? i18n.t(`readiness.actions.${issue}`) : i18n.t("stt.picker.settings");
  return { label, onClick: () => useApp.getState().openSettings("stt", null, { provider, section }) };
}

export function setupMessage(provider: SttEngine, issue: SttMissing, stt: SttSettings) {
  const name = i18n.t(`stt.engine.short.${provider}`);
  if (issue === "model_missing" && stt.localModelPinned && LOCAL_MODEL_LABELS[stt.localModel]) {
    return i18n.t("readiness.selectedModel", { model: LOCAL_MODEL_LABELS[stt.localModel] });
  }
  return i18n.t(`readiness.messages.${issue}`, { name });
}

export function issueForError(code?: string): SttMissing | null {
  switch (code) {
    case "no_keys": return "no_keys";
    case "keys_rejected":
    case "no_usable_keys": return "rejected";
    case "quota_exhausted": return "quota";
    case "engine_start_failed":
    case "engine_unknown":
    case "engine_missing": return "engine_missing";
    case "model_unknown":
    case "model_missing": return "model_missing";
    case "local_unsupported": return "unsupported";
    default: return null;
  }
}
