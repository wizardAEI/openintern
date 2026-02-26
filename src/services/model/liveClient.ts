/**
 * Live model layer — wraps the Gemini Live SDK.
 *
 * Nothing outside this file imports from @google/genai for Live features.
 * To swap the real-time AI provider, replace connectLiveSession() here and
 * keep AbstractLiveSession / LiveMessage unchanged.
 */

import {
  Modality,
  MediaResolution,
  type Session,
  type LiveServerMessage,
} from "@google/genai";
import { getAIClient, type FunctionDeclaration, type Content } from "./client.ts";

// ── Abstract message type ─────────────────────────────────────────────────

export interface LiveToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

/** Normalised server message — provider-agnostic. */
export interface LiveMessage {
  toolCalls?: LiveToolCall[];
  textParts?: string[];
  audioParts?: { data: string; mimeType: string }[];
  interrupted?: boolean;
  sessionResumptionHandle?: string;
  goAway?: boolean;
}

// ── Abstract session interface ────────────────────────────────────────────

/** The only surface the Meeting Agent touches — no SDK types leak out. */
export interface AbstractLiveSession {
  sendAudio(data: string, mimeType: string): void;
  sendVideo(data: string, mimeType: string): void;
  sendClientContent(turns: Content[], turnComplete: boolean): void;
  sendToolResponse(responses: { id: string; name: string; output: string }[]): void;
  close(): void;
}

// ── Connection options ────────────────────────────────────────────────────

export interface LiveSessionCallbacks {
  onopen(): void;
  onmessage(msg: LiveMessage): void | Promise<void>;
  onerror(err: { message: string }): void;
  onclose(reason: string): void;
}

export interface LiveConnectOptions {
  model: string;
  systemInstruction: string;
  voiceName: string;
  mediaResolution: "low" | "medium" | "high";
  contextTriggerTokens: number;
  contextTargetTokens: number;
  toolDeclarations: FunctionDeclaration[];
  callbacks: LiveSessionCallbacks;
  resumptionHandle?: string;
}

// ── Gemini adapter ────────────────────────────────────────────────────────

function adaptMessage(raw: LiveServerMessage): LiveMessage {
  const msg: LiveMessage = {};

  if (raw.toolCall?.functionCalls?.length) {
    msg.toolCalls = raw.toolCall.functionCalls.map((fc) => ({
      id: fc.id ?? "",
      name: fc.name ?? "",
      args: (fc.args ?? {}) as Record<string, unknown>,
    }));
  }

  const parts = raw.serverContent?.modelTurn?.parts ?? [];
  const textParts = parts.filter((p) => p.text).map((p) => p.text as string);
  const audioParts = parts
    .filter((p) => p.inlineData?.data)
    .map((p) => ({ data: p.inlineData!.data!, mimeType: p.inlineData!.mimeType ?? "audio/pcm" }));

  if (textParts.length) msg.textParts = textParts;
  if (audioParts.length) msg.audioParts = audioParts;
  if (raw.serverContent?.interrupted) msg.interrupted = true;

  if (raw.sessionResumptionUpdate?.resumable && raw.sessionResumptionUpdate.newHandle) {
    msg.sessionResumptionHandle = raw.sessionResumptionUpdate.newHandle;
  }
  if (raw.goAway) msg.goAway = true;

  return msg;
}

const MEDIA_RESOLUTION_MAP: Record<string, MediaResolution> = {
  low: MediaResolution.MEDIA_RESOLUTION_LOW,
  medium: MediaResolution.MEDIA_RESOLUTION_MEDIUM,
  high: MediaResolution.MEDIA_RESOLUTION_HIGH,
};

function wrapSession(raw: Session): AbstractLiveSession {
  return {
    sendAudio(data, mimeType) {
      raw.sendRealtimeInput({ audio: { data, mimeType } });
    },
    sendVideo(data, mimeType) {
      raw.sendRealtimeInput({ video: { data, mimeType } });
    },
    sendClientContent(turns, turnComplete) {
      raw.sendClientContent({ turns, turnComplete });
    },
    sendToolResponse(responses) {
      raw.sendToolResponse({
        functionResponses: responses.map((r) => ({
          id: r.id,
          name: r.name,
          response: { output: r.output },
        })),
      });
    },
    close() {
      try { raw.close(); } catch (_) {}
    },
  };
}

export async function connectLiveSession(
  opts: LiveConnectOptions
): Promise<AbstractLiveSession> {
  const ai = getAIClient();

  // onopen fires during the await (before rawSession is assigned), so callbacks
  // are forwarded directly. rawSession is guaranteed to be set by the time any
  // method on the returned AbstractLiveSession is called.
  const rawSession = await ai.live.connect({
    model: opts.model,
    config: {
      responseModalities: [Modality.AUDIO],
      systemInstruction: opts.systemInstruction,
      mediaResolution:
        MEDIA_RESOLUTION_MAP[opts.mediaResolution] ?? MediaResolution.MEDIA_RESOLUTION_MEDIUM,
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: opts.voiceName },
        },
      },
      contextWindowCompression: {
        triggerTokens: String(opts.contextTriggerTokens),
        slidingWindow: { targetTokens: String(opts.contextTargetTokens) },
      },
      sessionResumption: { handle: opts.resumptionHandle },
      tools: [{ functionDeclarations: opts.toolDeclarations }],
    },
    callbacks: {
      onopen: () => opts.callbacks.onopen(),
      onmessage: async (raw: LiveServerMessage) => {
        const msg = adaptMessage(raw);
        if (
          msg.toolCalls?.length ||
          msg.textParts?.length ||
          msg.audioParts?.length ||
          msg.interrupted ||
          msg.sessionResumptionHandle ||
          msg.goAway
        ) {
          await opts.callbacks.onmessage(msg);
        }
      },
      onerror: (e: ErrorEvent) => opts.callbacks.onerror({ message: e.message }),
      onclose: (e: CloseEvent) => opts.callbacks.onclose(e.reason ?? ""),
    },
  });

  return wrapSession(rawSession);
}
