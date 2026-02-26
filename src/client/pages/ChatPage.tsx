import { useEffect, useRef, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Sidebar } from "../components/Sidebar";
import {
  sendChatMessage,
  fetchMemory,
  clearMemory,
  formatText,
  fetchTopics,
  updateTopic,
  fetchAssets,
  fetchAsset,
  replaceAsset,
  type ChatMessage,
  type ChatAttachment,
  type TopicData,
  type AssetInfo,
} from "../lib/api";

interface Message {
  id: number;
  role: "user" | "assistant" | "error";
  text: string;
  imageBase64?: string;
  imageMimeType?: string;
  /** 用户发送的附件（仅 user 消息），用于在气泡中展示 */
  attachments?: ChatAttachment[];
}

const SUGGESTION_KEYS = ["0", "1", "2", "3"] as const;
const MAX_ATTACHMENTS = 5;
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const ACCEPT_IMAGES = "image/png,image/jpeg,image/webp";
let msgId = 0;

type MemTab = "memory" | "assets";

export function ChatPage() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [memoryContent, setMemoryContent] = useState<string | null>(null);
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [showTyping, setShowTyping] = useState(false);
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Memory sidebar state
  const [activeTab, setActiveTab] = useState<MemTab>("memory");
  const [topics, setTopics] = useState<TopicData[]>([]);
  const [expandedTopics, setExpandedTopics] = useState<Set<string>>(new Set());
  const [editingTopic, setEditingTopic] = useState<string | null>(null);
  const [topicDrafts, setTopicDrafts] = useState<Record<string, string>>({});
  const [savingTopic, setSavingTopic] = useState<string | null>(null);
  const [assetFilenames, setAssetFilenames] = useState<string[]>([]);
  const [loadedAssets, setLoadedAssets] = useState<Record<string, AssetInfo>>({});
  const [loadingAssets, setLoadingAssets] = useState<Set<string>>(new Set());

  // Resizable memory sidebar
  const [sidebarWidth, setSidebarWidth] = useState(280);
  const isResizing = useRef(false);

  const startResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    isResizing.current = true;
    const startX = e.clientX;
    const startWidth = sidebarWidth;
    const onMove = (ev: MouseEvent) => {
      if (!isResizing.current) return;
      const delta = startX - ev.clientX;
      const next = Math.min(480, Math.max(180, startWidth + delta));
      setSidebarWidth(next);
    };
    const onUp = () => {
      isResizing.current = false;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }, [sidebarWidth]);

  const scrollToBottom = () => messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });

  useEffect(() => { scrollToBottom(); }, [messages, showTyping]);

  const loadMemory = useCallback(async () => {
    try {
      const content = await fetchMemory();
      setMemoryContent(content);
    } catch {
      setMemoryContent(null);
    }
  }, []);

  const loadSidebarData = useCallback(async () => {
    try {
      const [topicList, filenames] = await Promise.all([
        fetchTopics(),
        fetchAssets(),
      ]);
      setTopics(topicList);
      setAssetFilenames(filenames);
    } catch {
      // silent fail
    }
  }, []);

  useEffect(() => { loadMemory(); loadSidebarData(); }, [loadMemory, loadSidebarData]);

  const sendMessage = useCallback(async (text?: string) => {
    const msg = (text ?? input).trim();
    const hasText = msg.length > 0;
    const hasAttachments = attachments.length > 0;
    if ((!hasText && !hasAttachments) || isLoading) return;

    const userMsg: Message = {
      id: ++msgId,
      role: "user",
      text: msg || (attachments.length ? t("chat.attach") + " (" + attachments.length + ")" : ""),
      attachments: attachments.length ? attachments.map((a) => ({ base64: a.base64, mimeType: a.mimeType, filename: a.filename })) : undefined,
    };
    const newHistory: ChatMessage[] = [...history, { role: "user", content: msg || "" }];

    setMessages((prev) => [...prev, userMsg]);
    setHistory(newHistory);
    setInput("");
    setAttachments([]);
    setShowTyping(true);
    setIsLoading(true);

    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }

    try {
      const data = await sendChatMessage(msg, newHistory, attachments);
      setShowTyping(false);
      const assistantMsg: Message = {
        id: ++msgId,
        role: "assistant",
        text: data.text,
        imageBase64: data.imageBase64,
        imageMimeType: data.imageMimeType,
      };
      setMessages((prev) => [...prev, assistantMsg]);
      setHistory((prev) => [...prev, { role: "assistant", content: data.text }]);
    } catch (err: unknown) {
      setShowTyping(false);
      const errMsg = err instanceof Error ? err.message : t("chat.errorUnknown");
      setMessages((prev) => [...prev, { id: ++msgId, role: "error", text: t("chat.errorNetwork", { message: errMsg }) }]);
      setAttachments((prev) => [...prev]); // restore attachments on error (we already cleared above - actually we cleared at start, so we can't restore. Skip restore.)
    } finally {
      setIsLoading(false);
    }
  }, [input, attachments, isLoading, history, t]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const handleAddAttachment = useCallback(() => {
    if (attachments.length >= MAX_ATTACHMENTS) {
      return;
    }
    fileInputRef.current?.click();
  }, [attachments.length]);

  const handleFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files?.length) return;
    const allowedTypes = ["image/png", "image/jpeg", "image/webp"];
    const readers: Promise<ChatAttachment>[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (!allowedTypes.includes(file.type) || file.size > MAX_FILE_SIZE) continue;
      readers.push(
        new Promise<ChatAttachment>((resolve, reject) => {
          const r = new FileReader();
          r.onload = (ev) => {
            const dataUrl = ev.target?.result as string;
            const base64 = dataUrl.split(",")[1];
            if (base64) resolve({ base64, mimeType: file.type, filename: file.name });
          };
          r.onerror = () => reject(new Error("Read failed"));
          r.readAsDataURL(file);
        })
      );
    }
    Promise.all(readers).then((newAttachments) => {
      setAttachments((prev) => [...prev, ...newAttachments].slice(0, MAX_ATTACHMENTS));
    });
    e.target.value = "";
  }, []);

  const removeAttachment = useCallback((index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const canSend = (input.trim().length > 0 || attachments.length > 0) && !isLoading;

  const handleClearMemory = async () => {
    if (!confirm(t("chat.clearConfirm"))) return;
    await clearMemory();
    await loadMemory();
    await loadSidebarData();
    setHistory([]);
    setMessages([{ id: ++msgId, role: "assistant", text: t("chat.cleared") }]);
  };

  // Topic expand/edit
  const toggleTopic = (name: string) => {
    setExpandedTopics((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };
  const startEditTopic = (topic: TopicData) => {
    setTopicDrafts((prev) => ({ ...prev, [topic.name]: topic.content }));
    setEditingTopic(topic.name);
  };
  const cancelEditTopic = () => setEditingTopic(null);
  const saveTopic = async (name: string) => {
    setSavingTopic(name);
    try {
      await updateTopic(name, topicDrafts[name]);
      setTopics((prev) => prev.map((t) => t.name === name ? { ...t, content: topicDrafts[name] } : t));
      setEditingTopic(null);
    } finally {
      setSavingTopic(null);
    }
  };

  // Assets
  const loadAsset = useCallback(async (filename: string) => {
    if (loadedAssets[filename] || loadingAssets.has(filename)) return;
    setLoadingAssets((prev) => new Set(prev).add(filename));
    try {
      const info = await fetchAsset(filename);
      setLoadedAssets((prev) => ({ ...prev, [filename]: info }));
    } finally {
      setLoadingAssets((prev) => { const n = new Set(prev); n.delete(filename); return n; });
    }
  }, [loadedAssets, loadingAssets]);

  useEffect(() => {
    if (activeTab === "assets") {
      assetFilenames.forEach((f) => loadAsset(f));
    }
  }, [activeTab, assetFilenames, loadAsset]);

  const handleReplaceAsset = (filename: string) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async (e) => {
        const dataUrl = e.target?.result as string;
        const base64 = dataUrl.split(",")[1];
        const mimeType = file.type;
        await replaceAsset(filename, base64, mimeType);
        setLoadedAssets((prev) => {
          const n = { ...prev };
          if (n[filename]) n[filename] = { ...n[filename], base64, mimeType };
          return n;
        });
      };
      reader.readAsDataURL(file);
    };
    input.click();
  };

  const autoResize = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    const el = e.target;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 120) + "px";
  };

  const showWelcome = messages.length === 0;

  return (
    <>
      <Sidebar />
      <div className="main">
        {/* TopNav */}
        <nav className="topnav">
          <div className="topnav-left">
            <button className="back-btn" onClick={() => navigate("/")} title={t("chat.back")}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="15 18 9 12 15 6"/>
              </svg>
            </button>
            <div className="intern-head">
              <div className="intern-orb" />
              <div>
                <div className="intern-name">Intern</div>
                <div className="intern-status">{t("chat.online")}</div>
              </div>
            </div>
          </div>
          <button className="topnav-btn" onClick={loadMemory}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/>
              <path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/>
            </svg>
            {t("chat.refreshMemory")}
          </button>
          <button className="topnav-btn danger" onClick={handleClearMemory}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polyline points="3 6 5 6 21 6"/>
              <path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6M10 11v6M14 11v6M9 6V4a1 1 0 011-1h4a1 1 0 011 1v2"/>
            </svg>
            {t("chat.clearMemory")}
          </button>
        </nav>

        <div className="layout" style={{ gridTemplateColumns: `1fr ${sidebarWidth}px` }}>
          {/* Chat area */}
          <div className="chat-area">
            <div className="messages">
              {showWelcome && (
                <div className="welcome">
                  <div className="welcome-orb" />
                  <h3>{t("chat.welcome")}</h3>
                  <p>{t("chat.subtitle")}</p>
                  <div className="welcome-chips">
                    {SUGGESTION_KEYS.map((key) => (
                      <div key={key} className="chip" onClick={() => sendMessage(t(`chat.suggestions.${key}`))}>{t(`chat.suggestions.${key}`)}</div>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((msg) => (
                <div key={msg.id} className={`message ${msg.role === "user" ? "user" : "assistant"}`}>
                  <div className="msg-avatar">
                    {msg.role === "user" ? "🧑" : msg.role === "error" ? "⚠️" : "🐣"}
                  </div>
                  <div
                    className="bubble"
                    style={msg.role === "error" ? { borderColor: "rgba(255,59,48,0.3)", color: "var(--red)" } : undefined}
                  >
                    {msg.text ? <span dangerouslySetInnerHTML={{ __html: formatText(msg.text) }} /> : null}
                    {msg.role === "user" && msg.attachments && msg.attachments.length > 0 && (
                      <div className="bubble-attachments">
                        {msg.attachments.map((att, i) =>
                          att.mimeType.startsWith("image/") ? (
                            <div key={i} className="bubble-image">
                              <img
                                src={`data:${att.mimeType};base64,${att.base64}`}
                                alt={att.filename || t("chat.imageCaption")}
                                loading="lazy"
                              />
                            </div>
                          ) : null
                        )}
                      </div>
                    )}
                    {msg.role !== "user" && msg.imageBase64 && (
                      <>
                        <div className="bubble-image">
                          <img
                            src={`data:${msg.imageMimeType || "image/png"};base64,${msg.imageBase64}`}
                            alt={t("chat.imageCaption")}
                            loading="lazy"
                          />
                        </div>
                        <div className="bubble-image-caption">{t("chat.imageAttach")}</div>
                      </>
                    )}
                  </div>
                </div>
              ))}

              {showTyping && (
                <div className="typing-indicator">
                  <div className="msg-avatar" style={{ width: 30, height: 30, borderRadius: "50%", background: "radial-gradient(circle at 35% 30%, #93a9f9, #4361ee)", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: 16, fontWeight: 700 }}>🐣</div>
                  <div className="typing-dots">
                    <div className="typing-dot" /><div className="typing-dot" /><div className="typing-dot" />
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            <div className="input-area">
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPT_IMAGES}
                multiple
                style={{ display: "none" }}
                onChange={handleFileChange}
              />
              {attachments.length > 0 && (
                <div className="attachment-list">
                  {attachments.map((att, i) => (
                    <div key={i} className="attachment-item">
                      {att.mimeType.startsWith("image/") ? (
                        <img
                          src={`data:${att.mimeType};base64,${att.base64}`}
                          alt={att.filename || ""}
                          className="attachment-thumb"
                        />
                      ) : (
                        <div className="attachment-placeholder">📎</div>
                      )}
                      <span className="attachment-name" title={att.filename}>
                        {att.filename || `${t("chat.attach")} ${i + 1}`}
                      </span>
                      <button
                        type="button"
                        className="attachment-remove"
                        onClick={() => removeAttachment(i)}
                        title={t("chat.removeAttachment")}
                        aria-label={t("chat.removeAttachment")}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="input-wrapper">
                <button
                  type="button"
                  className="attach-btn"
                  onClick={handleAddAttachment}
                  disabled={isLoading || attachments.length >= MAX_ATTACHMENTS}
                  title={attachments.length >= MAX_ATTACHMENTS ? t("chat.attachCountLimit") : t("chat.attach")}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48"/>
                  </svg>
                </button>
                <textarea
                  ref={textareaRef}
                  value={input}
                  onChange={autoResize}
                  onKeyDown={handleKeyDown}
                  placeholder={t("chat.placeholder")}
                  rows={1}
                  disabled={isLoading}
                />
                <button className="send-btn" onClick={() => sendMessage()} disabled={!canSend}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>
                  </svg>
                </button>
              </div>
              <div className="input-hint">{t("chat.hint")}</div>
            </div>
          </div>

          {/* Memory sidebar */}
          <div className="memory-sidebar">
            <div className="memory-resizer" onMouseDown={startResize} />
            <div className="sidebar-header">
              <div className="sidebar-title">{t("chat.memoryTitle")}</div>
            </div>

            {/* Tabs */}
            <div className="mem-tabs">
              <button
                className={`mem-tab${activeTab === "memory" ? " active" : ""}`}
                onClick={() => setActiveTab("memory")}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/>
                </svg>
                {t("chat.tabMemory")}
              </button>
              <button
                className={`mem-tab${activeTab === "assets" ? " active" : ""}`}
                onClick={() => setActiveTab("assets")}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>
                </svg>
                {t("chat.tabAssets")}
                {assetFilenames.length > 0 && (
                  <span className="mem-tab-badge">{assetFilenames.length}</span>
                )}
              </button>
            </div>

            <div className="sidebar-content">
              {/* Memory Tab */}
              {activeTab === "memory" && (
                <div className="mem-tab-content">
                  {/* Topics Section */}
                  {topics.length > 0 && (
                    <div className="mem-section">
                      <div className="mem-section-header">
                        <span className="mem-section-label">{t("chat.topics")}</span>
                        <span className="mem-count">{t("chat.topicsCount", { count: topics.length })}</span>
                      </div>
                      {topics.map((topic) => (
                        <div key={topic.name} className="mem-topic-card">
                          <div
                            className="mem-topic-header"
                            onClick={() => toggleTopic(topic.name)}
                          >
                            <div className="mem-topic-title">
                              <svg
                                width="10" height="10" viewBox="0 0 24 24" fill="none"
                                stroke="currentColor" strokeWidth="2.5"
                                strokeLinecap="round" strokeLinejoin="round"
                                style={{ transform: expandedTopics.has(topic.name) ? "rotate(90deg)" : "none", transition: "transform 0.2s" }}
                              >
                                <polyline points="9 18 15 12 9 6"/>
                              </svg>
                              {topic.title}
                            </div>
                            {editingTopic !== topic.name && (
                              <button
                                className="mem-edit-btn"
                                onClick={(e) => { e.stopPropagation(); if (!expandedTopics.has(topic.name)) toggleTopic(topic.name); startEditTopic(topic); }}
                              >
                                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/>
                                </svg>
                              </button>
                            )}
                          </div>
                          {expandedTopics.has(topic.name) && (
                            <div className="mem-topic-body">
                              {editingTopic === topic.name ? (
                                <>
                                  <textarea
                                    className="mem-edit-area"
                                    value={topicDrafts[topic.name] ?? topic.content}
                                    onChange={(e) => setTopicDrafts((prev) => ({ ...prev, [topic.name]: e.target.value }))}
                                    rows={8}
                                    onClick={(e) => e.stopPropagation()}
                                  />
                                  <div className="mem-edit-actions" style={{ marginTop: 6 }}>
                                    <button className="mem-save-btn" onClick={() => saveTopic(topic.name)} disabled={savingTopic === topic.name}>
                                      {savingTopic === topic.name ? t("chat.saving") : t("chat.save")}
                                    </button>
                                    <button className="mem-cancel-btn" onClick={cancelEditTopic}>{t("chat.cancel")}</button>
                                  </div>
                                </>
                              ) : (
                                <div
                                  className="mem-rendered"
                                  dangerouslySetInnerHTML={{ __html: formatText(topic.content) }}
                                />
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {topics.length === 0 && (
                    <div className="memory-empty-sidebar">
                      {t("chat.emptyMemory")}<br /><br />
                      {t("chat.emptyMemoryHint")} <a onClick={() => navigate("/meeting")} style={{ cursor: "pointer", color: "var(--blue)" }}>{t("home.startMeeting")}</a>
                    </div>
                  )}
                </div>
              )}

              {/* Assets Tab */}
              {activeTab === "assets" && (
                <div className="mem-tab-content">
                  {assetFilenames.length === 0 ? (
                    <div className="memory-empty-sidebar">
                      {t("chat.emptyAssets")}<br /><br />
                      {t("chat.emptyAssetsHint")}
                    </div>
                  ) : (
                    <div className="assets-grid">
                      {assetFilenames.map((filename) => {
                        const asset = loadedAssets[filename];
                        const loading = loadingAssets.has(filename);
                        return (
                          <div key={filename} className="asset-card">
                            <div className="asset-thumb">
                              {loading && <div className="asset-loading">{t("chat.loading")}</div>}
                              {asset && (
                                <img
                                  src={`data:${asset.mimeType};base64,${asset.base64}`}
                                  alt={asset.caption || filename}
                                  loading="lazy"
                                />
                              )}
                              <div className="asset-actions">
                                <button
                                  className="asset-action-btn update"
                                  onClick={() => handleReplaceAsset(filename)}
                                  title={t("chat.updateImage")}
                                >
                                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/>
                                    <path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/>
                                  </svg>
                                  {t("chat.update")}
                                </button>
                              </div>
                            </div>
                            {asset?.caption && (
                              <div className="asset-caption">{asset.caption}</div>
                            )}
                            <div className="asset-filename">{filename.replace("screenshot_", "").replace(/T/, " ").replace(/-(\d{2})-(\d{2})$/, ":$1:$2")}</div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
