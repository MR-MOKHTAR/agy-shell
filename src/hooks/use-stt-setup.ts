import { useEffect } from "react";

import { useApp } from "@/lib/store";
import { sttAvailable } from "@/lib/stt/api";
import { useLocalStt } from "@/lib/stt/localStore";
import { keyIssue, localIssue, refreshKeys, useKeyList, type SttMissing } from "@/lib/stt/setup";
import { useSttUsage } from "@/lib/stt/usage";

export { refreshKeys, type SttMissing };

export function useSttSetup(enabled = true) {
  const catalog = useLocalStt((s) => s.catalog);
  const error = useLocalStt((s) => s.error);
  const stt = useApp((s) => s.settings.stt);
  const { keys, failed } = useKeyList();
  const usage = useSttUsage();
  useEffect(() => {
    if (!enabled) return;
    void refreshKeys();
    if (sttAvailable) void useLocalStt.getState().refresh();
  }, [enabled]);

  const missing = {
    agy: null,
    gemini: failed ? "unavailable" : keyIssue("gemini", keys, stt, usage),
    groq: failed ? "unavailable" : keyIssue("groq", keys, stt, usage),
    cohere: failed ? "unavailable" : keyIssue("cohere", keys, stt, usage),
    local: error ? "unavailable" : localIssue(catalog, stt),
  } as const;
  return { keys, missing };
}
