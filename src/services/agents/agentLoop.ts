/**
 * Generic agentic loop — drives a tool-calling conversation until the model
 * stops calling tools or the iteration limit is reached.
 *
 * Callers supply:
 *   - systemPrompt    : the agent's persona / instructions
 *   - initialContents : seed messages
 *   - tools           : Tool[] passed to the model
 *   - executor        : maps (toolName, args) → text result (string)
 *   - model           : model identifier string
 *   - maxIterations   : optional cap (default 12)
 */

import { getAIClient, type Content, type Tool, chatConfig } from "../model/client.ts";

export interface AgentLoopOptions {
  systemPrompt: string;
  initialContents: Content[];
  tools: Tool[];
  executor: (name: string, args: Record<string, unknown>) => Promise<string>;
  model: string;
  maxIterations?: number;
}

export async function runAgentLoop(opts: AgentLoopOptions): Promise<string> {
  const {
    systemPrompt,
    initialContents,
    tools,
    executor,
    model,
    maxIterations = 12,
  } = opts;

  const ai = getAIClient();
  const messages: Content[] = [...initialContents];

  for (let i = 0; i < maxIterations; i++) {
    // #region agent log
    fetch("http://127.0.0.1:7651/ingest/d161f76d-93f4-4bd2-9654-86cd6bdc2a1a", { method: "POST", headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "f3b41b" }, body: JSON.stringify({ sessionId: "f3b41b", location: "agentLoop.ts:runAgentLoop", message: "iteration start", data: { iteration: i, maxIterations }, timestamp: Date.now(), hypothesisId: "B,E" }) }).catch(() => {});
    // #endregion
    const response = await ai.models.generateContent({
      model,
      contents: messages,
      config: { ...chatConfig(), systemInstruction: systemPrompt, tools },
    });

    const candidate = response.candidates?.[0];
    const parts = candidate?.content?.parts ?? [];
    const fnCallParts = parts.filter((p) => p.functionCall);
    const toolNames = fnCallParts.map((p) => p.functionCall?.name ?? "").filter(Boolean);
    // #region agent log
    fetch("http://127.0.0.1:7651/ingest/d161f76d-93f4-4bd2-9654-86cd6bdc2a1a", { method: "POST", headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "f3b41b" }, body: JSON.stringify({ sessionId: "f3b41b", location: "agentLoop.ts:after generateContent", message: "response", data: { hasCandidate: !!candidate, partsCount: parts.length, fnCallCount: fnCallParts.length, toolNames }, timestamp: Date.now(), hypothesisId: "B,C,E" }) }).catch(() => {});
    // #endregion
    if (!candidate) break;

    messages.push({ role: "model", parts });

    if (fnCallParts.length === 0) {
      const textOut = parts.map((p) => p.text ?? "").join("").trim();
      // #region agent log
      fetch("http://127.0.0.1:7651/ingest/d161f76d-93f4-4bd2-9654-86cd6bdc2a1a", { method: "POST", headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "f3b41b" }, body: JSON.stringify({ sessionId: "f3b41b", location: "agentLoop.ts:return no tools", message: "exiting no fn calls", data: { textLen: textOut.length }, timestamp: Date.now(), hypothesisId: "C,E" }) }).catch(() => {});
      // #endregion
      return textOut;
    }

    const responseParts: Content["parts"] = [];
    for (const part of fnCallParts) {
      const fc = part.functionCall!;
      const result = await executor(
        fc.name ?? "",
        (fc.args ?? {}) as Record<string, unknown>
      );
      responseParts.push({
        functionResponse: {
          name: fc.name ?? "",
          response: { output: result },
        },
      });
    }

    messages.push({ role: "user", parts: responseParts });
  }

  // #region agent log
  fetch("http://127.0.0.1:7651/ingest/d161f76d-93f4-4bd2-9654-86cd6bdc2a1a", { method: "POST", headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "f3b41b" }, body: JSON.stringify({ sessionId: "f3b41b", location: "agentLoop.ts:loop exit", message: "exhausted iterations", data: {}, timestamp: Date.now(), hypothesisId: "E" }) }).catch(() => {});
  // #endregion
  return "";
}
