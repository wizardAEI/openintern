/**
 * Public API barrel — re-exports all symbols that external modules depend on.
 *
 * Consumers (liveProxy.ts, routes/chat.ts, …) continue to import from
 * "./gemini.ts" and are unaffected by the internal refactor.
 */

export type { ChatMessage, ChatResponse, UserAttachment } from "./model/client.ts";

export { chat } from "./agents/chatAgent.ts";
export { endMeetingMemoryAgent } from "./agents/memoryAgent.ts";

export { annotateImage, describeScreenshot } from "./tasks/vision.ts";
export { summarizeTranscript, generateFinalSummary } from "./tasks/summarize.ts";
