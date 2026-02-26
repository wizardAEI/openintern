import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import zhCN from "./locales/zh-CN.json";
import en from "./locales/en.json";
import { getAppConfig } from "./lib/api";

const STORAGE_KEY = "openinter-locale";

function getStoredLocale(): string {
  if (typeof window === "undefined") return "zh-CN";
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored === "zh-CN" || stored === "en") return stored;
  return "zh-CN";
}

const locale = getStoredLocale();

i18n.use(initReactI18next).init({
  resources: {
    "zh-CN": { translation: zhCN as Record<string, unknown> },
    en: { translation: en as Record<string, unknown> },
  },
  lng: locale,
  fallbackLng: "zh-CN",
  supportedLngs: ["zh-CN", "en"],
  interpolation: {
    escapeValue: false,
  },
});

i18n.on("languageChanged", (lng) => {
  localStorage.setItem(STORAGE_KEY, lng);
  document.documentElement.lang = lng === "zh-CN" ? "zh-CN" : "en";
});

document.documentElement.lang = locale === "zh-CN" ? "zh-CN" : "en";

// Sync locale from config.toml (server) so config is source of truth after load
if (typeof window !== "undefined") {
  getAppConfig().then((cfg) => {
    if (cfg?.language && cfg.language !== i18n.language) {
      i18n.changeLanguage(cfg.language);
    }
  }).catch(() => {});
}

export default i18n;
