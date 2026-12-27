import { useEffect, useState } from "react";

import { useApp } from "@/lib/store";
import { listKeys, sttAvailable, type KeyList } from "@/lib/stt/api";
import type { SttEngine } from "@/lib/stt/catalog";
import { needsLocalEngine, pickLocalModel } from "@/lib/stt/local";
import { useLocalStt } from "@/lib/stt/localStore";

export type SttMissing = "no_keys" | "engine_missing" | "model_missing" | "unsupported";

/**
 * The saved keys and the local catalog, and what each speech-to-text engine still needs
 * before it can run (null when it can). Read again whenever `refresh` changes and after
 * Settings closes, since Settings may have just added a key or downloaded a model.
 */
export function useSttSetup(refresh: unknown = null): {
  keys: KeyList | null;
  missing: Record<SttEngine, SttMissing | null>;
} {
  const catalog = useLocalStt((s) => s.catalog);
  const settingsOpen = useApp((s) => s.settingsOpen);
  const stt = useApp((s) => s.settings.stt);
  const [keys, setKeys] = useState<KeyList | null>(null);
  useEffect(() => {
    if (!sttAvailable) return;
    void listKeys()
      .then(setKeys)
      .catch(() => setKeys(null));
    void useLocalStt.getState().refresh();
  }, [refresh, settingsOpen]);
  const localModel = catalog && pickLocalModel(catalog, stt);
  const local: SttMissing | null = !catalog
    ? null
    : !catalog.supported
      ? "unsupported"
      : !catalog.engines.some((e) => e.installed) && (!localModel || needsLocalEngine(localModel))
        ? "engine_missing"
        : !localModel
          ? "model_missing"
          : null;
  return {
    keys,
    missing: {
      agy: null,
      gemini: keys && !keys.gemini.length ? "no_keys" : null,
      groq: keys && !keys.groq.length ? "no_keys" : null,
      cohere: keys && !keys.cohere.length ? "no_keys" : null,
      local,
    },
  };
}
