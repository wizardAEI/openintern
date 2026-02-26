import { useTranslation } from "react-i18next";
import { useState, useRef, useEffect } from "react";
import { updateAppConfigLanguage } from "../lib/api";

const LOCALES = [
  { code: "zh-CN", label: "中文" },
  { code: "en", label: "English" },
] as const;

export function LanguageSwitch() {
  const { i18n, t } = useTranslation();
  const current = i18n.language;
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  const selectLanguage = (code: string) => {
    i18n.changeLanguage(code);
    updateAppConfigLanguage(code === "zh-CN" ? "zh-CN" : "en").catch(() => {});
    setIsOpen(false);
  };

  return (
    <div className="lang-toggle-container" ref={containerRef}>
      <button
        type="button"
        className="nav-item lang-toggle"
        onClick={() => setIsOpen(!isOpen)}
        title={t("sidebar.language")}
        aria-label={t("sidebar.language")}
      >
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10"/>
          <line x1="2" y1="12" x2="22" y2="12"/>
          <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
        </svg>
      </button>

      {isOpen && (
        <div className="lang-dropdown">
          {LOCALES.map(({ code, label }) => (
            <button
              key={code}
              className={`lang-dropdown-item ${current === code ? "active" : ""}`}
              onClick={() => selectLanguage(code)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
