export interface ChatAttachment {
  base64: string;
  mimeType: string;
  filename?: string;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  attachments?: ChatAttachment[];
}

export interface ChatResponse {
  text: string;
  imageBase64?: string;
  imageMimeType?: string;
  error?: string;
}

export async function sendChatMessage(
  message: string,
  history: ChatMessage[],
  attachments?: ChatAttachment[]
): Promise<ChatResponse> {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message,
      history: history.slice(-20),
      ...(attachments?.length ? { attachments } : {}),
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "请求失败");
  return data;
}

export async function fetchMemory(): Promise<string> {
  const res = await fetch("/api/memory");
  const data = await res.json();
  return data.content || "";
}

export async function updateMemory(content: string): Promise<void> {
  const res = await fetch("/api/memory", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || "Failed to update memory");
  }
}

export async function clearMemory(): Promise<void> {
  await fetch("/api/memory", { method: "DELETE" });
}

// ── Topics ──────────────────────────────────────────────────────────────────

export interface TopicData {
  name: string;
  title: string;
  content: string;
}

export async function fetchTopics(): Promise<TopicData[]> {
  const res = await fetch("/api/memory/topics");
  const data = await res.json();
  return data.topics || [];
}

export async function updateTopic(name: string, content: string): Promise<void> {
  await fetch(`/api/memory/topics/${encodeURIComponent(name)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content }),
  });
}

export async function createTopic(name: string, title: string, content?: string): Promise<{ name: string }> {
  const res = await fetch("/api/memory/topics", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, title, content: content ?? "" }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Failed to create topic");
  return { name: data.name ?? name };
}

export async function deleteTopic(name: string): Promise<void> {
  const res = await fetch(`/api/memory/topics/${encodeURIComponent(name)}`, { method: "DELETE" });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || "Failed to delete topic");
  }
}

// ── Assets ───────────────────────────────────────────────────────────────────

export interface AssetInfo {
  filename: string;
  base64: string;
  mimeType: string;
  caption: string;
}

export async function fetchAssets(): Promise<string[]> {
  const res = await fetch("/api/memory/assets");
  const data = await res.json();
  return data.filenames || [];
}

// ── App config (language sync with config.toml) ───────────────────────────────

export interface AppConfig {
  language: "zh-CN" | "en";
}

export async function getAppConfig(): Promise<AppConfig | null> {
  try {
    const res = await fetch("/api/config");
    if (!res.ok) return null;
    const data = await res.json();
    if (data.language === "zh-CN" || data.language === "en") {
      return { language: data.language };
    }
    return null;
  } catch {
    return null;
  }
}

export async function updateAppConfigLanguage(language: "zh-CN" | "en"): Promise<void> {
  const res = await fetch("/api/config", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ language }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || "Failed to update language");
  }
}

export async function fetchAsset(filename: string): Promise<AssetInfo> {
  const res = await fetch(`/api/memory/assets/${encodeURIComponent(filename)}`);
  return await res.json();
}

export async function deleteAsset(filename: string): Promise<void> {
  const res = await fetch(`/api/memory/assets/${encodeURIComponent(filename)}`, { method: "DELETE" });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || "Failed to delete asset");
  }
}

export async function uploadAsset(base64: string, mimeType: string, caption?: string): Promise<string> {
  const res = await fetch("/api/memory/assets", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ base64, mimeType, caption: caption ?? "" }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Failed to upload asset");
  return data.filename;
}

export async function replaceAsset(filename: string, base64: string, mimeType: string): Promise<void> {
  await fetch(`/api/memory/assets/${encodeURIComponent(filename)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ base64, mimeType }),
  });
}

export function formatText(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.*?)\*/g, "<em>$1</em>")
    .replace(
      /`(.*?)`/g,
      '<code style="font-family:Instrument Mono,monospace;font-size:12px;background:rgba(67,97,238,0.1);padding:2px 5px;border-radius:4px">$1</code>'
    )
    .replace(/\n/g, "<br>");
}
