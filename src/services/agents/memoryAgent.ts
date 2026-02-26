/**
 * Memory Write Agent — stores meeting transcripts into the memory system.
 */

import { chatModel } from "../model/client.ts";
import { readIndex } from "../../memory/manager.ts";
import { config } from "../../config.ts";
import { memoryToolSet, executeMemoryTool } from "./tools/memoryTools.ts";
import { runAgentLoop } from "./agentLoop.ts";

function getDateLocale(): string {
  return config.app.language === "en" ? "en-US" : "zh-CN";
}

async function buildMemorySystemPrompt(): Promise<string> {
  const indexContent = await readIndex();
  const outputLang = config.app.language === "en" ? "English" : "Chinese (Simplified, zh-CN)";
  const dateLabel = config.app.language === "en" ? "Update" : "更新";
  const dateStr = new Date().toLocaleDateString(getDateLocale());
  return `You are a professional meeting-memory assistant. Your task is to classify meeting content and store it in the memory system. Write all topic titles, content, and date labels in the configured output language: ${outputLang}.

[Memory index]
${indexContent}

Workflow:
1. Use the unified memory and topic index above to understand the existing knowledge base
2. Decide which topics to create or update based on the meeting content
3. Write topic content: call write_topic(name, title, content, mode) with mode append or replace
4. For new topics: after write_topic, call update_index(action="add_topic_entry", topic_name=..., title=..., overview=...) to add the topic to the index; otherwise it will not appear
5. To update unified memory or a topic overview, use update_index: replace_unified/append_unified, or set_topic_overview

Classification:
- Group similar information into the same topic (e.g. product features→product_docs, Q&A→qa, pricing→pricing, tech→tech_notes)
- Use lowercase English with underscores for topic names; titles can be in the configured language
- Include clear date labels and structure (Markdown headings/lists). For new or updated sections use a heading like "## ${dateStr} ${dateLabel}"`;
}

export async function endMeetingMemoryAgent(
  fullTranscript: string,
  onProgress?: (message: string) => void
): Promise<void> {
  const systemPrompt = await buildMemorySystemPrompt();

  function progressForTool(name: string, args: Record<string, string>): string {
    switch (name) {
      case "list_topics":
        return "正在列出已有主题…";
      case "read_topic":
        return `正在读取主题「${args?.name ?? "..."}」…`;
      case "write_topic":
        return `正在写入主题「${args?.title || args?.name || "..."}」…`;
      case "update_index":
        return `正在更新记忆入口（${args?.action ?? "..."}）…`;
      default:
        return "正在整理会议内容…";
    }
  }

  await runAgentLoop({
    systemPrompt,
    initialContents: [
      {
        role: "user",
        parts: [{ text: `Please organize the following meeting transcript and store it in the memory system (use the configured output language for all written content):\n\n${fullTranscript}` }],
      },
    ],
    tools: memoryToolSet(),
    executor: async (name, args) => {
      const msg = progressForTool(name, args as Record<string, string>);
      onProgress?.(msg);
      return executeMemoryTool(name, args as Record<string, string>);
    },
    model: chatModel(),
    maxIterations: 12,
  });
}
