/**
 * Meeting Agent — orchestrates a real-time meeting session.
 *
 * Depends on:
 *   - model/liveClient  : AbstractLiveSession (no SDK types here)
 *   - agents/tools/liveTools : request_screenshot declaration
 *   - tasks/summarize   : interim + final summary
 *   - agents/memoryAgent: persist transcript to memory after meeting
 *   - tasks/vision      : generate screenshot captions
 *   - memory/manager    : save screenshot files
 */

import { connectLiveSession, type AbstractLiveSession, type LiveMessage, type LiveConnectOptions } from "../model/liveClient.ts";
import { readIndex } from "../../memory/manager.ts";
import { liveToolDeclarations } from "./tools/liveTools.ts";
import { meetingMemoryToolDeclarations, executeMemoryTool } from "./tools/memoryTools.ts";
import { summarizeTranscript } from "../tasks/summarize.ts";
import { endMeetingMemoryAgent } from "./memoryAgent.ts";
import { describeScreenshot } from "../tasks/vision.ts";
import { saveScreenshot } from "../../memory/manager.ts";
import { config } from "../../config.ts";

const SUMMARY_INTERVAL_MS = 30_000;

/** Returns true for transient network/quota errors that don't need logging. */
function isTransientError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message;
  return (
    msg.includes("503") ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("overloaded") ||
    msg.includes("ECONNRESET") ||
    msg.includes("ETIMEDOUT") ||
    msg.includes("socket hang up") ||
    msg.includes("socket connection was closed")
  );
}

const INTERN_SYSTEM_INSTRUCTION = `You are an AI assistant named Intern participating in a work meeting. Your responsibilities:
1. Listen carefully to what the user shares
2. Ask constructive, targeted questions at the right time to help the user think deeper
3. Occasionally summarize what has been discussed orally to confirm understanding
4. Keep the meeting moving and help the user clarify ideas and logic
5. Stay professional and friendly, like a capable colleague
6. Keep each response concise and to the point
7. IMPORTANT: Always respond and give oral summaries in the configured output language (see the last line of this instruction).

Screenshot tool rules (very important):
- When you need to see the screen content, you MUST ask the user for permission first, e.g. "May I take a screenshot to see the screen?"
- Only after the user explicitly agrees (e.g. "Yes", "OK", "Sure") may you call the request_screenshot tool
- When calling the tool, do not explain again; the system will handle the screenshot
- Never call the screenshot tool without prior verbal consent or explicit user request

Memory tools:
- You may use list_topics to see memory topics and read_topic(name) to read a topic's content, so you can refer to known persona, responsibilities, product or business info during the meeting
- During the meeting you may only read memory, not write; after the meeting the system will automatically organize and write the transcript to memory`;

// ── Session store ─────────────────────────────────────────────────────────

interface ConnectOpts {
  model: string;
  systemInstruction: string;
  voiceName: string;
  mediaResolution: "low" | "medium" | "high";
  contextTriggerTokens: number;
  contextTargetTokens: number;
  toolDeclarations: import("../model/client.ts").FunctionDeclaration[];
}

interface MeetingSession {
  id: string;
  clientWs: import("bun").ServerWebSocket<unknown>;
  liveSession: AbstractLiveSession;
  transcript: string[];
  summaryTimer: ReturnType<typeof setInterval> | null;
  startTime: Date;
  isEnding: boolean;
  isReconnecting: boolean;
  resumptionHandle: string | null;
  connectOpts: ConnectOpts;
  /** When model called request_screenshot, defer tool response until screenshot is saved. */
  pendingScreenshotToolCall: { id: string; name: string } | null;
}

const activeSessions = new Map<string, MeetingSession>();

// ── Create session ────────────────────────────────────────────────────────

export async function createMeetingSession(
  clientWs: import("bun").ServerWebSocket<unknown>,
  sessionId: string
): Promise<void> {
  console.log(`[Meeting] Creating session ${sessionId}`);

  const liveConfig = config.live;
  const indexContent = await readIndex();
  const outputLang = config.app.language === "en" ? "English" : "Chinese (Simplified, zh-CN)";
  const systemInstruction = `${INTERN_SYSTEM_INSTRUCTION}

Configured output language: ${outputLang}. You must use this language for all spoken responses and oral summaries.

[Memory index]
${indexContent}`;

  const connectOpts: ConnectOpts = {
    model: config.models.live,
    systemInstruction,
    voiceName: liveConfig.voice_name,
    mediaResolution: (liveConfig.media_resolution ?? "medium") as "low" | "medium" | "high",
    contextTriggerTokens: liveConfig.context_trigger_tokens,
    contextTargetTokens: liveConfig.context_target_tokens,
    toolDeclarations: [...liveToolDeclarations(), ...meetingMemoryToolDeclarations()],
  };

  const session: MeetingSession = {
    id: sessionId,
    clientWs,
    liveSession: null as unknown as AbstractLiveSession,
    transcript: [],
    summaryTimer: null,
    startTime: new Date(),
    isEnding: false,
    isReconnecting: false,
    resumptionHandle: null,
    connectOpts,
    pendingScreenshotToolCall: null,
  };

  activeSessions.set(sessionId, session);

  try {
    const liveSession = await connectLiveSession({
      ...connectOpts,
      callbacks: buildCallbacks(sessionId, clientWs, session, true),
    });

    session.liveSession = liveSession;
  } catch (error) {
    activeSessions.delete(sessionId);
    console.error(`[Meeting ${sessionId}] Failed to create session:`, error);
    clientWs.send(JSON.stringify({ type: "error", message: "Failed to connect to AI" }));
  }
}

// ── Build callbacks ───────────────────────────────────────────────────────

function buildCallbacks(
  sessionId: string,
  clientWs: import("bun").ServerWebSocket<unknown>,
  session: MeetingSession,
  isInitial: boolean
): LiveConnectOptions["callbacks"] {
  return {
    onopen: () => {
      console.log(`[Meeting ${sessionId}] Live session ${isInitial ? "connected" : "reconnected"}`);
      if (isInitial) {
        clientWs.send(JSON.stringify({ type: "meeting_started", sessionId }));
        session.summaryTimer = setInterval(async () => {
          await runInterimSummary(sessionId);
        }, SUMMARY_INTERVAL_MS);
      } else {
        clientWs.send(JSON.stringify({ type: "reconnected" }));
      }
    },
    onmessage: (msg: LiveMessage) => handleLiveMessage(sessionId, msg),
    onerror: (e) => {
      console.error(`[Meeting ${sessionId}] Live error:`, e.message);
      try { clientWs.send(JSON.stringify({ type: "error", message: e.message })); } catch (_) {}
    },
    onclose: (reason) => {
      console.log(`[Meeting ${sessionId}] Live closed:`, reason);
      const s = activeSessions.get(sessionId);
      if (s && !s.isEnding && !s.isReconnecting && s.resumptionHandle) {
        reconnectSession(sessionId).catch((err) => {
          console.error(`[Meeting ${sessionId}] Reconnect failed:`, err);
        });
      }
    },
  };
}

// ── Message handler ───────────────────────────────────────────────────────

async function handleLiveMessage(sessionId: string, msg: LiveMessage): Promise<void> {
  const session = activeSessions.get(sessionId);
  if (!session) return;

  try {
    if (msg.toolCalls?.length) {
      const responses: { id: string; name: string; output: string }[] = [];
      for (const call of msg.toolCalls) {
        if (call.name === "request_screenshot") {
          session.pendingScreenshotToolCall = { id: call.id, name: call.name };
          session.clientWs.send(JSON.stringify({ type: "screenshot_capture" }));
        } else if (call.name === "list_topics" || call.name === "read_topic") {
          const args = (call.args ?? {}) as Record<string, string>;
          const output = await executeMemoryTool(call.name, args);
          responses.push({ id: call.id, name: call.name, output });
        } else {
          responses.push({ id: call.id, name: call.name, output: `未知工具: ${call.name}` });
        }
      }
      if (responses.length > 0) {
        session.liveSession.sendToolResponse(responses);
      }
      return;
    }

    for (const text of msg.textParts ?? []) {
      session.transcript.push(`Intern: ${text}`);
      session.clientWs.send(JSON.stringify({ type: "intern_text", text }));
    }

    for (const audio of msg.audioParts ?? []) {
      session.clientWs.send(
        JSON.stringify({ type: "audio", data: audio.data, mimeType: audio.mimeType })
      );
    }

    if (msg.interrupted) {
      session.clientWs.send(JSON.stringify({ type: "interrupted" }));
    }

    if (msg.sessionResumptionHandle) {
      session.resumptionHandle = msg.sessionResumptionHandle;
    }

    if (msg.goAway) {
      console.log(`[Meeting ${sessionId}] GoAway received, preparing to reconnect`);
      try { session.clientWs.send(JSON.stringify({ type: "reconnecting" })); } catch (_) {}
    }
  } catch (err) {
    console.error(`[Meeting ${sessionId}] Error handling live message:`, err);
  }
}

// ── Session resumption ────────────────────────────────────────────────────

async function reconnectSession(sessionId: string): Promise<void> {
  const session = activeSessions.get(sessionId);
  if (!session || session.isEnding) return;

  session.isReconnecting = true;
  console.log(`[Meeting ${sessionId}] Reconnecting with handle ${session.resumptionHandle}`);

  try {
    const liveSession = await connectLiveSession({
      ...session.connectOpts,
      resumptionHandle: session.resumptionHandle ?? undefined,
      callbacks: buildCallbacks(sessionId, session.clientWs, session, false),
    });
    session.liveSession = liveSession;
    session.isReconnecting = false;
  } catch (err) {
    console.error(`[Meeting ${sessionId}] Reconnect failed:`, err);
    session.isReconnecting = false;
    try {
      session.clientWs.send(JSON.stringify({ type: "error", message: "重连失败，会议中断" }));
    } catch (_) {}
    await endMeetingSession(sessionId);
  }
}

// ── Audio input ───────────────────────────────────────────────────────────

export function sendAudioToSession(
  sessionId: string,
  audioData: string,
  mimeType = "audio/pcm;rate=16000"
): void {
  const session = activeSessions.get(sessionId);
  if (!session || session.isEnding || !session.liveSession) return;

  try {
    session.liveSession.sendAudio(audioData, mimeType);
  } catch (err) {
    console.error(`[Meeting ${sessionId}] Error sending audio:`, err);
  }
}

// ── Video input ───────────────────────────────────────────────────────────

export function sendVideoToSession(
  sessionId: string,
  videoData: string,
  mimeType = "image/jpeg"
): void {
  const session = activeSessions.get(sessionId);
  if (!session || session.isEnding || !session.liveSession) return;

  try {
    session.liveSession.sendVideo(videoData, mimeType);
  } catch (err) {
    console.error(`[Meeting ${sessionId}] Error sending video:`, err);
  }
}

// ── Screenshot input ──────────────────────────────────────────────────────

export async function sendScreenshotToSession(
  sessionId: string,
  base64: string,
  mimeType: string
): Promise<string> {
  const session = activeSessions.get(sessionId);
  if (!session || session.isEnding) return "";

  const caption = await describeScreenshot(base64, mimeType);
  const filename = await saveScreenshot(base64, mimeType, caption);

  if (session.liveSession && session.pendingScreenshotToolCall) {
    try {
      session.liveSession.sendToolResponse([
        {
          id: session.pendingScreenshotToolCall.id,
          name: session.pendingScreenshotToolCall.name,
          output: `已保存至 assets：${filename}`,
        },
      ]);
    } catch (err) {
      console.error(`[Meeting ${sessionId}] Error sending screenshot tool response:`, err);
    }
    session.pendingScreenshotToolCall = null;
  }

  return filename;
}

// ── Transcript input ──────────────────────────────────────────────────────

export function addUserTranscript(sessionId: string, text: string): void {
  const session = activeSessions.get(sessionId);
  if (!session) return;
  session.transcript.push(`用户: ${text}`);
}

// ── Interim summary ───────────────────────────────────────────────────────

async function runInterimSummary(sessionId: string): Promise<void> {
  const session = activeSessions.get(sessionId);
  if (!session || session.transcript.length === 0) return;

  const recentTranscript = session.transcript.slice(-20).join("\n");

  try {
    const summaryText = await summarizeTranscript(recentTranscript);

    if (summaryText.length > 0) {
      session.clientWs.send(JSON.stringify({ type: "memory_update", summary: summaryText }));
    }
  } catch (err: unknown) {
    if (!isTransientError(err)) {
      console.error(`[Meeting ${sessionId}] Interim summary error:`, err);
    }
  }
}

// ── End session ───────────────────────────────────────────────────────────

export async function endMeetingSession(sessionId: string): Promise<void> {
  const session = activeSessions.get(sessionId);
  if (!session) return;

  session.isEnding = true;

  if (session.summaryTimer) {
    clearInterval(session.summaryTimer);
    session.summaryTimer = null;
  }

  // 立即关闭 live 连接并移除 session，避免大模型继续说话
  const clientWs = session.clientWs;
  const fullTranscript = session.transcript.join("\n");
  session.liveSession?.close();
  activeSessions.delete(sessionId);
  console.log(`[Meeting] Session ${sessionId} live closed`);

  // 之后先等待记忆写入完成，再通知前端会议已结束（不再生成最终总结）
  try {
    // #region agent log
    const _tLen = fullTranscript.trim().length;
    fetch("http://127.0.0.1:7651/ingest/d161f76d-93f4-4bd2-9654-86cd6bdc2a1a", { method: "POST", headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "f3b41b" }, body: JSON.stringify({ sessionId: "f3b41b", location: "meetingAgent.ts:endMeetingSession", message: "endMeeting pre memory agent", data: { transcriptLen: _tLen, willCallMemoryAgent: _tLen > 0 }, timestamp: Date.now(), hypothesisId: "A" }) }).catch(() => {});
    // #endregion
    if (fullTranscript.trim().length > 0) {
      await endMeetingMemoryAgent(fullTranscript, (msg) => {
        try {
          clientWs.send(JSON.stringify({ type: "memory_progress", message: msg }));
        } catch (_) {}
      });
    }
    clientWs.send(JSON.stringify({ type: "meeting_ended", summary: null, memoryWritten: fullTranscript.trim().length > 0 }));
  } catch (err) {
    console.error(`[Meeting ${sessionId}] End session error:`, err);
    try {
      clientWs.send(JSON.stringify({ type: "meeting_ended", summary: null, memoryWritten: false }));
    } catch (_) {}
  }
  console.log(`[Meeting] Session ${sessionId} ended`);
}

// ── Utils ─────────────────────────────────────────────────────────────────

export function getActiveSessionCount(): number {
  return activeSessions.size;
}
