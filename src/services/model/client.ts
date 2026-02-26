/**
 * Model layer — isolates the AI SDK dependency.
 *
 * All agents and tasks import the client and shared types from here.
 * To swap the underlying AI provider, only this file needs to change.
 */

import { GoogleGenAI, type Content, type Tool, type FunctionDeclaration, type GenerateContentConfig, Type, ThinkingLevel } from "@google/genai";
import { config } from "../../config.ts";

export type { Content, Tool, FunctionDeclaration, GenerateContentConfig };
export { Type };

// ── Shared output types ───────────────────────────────────────────────────

/** Attachment for chat (provider-agnostic); model layer turns these into Content parts. */
export interface UserAttachment {
  base64: string;
  mimeType: string;
  filename?: string;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  imageUrl?: string;
  /** Optional attachments for user messages (e.g. images); used when building Content[]. */
  attachments?: UserAttachment[];
}

export interface ChatResponse {
  text: string;
  imageBase64?: string;
  imageMimeType?: string;
}

// ── Client singleton ──────────────────────────────────────────────────────

let _client: GoogleGenAI | null = null;

export function getAIClient(): GoogleGenAI {
  if (!_client) {
    const apiKey = config.api.gemini_api_key;
    if (!apiKey) throw new Error("gemini_api_key is not set in config.toml");
    _client = new GoogleGenAI({ apiKey });
  }
  return _client;
}

// ── Model names ───────────────────────────────────────────────────────────

export function chatModel(): string {
  return config.models.chat;
}

export function imageModel(): string {
  return config.models.image;
}

/** 思考等级：low | medium | high，由 config.toml [models] chat_thinking 控制，默认 low */
export function chatThinkingLevel(): "low" | "medium" | "high" {
  const v = config.models.chat_thinking;
  if (v === "medium" || v === "high") return v;
  return "low";
}

/**
 * 供 chat 模型使用的 config 片段：根据 chat_thinking 等级设置 thinkingConfig。
 * 在调用 generateContent 时与其它 config 合并使用，例如：
 *   config: { ...chatConfig(), systemInstruction, tools }
 */
export function chatConfig(): Pick<GenerateContentConfig, "thinkingConfig"> {
  const level = chatThinkingLevel();
  const thinkingLevel =
    level === "medium" ? ThinkingLevel.MEDIUM
    : level === "high" ? ThinkingLevel.HIGH
    : ThinkingLevel.LOW;
  return {
    thinkingConfig: {
      thinkingLevel,
    },
  };
}

// ── Multimodal content building (no AI calls) ─────────────────────────────

/**
 * Build Gemini Content[] from chat history + current user message and optional attachments.
 * Model layer only: converts UserAttachment to inlineData parts; Agent uses this and passes contents to generateContent.
 */
export function contentsFromChat(
  history: ChatMessage[],
  currentMessage: string,
  currentAttachments?: UserAttachment[]
): Content[] {
  const contents: Content[] = [];

  for (const msg of history) {
    if (msg.role === "assistant") {
      contents.push({
        role: "model",
        parts: [{ text: msg.content }],
      });
    } else {
      const parts: Content["parts"] = [];
      if (msg.content?.trim()) parts.push({ text: msg.content });
      for (const att of msg.attachments ?? []) {
        if (att.base64 && att.mimeType) {
          parts.push({ inlineData: { data: att.base64, mimeType: att.mimeType } });
        }
      }
      if (parts.length > 0) {
        contents.push({ role: "user", parts });
      }
    }
  }

  const currentParts: Content["parts"] = [];
  if (currentMessage?.trim()) currentParts.push({ text: currentMessage });
  for (const att of currentAttachments ?? []) {
    if (att.base64 && att.mimeType) {
      currentParts.push({ inlineData: { data: att.base64, mimeType: att.mimeType } });
    }
  }
  if (currentParts.length > 0) {
    contents.push({ role: "user", parts: currentParts });
  }

  return contents;
}
