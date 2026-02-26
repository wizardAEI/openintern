import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Sidebar } from "../components/Sidebar";
import { fetchMemory } from "../lib/api";

export function HomePage() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [memoryStatus, setMemoryStatus] = useState(() => t("home.stats.loading"));
  const [sessionCount, setSessionCount] = useState(() => t("home.stats.sessionsZero"));

  useEffect(() => {
    fetchMemory().then((content) => {
      const sections = (content.match(/^## /gm) || []).length;
      setSessionCount(t("home.stats.sessions", { count: sections }));
      setMemoryStatus(content.length > 100 ? t("home.stats.memoryHasData") : t("home.stats.memoryEmpty"));
    }).catch(() => {});
  }, [t]);

  return (
    <>
      <Sidebar />
      <div className="main">
        <nav className="topnav">
          <div className="topnav-brand">
            <div className="topnav-orb">
              <img src="/logo.png" alt="openInter" />
            </div>
            openInter
            <span className="topnav-badge">Beta</span>
          </div>
          <button className="topnav-btn primary" onClick={() => navigate("/chat")}>
            {t("home.newChat")}
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <line x1="5" y1="12" x2="19" y2="12"/>
              <polyline points="12 5 19 12 12 19"/>
            </svg>
          </button>
        </nav>

        <div className="content-area">
          <div className="greeting">
            <div className="avatar-orb" />
            <h1>{t("home.greeting")}</h1>
          </div>

          <div className="chips-row">
            <a href="/meeting" className="chip-btn" onClick={(e) => { e.preventDefault(); navigate("/meeting"); }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <polygon points="23,7 16,12 23,17 23,7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>
              </svg>
              {t("home.startMeeting")}
            </a>
            <a href="/chat" className="chip-btn" onClick={(e) => { e.preventDefault(); navigate("/chat"); }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/>
              </svg>
              {t("home.chat")}
            </a>
            <button className="chip-btn" onClick={() => navigate("/memory")}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/>
                <polyline points="14 2 14 8 20 8"/>
                <line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>
              </svg>
              {t("home.viewMemory")}
            </button>
          </div>

          <div className="input-wrap">
            <div className="stats-row">
              <span><span className="stat-dot" />{t("home.stats.connected")}</span>
              <span>·</span>
              <span>{memoryStatus}</span>
              <span>·</span>
              <span>{sessionCount}</span>
            </div>
            <div className="input-bar" onClick={() => navigate("/chat")}>
              <span className="input-placeholder">{t("home.placeholder")}</span>
              <div className="input-actions">
                <button className="send-pill">
                  {t("home.send")}
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>
                  </svg>
                </button>
              </div>
            </div>
            <p className="footer-note">
              {t("home.footerNote")} <a href="#">{t("home.footerLink")}</a>
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
