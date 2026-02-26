import { useEffect, useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Sidebar } from "../components/Sidebar";
import {
  fetchMemory,
  updateMemory,
  clearMemory,
  fetchTopics,
  updateTopic,
  createTopic,
  deleteTopic,
  fetchAssets,
  fetchAsset,
  replaceAsset,
  uploadAsset,
  deleteAsset,
  type TopicData,
  type AssetInfo,
} from "../lib/api";

type MemTab = "index" | "topics" | "assets";

export function MemoryPage() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<MemTab>("index");
  const [memoryContent, setMemoryContent] = useState<string | null>(null);
  const [loadingMemory, setLoadingMemory] = useState(true);
  const [editingIndex, setEditingIndex] = useState(false);
  const [indexDraft, setIndexDraft] = useState("");
  const [savingIndex, setSavingIndex] = useState(false);
  const [topics, setTopics] = useState<TopicData[]>([]);
  const [showNewTopic, setShowNewTopic] = useState(false);
  const [newTopicName, setNewTopicName] = useState("");
  const [newTopicTitle, setNewTopicTitle] = useState("");
  const [newTopicContent, setNewTopicContent] = useState("");
  const [creatingTopic, setCreatingTopic] = useState(false);
  const [deletingTopic, setDeletingTopic] = useState<string | null>(null);
  const [uploadingAsset, setUploadingAsset] = useState(false);
  const [deletingAsset, setDeletingAsset] = useState<string | null>(null);
  const [selectedTopic, setSelectedTopic] = useState<TopicData | null>(null);
  const [topicModalDraft, setTopicModalDraft] = useState("");
  const [savingTopic, setSavingTopic] = useState<string | null>(null);
  const [assetFilenames, setAssetFilenames] = useState<string[]>([]);
  const [loadedAssets, setLoadedAssets] = useState<Record<string, AssetInfo>>({});
  const [loadingAssets, setLoadingAssets] = useState<Set<string>>(new Set());

  const loadMemory = useCallback(async () => {
    setLoadingMemory(true);
    try {
      const content = await fetchMemory();
      setMemoryContent(content);
    } catch {
      setMemoryContent(null);
    } finally {
      setLoadingMemory(false);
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
      // silent
    }
  }, []);

  useEffect(() => {
    loadMemory();
    loadSidebarData();
  }, [loadMemory, loadSidebarData]);

  const handleClearMemory = async () => {
    if (!confirm(t("memory.clearConfirm"))) return;
    await clearMemory();
    await loadMemory();
    await loadSidebarData();
  };

  const openTopicModal = (topic: TopicData) => {
    setSelectedTopic(topic);
    setTopicModalDraft(topic.content);
  };
  const closeTopicModal = () => setSelectedTopic(null);
  const saveTopicModal = async () => {
    if (!selectedTopic) return;
    setSavingTopic(selectedTopic.name);
    try {
      await updateTopic(selectedTopic.name, topicModalDraft);
      setTopics((prev) =>
        prev.map((t) => (t.name === selectedTopic.name ? { ...t, content: topicModalDraft } : t))
      );
      closeTopicModal();
    } finally {
      setSavingTopic(null);
    }
  };
  const handleDeleteTopicFromModal = async () => {
    if (!selectedTopic) return;
    if (!confirm(t("memory.deleteTopicConfirm"))) return;
    setDeletingTopic(selectedTopic.name);
    try {
      await deleteTopic(selectedTopic.name);
      await loadSidebarData();
      closeTopicModal();
    } finally {
      setDeletingTopic(null);
    }
  };

  const loadAsset = useCallback(async (filename: string) => {
    if (loadedAssets[filename] || loadingAssets.has(filename)) return;
    setLoadingAssets((prev) => new Set(prev).add(filename));
    try {
      const info = await fetchAsset(filename);
      setLoadedAssets((prev) => ({ ...prev, [filename]: info }));
    } finally {
      setLoadingAssets((prev) => {
        const n = new Set(prev);
        n.delete(filename);
        return n;
      });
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

  const startEditIndex = () => {
    setIndexDraft(memoryContent ?? "");
    setEditingIndex(true);
  };
  const cancelEditIndex = () => setEditingIndex(false);
  const saveIndex = async () => {
    setSavingIndex(true);
    try {
      await updateMemory(indexDraft);
      await loadMemory();
      setEditingIndex(false);
    } finally {
      setSavingIndex(false);
    }
  };

  const handleAddTopic = async () => {
    const name = newTopicName.trim().toLowerCase().replace(/\s+/g, "_").replace(/[^a-z0-9_]/g, "") || "new_topic";
    const title = newTopicTitle.trim() || name;
    setCreatingTopic(true);
    try {
      await createTopic(name, title, newTopicContent.trim());
      await loadSidebarData();
      setShowNewTopic(false);
      setNewTopicName("");
      setNewTopicTitle("");
      setNewTopicContent("");
    } finally {
      setCreatingTopic(false);
    }
  };

  const handleDeleteTopic = async (name: string) => {
    if (!confirm(t("memory.deleteTopicConfirm"))) return;
    setDeletingTopic(name);
    try {
      await deleteTopic(name);
      await loadSidebarData();
    } finally {
      setDeletingTopic(null);
    }
  };

  const handleUploadAsset = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      setUploadingAsset(true);
      const reader = new FileReader();
      reader.onload = async (e) => {
        try {
          const dataUrl = e.target?.result as string;
          const base64 = dataUrl.split(",")[1];
          const mimeType = file.type;
          const filename = await uploadAsset(base64, mimeType);
          await loadSidebarData();
          setAssetFilenames((prev) => [...prev, filename].sort());
        } finally {
          setUploadingAsset(false);
        }
      };
      reader.readAsDataURL(file);
    };
    input.click();
  };

  const handleDeleteAsset = async (filename: string) => {
    if (!confirm(t("memory.deleteAssetConfirm"))) return;
    setDeletingAsset(filename);
    try {
      await deleteAsset(filename);
      await loadSidebarData();
      setLoadedAssets((prev) => { const n = { ...prev }; delete n[filename]; return n; });
    } finally {
      setDeletingAsset(null);
    }
  };

  return (
    <>
      <Sidebar />
      <div className="main">
        <nav className="topnav">
          <div className="topnav-left">
            <button
              className="back-btn"
              onClick={() => navigate("/")}
              title={t("memory.back")}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>
            <div className="intern-head">
              <div className="intern-orb" />
              <div>
                <div className="intern-name">{t("memory.title")}</div>
                <div className="intern-status">{t("memory.subtitle")}</div>
              </div>
            </div>
          </div>
          <button
            className="topnav-btn"
            onClick={() => {
              loadMemory();
              loadSidebarData();
            }}
            disabled={loadingMemory}
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <polyline points="23 4 23 10 17 10" />
              <polyline points="1 20 1 14 7 14" />
              <path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15" />
            </svg>
            {t("memory.refresh")}
          </button>
          <button className="topnav-btn danger" onClick={handleClearMemory}>
            {t("memory.clear")}
          </button>
        </nav>

        <div className="memory-page-content">
          <div className="mem-tabs memory-page-tabs">
            <button
              className={`mem-tab${activeTab === "index" ? " active" : ""}`}
              onClick={() => setActiveTab("index")}
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
                <polyline points="14 2 14 8 20 8" />
              </svg>
              {t("memory.tabIndex")}
            </button>
            <button
              className={`mem-tab${activeTab === "topics" ? " active" : ""}`}
              onClick={() => setActiveTab("topics")}
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M4 19.5A2.5 2.5 0 016.5 17H20" />
                <path d="M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z" />
              </svg>
              {t("memory.tabTopics")}
              {topics.length > 0 && (
                <span className="mem-tab-badge">{topics.length}</span>
              )}
            </button>
            <button
              className={`mem-tab${activeTab === "assets" ? " active" : ""}`}
              onClick={() => setActiveTab("assets")}
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <circle cx="8.5" cy="8.5" r="1.5" />
                <polyline points="21 15 16 10 5 21" />
              </svg>
              {t("memory.tabAssets")}
              {assetFilenames.length > 0 && (
                <span className="mem-tab-badge">{assetFilenames.length}</span>
              )}
            </button>
          </div>

          <div className="memory-page-body">
            {activeTab === "index" && (
              <div className="memory-index-panel">
                {loadingMemory ? (
                  <div className="memory-empty-state">{t("memory.loading")}</div>
                ) : !memoryContent || memoryContent.trim() === "" ? (
                  <div className="memory-empty-state">
                    {t("memory.emptyIndex")}
                    <br />
                    <br />
                    <a
                      onClick={() => navigate("/meeting")}
                      style={{ cursor: "pointer", color: "var(--blue)" }}
                    >
                      {t("memory.startMeeting")}
                    </a>
                  </div>
                ) : editingIndex ? (
                  <div className="memory-index-edit">
                    <textarea
                      className="mem-edit-area memory-index-textarea"
                      value={indexDraft}
                      onChange={(e) => setIndexDraft(e.target.value)}
                      rows={20}
                      spellCheck={false}
                    />
                    <div className="mem-edit-actions" style={{ marginTop: 10 }}>
                      <button
                        className="mem-save-btn"
                        onClick={saveIndex}
                        disabled={savingIndex}
                      >
                        {savingIndex ? t("memory.saving") : t("memory.save")}
                      </button>
                      <button className="mem-cancel-btn" onClick={cancelEditIndex}>
                        {t("memory.cancel")}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="memory-index-view">
                    <div className="memory-index-toolbar">
                      <button
                        className="mem-edit-btn"
                        onClick={startEditIndex}
                      >
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7" />
                          <path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z" />
                        </svg>
                        {t("memory.editIndex")}
                      </button>
                    </div>
                    <pre className="memory-index-text">{memoryContent}</pre>
                  </div>
                )}
              </div>
            )}

            {activeTab === "topics" && (
              <div className="memory-topics-panel">
                <div className="mem-section-header memory-topics-header">
                  <span className="mem-section-label">{t("memory.topics")}</span>
                  <div className="memory-topics-actions">
                    <span className="mem-count">
                      {t("memory.topicsCount", { count: topics.length })}
                    </span>
                    <button
                      className="mem-edit-btn memory-add-btn"
                      onClick={() => { setShowNewTopic(true); setNewTopicName(""); setNewTopicTitle(""); setNewTopicContent(""); }}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                      </svg>
                      {t("memory.addTopic")}
                    </button>
                  </div>
                </div>
                {showNewTopic && (
                  <div className="mem-topic-card memory-new-topic-form">
                    <div className="mem-topic-body">
                      <input
                        type="text"
                        className="mem-edit-area memory-inline-input"
                        placeholder={t("memory.newTopicNamePlaceholder")}
                        value={newTopicName}
                        onChange={(e) => setNewTopicName(e.target.value)}
                      />
                      <input
                        type="text"
                        className="mem-edit-area memory-inline-input"
                        placeholder={t("memory.newTopicTitlePlaceholder")}
                        value={newTopicTitle}
                        onChange={(e) => setNewTopicTitle(e.target.value)}
                      />
                      <textarea
                        className="mem-edit-area"
                        placeholder={t("memory.newTopicContentPlaceholder")}
                        value={newTopicContent}
                        onChange={(e) => setNewTopicContent(e.target.value)}
                        rows={4}
                      />
                      <div className="mem-edit-actions">
                        <button className="mem-save-btn" onClick={handleAddTopic} disabled={creatingTopic}>
                          {creatingTopic ? t("memory.saving") : t("memory.addTopic")}
                        </button>
                        <button className="mem-cancel-btn" onClick={() => setShowNewTopic(false)}>
                          {t("memory.cancel")}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
                {topics.length === 0 && !showNewTopic ? (
                  <div className="memory-empty-state">
                    {t("memory.emptyTopics")}
                    <br />
                    <br />
                    <a
                      onClick={() => { setShowNewTopic(true); }}
                      style={{ cursor: "pointer", color: "var(--blue)" }}
                    >
                      {t("memory.addTopic")}
                    </a>
                    {" · "}
                    <a
                      onClick={() => navigate("/meeting")}
                      style={{ cursor: "pointer", color: "var(--blue)" }}
                    >
                      {t("memory.startMeeting")}
                    </a>
                  </div>
                ) : (
                  <div className="mem-tab-content">
                    <div className="mem-section memory-topic-cards">
                      {topics.map((topic) => (
                        <button
                          key={topic.name}
                          type="button"
                          className="mem-topic-card memory-topic-card-clickable"
                          onClick={() => openTopicModal(topic)}
                        >
                          <div className="mem-topic-card-inner">
                            <div className="mem-topic-card-title">{topic.title}</div>
                            <div className="mem-topic-card-preview">
                              {topic.content.trim()
                                ? topic.content.replace(/\n/g, " ").trim().slice(0, 80) + (topic.content.length > 80 ? "…" : "")
                                : t("memory.noContent")}
                            </div>
                          </div>
                          <svg className="mem-topic-card-arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="9 18 15 12 9 6" />
                          </svg>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === "assets" && (
              <div className="memory-assets-panel">
                <div className="memory-assets-header">
                  <button
                    className="mem-edit-btn memory-add-btn"
                    onClick={handleUploadAsset}
                    disabled={uploadingAsset}
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                    </svg>
                    {uploadingAsset ? t("memory.saving") : t("memory.uploadAsset")}
                  </button>
                </div>
                {assetFilenames.length === 0 ? (
                  <div className="memory-empty-state">
                    {t("memory.emptyAssets")}
                    <br />
                    <br />
                    <button type="button" className="memory-empty-link" onClick={handleUploadAsset}>
                      {t("memory.uploadAsset")}
                    </button>
                    {" · "}
                    {t("memory.emptyAssetsHint")}
                  </div>
                ) : (
                  <div className="assets-grid">
                    {assetFilenames.map((filename) => {
                      const asset = loadedAssets[filename];
                      const loading = loadingAssets.has(filename);
                      return (
                        <div key={filename} className="asset-card">
                          <div className="asset-thumb">
                            {loading && (
                              <div className="asset-loading">
                                {t("memory.loading")}
                              </div>
                            )}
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
                                onClick={() =>
                                  handleReplaceAsset(filename)
                                }
                                title={t("memory.updateImage")}
                              >
                                <svg
                                  width="11"
                                  height="11"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2.5"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                >
                                  <polyline points="23 4 23 10 17 10" />
                                  <polyline points="1 20 1 14 7 14" />
                                  <path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15" />
                                </svg>
                                {t("memory.update")}
                              </button>
                              <button
                                className="asset-action-btn update delete-hover"
                                onClick={() => handleDeleteAsset(filename)}
                                disabled={deletingAsset === filename}
                                title={t("memory.deleteAsset")}
                              >
                                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                  <polyline points="3 6 5 6 21 6" />
                                  <path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" />
                                  <line x1="10" y1="11" x2="10" y2="17" /><line x1="14" y1="11" x2="14" y2="17" />
                                </svg>
                              </button>
                            </div>
                          </div>
                          {asset?.caption && (
                            <div className="asset-caption">
                              {asset.caption}
                            </div>
                          )}
                          <div className="asset-filename">
                            {filename
                              .replace("screenshot_", "")
                              .replace(/T/, " ")
                              .replace(/-(\d{2})-(\d{2})$/, ":$1:$2")}
                          </div>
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

      {/* Topic detail modal */}
      {selectedTopic && (
        <div
          className="modal-overlay visible"
          onClick={(e) => { if (e.target === e.currentTarget) closeTopicModal(); }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="topic-modal-title"
        >
          <div className="modal modal-topic-detail" onClick={(e) => e.stopPropagation()}>
            <h2 id="topic-modal-title" className="modal-topic-title">{selectedTopic.title}</h2>
            <p className="modal-topic-name">{selectedTopic.name}</p>
            <textarea
              className="mem-edit-area modal-topic-textarea"
              value={topicModalDraft}
              onChange={(e) => setTopicModalDraft(e.target.value)}
              rows={14}
              spellCheck={false}
              placeholder={t("memory.newTopicContentPlaceholder")}
            />
            <div className="modal-actions">
              <button
                type="button"
                className="btn-outline delete-hover"
                onClick={handleDeleteTopicFromModal}
                disabled={deletingTopic === selectedTopic.name}
              >
                {deletingTopic === selectedTopic.name ? t("memory.saving") : t("memory.deleteTopic")}
              </button>
              <div style={{ flex: 1 }} />
              <button type="button" className="btn-outline" onClick={closeTopicModal}>
                {t("memory.close")}
              </button>
              <button
                type="button"
                className="mem-save-btn modal-btn-primary"
                onClick={saveTopicModal}
                disabled={savingTopic === selectedTopic.name}
              >
                {savingTopic === selectedTopic.name ? t("memory.saving") : t("memory.save")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
