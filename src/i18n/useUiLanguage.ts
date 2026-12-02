import { useEffect } from "react";

import { isRtlLang, isUiLang, setUiLanguage, type UiLang } from "@/i18n";
import { useApp } from "@/lib/store";

export function useUiLanguage() {
  const stored = useApp((s) => s.settings.uiLanguage);
  const lang: UiLang = isUiLang(stored) ? stored : "fa";
  const isRtl = isRtlLang(lang);
  const dir: "rtl" | "ltr" = isRtl ? "rtl" : "ltr";

  useEffect(() => {
    void setUiLanguage(lang);
  }, [lang]);

  return {
    lang,
    dir,
    isRtl,
    needsLanguagePicker: stored === "",
  };
}
