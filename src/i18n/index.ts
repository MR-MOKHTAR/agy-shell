import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import ar from "./locales/ar.json";
import en from "./locales/en.json";
import fa from "./locales/fa.json";

export const SUPPORTED_LANGS = ["fa", "ar", "en"] as const;
export type UiLang = (typeof SUPPORTED_LANGS)[number];

export const resources = {
  fa: { translation: fa },
  ar: { translation: ar },
  en: { translation: en },
} as const;

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "translation";
    returnNull: false;
    resources: {
      translation: typeof fa;
    };
  }
}

export function isUiLang(value: unknown): value is UiLang {
  return value === "fa" || value === "ar" || value === "en";
}

export function isRtlLang(lang: string): boolean {
  return lang.startsWith("fa") || lang.startsWith("ar");
}

function readStoredLang(): UiLang {
  try {
    const raw = localStorage.getItem("agyshell-v2");
    if (!raw) return "fa";
    const parsed = JSON.parse(raw) as { state?: { settings?: { uiLanguage?: unknown } } };
    const lang = parsed?.state?.settings?.uiLanguage;
    if (isUiLang(lang)) return lang;
  } catch {
    /* ignore storage errors */
  }
  return "fa";
}

function applyDocumentLang(lang: UiLang) {
  if (typeof document === "undefined") return;
  document.documentElement.lang = lang;
  document.documentElement.dir = isRtlLang(lang) ? "rtl" : "ltr";
}

const initialLang = readStoredLang();

void i18n.use(initReactI18next).init({
  resources,
  lng: initialLang,
  fallbackLng: "fa",
  defaultNS: "translation",
  interpolation: {
    escapeValue: false,
  },
  returnNull: false,
});

applyDocumentLang(initialLang);

export function setUiLanguage(lang: UiLang): Promise<unknown> {
  applyDocumentLang(lang);
  if (i18n.language === lang) return Promise.resolve();
  return i18n.changeLanguage(lang);
}

export default i18n;
