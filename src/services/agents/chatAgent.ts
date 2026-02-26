/**
 * Chat Agent — answers user questions using memory + image tools.
 *
 * Uses a dedicated loop (rather than the generic agentLoop) because image tool
 * results may carry binary image data that must be threaded through to the
 * final ChatResponse.
 */

import { getAIClient, chatModel, chatConfig, contentsFromChat, type Content, type ChatMessage, type ChatResponse, type UserAttachment } from "../model/client.ts";
import { readIndex } from "../../memory/manager.ts";
import { config } from "../../config.ts";
import { memoryToolDeclarations, executeMemoryTool, MEMORY_TOOL_NAMES } from "./tools/memoryTools.ts";
import { imageToolDeclarations, executeImageTool, IMAGE_TOOL_NAMES } from "./tools/imageTools.ts";

const SYSTEM_PROMPT = `You are an intelligent AI assistant named Intern with memory and image capabilities. You can use tools to accomplish various tasks.

[Memory tools]
- list_topics(): list all knowledge topics
- read_topic(name): read a topic's full content
- write_topic(name, title, content, mode): write or append/replace a topic file (mode: append | replace). After creating a new topic, use update_index with add_topic_entry to add it to the memory index
- update_index(action, ...): maintain the memory index. action can be replace_unified/append_unified (unified memory), add_topic_entry (new topic entry), set_topic_overview (update a topic's overview)

[Image tools]
- list_screenshots(): list all meeting screenshots (index, description, time; no image data)
- understand_image(screenshot_index, question): analyze a screenshot and answer the question (0 = latest)
- edit_image(screenshot_index, instruction): edit a screenshot (e.g. add arrows, labels); the edited image will be shown to the user
- generate_image(prompt): generate a new image from a text description

[Guidelines]
1. Prefer querying relevant memory topics before answering
2. When the user asks to "analyze screenshot" or "look at this image", first call list_screenshots(), then understand_image
3. When the user asks to "annotate" or "edit screenshot", confirm with list_screenshots then call edit_image
4. After all tool calls and a complete answer, stop calling tools and give your final reply
5. Reply in a professional, friendly tone. IMPORTANT: Use the configured output language for your final reply (see the last line of this instruction)

[Reply format] In your final reply to the user: do not include internal notes like "index", "index N", "(Note: ...)", "System has ..."; do not output Markdown image syntax (![...](...)) or screenshot filenames; describe screenshot content in natural language only.`;

const ALL_TOOLS = [
  { functionDeclarations: [...memoryToolDeclarations(), ...imageToolDeclarations()] },
];

/** 清洗最终回复：去掉内部说明、索引、Markdown 图片链接等，避免暴露给用户 */
function sanitizeReplyText(text: string): string {
  let out = text
    // 去掉（注：……）整句或整段
    .replace(/\s*[（(]注[：:][^）)]*[）)]\s*/g, " ")
    // 去掉「索引为 N」「索引 N」等
    .replace(/\s*索引\s*为?\s*\d+\s*/g, " ")
    .replace(/\s*索引\s*\d+\s*/g, " ")
    // 去掉 Markdown 图片语法 ![...](...)，整行或单独
    .replace(/\s*!\[[^\]]*\]\([^)]*\)\s*/g, " ")
    .replace(/\n\s*!\[[^\]]*\]\([^)]*\)\s*\n/g, "\n");
  return out.replace(/\n{3,}/g, "\n\n").trim();
}

const MAX_ITERATIONS = 16;

export async function chat(
  messages: ChatMessage[],
  userMessage: string,
  userAttachments?: UserAttachment[]
): Promise<ChatResponse> {
  const ai = getAIClient();

  const indexContent = await readIndex();
  const outputLang = config.app.language === "en" ? "English" : "Chinese (Simplified, zh-CN)";
  const systemInstruction = `${SYSTEM_PROMPT}

Configured output language: ${outputLang}. You must use this language for your final reply to the user.

[Memory index]
${indexContent}`;

  const contents = contentsFromChat(messages, userMessage, userAttachments);

  let pendingImage: { base64: string; mimeType: string } | null = null;

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const response = await ai.models.generateContent({
      model: chatModel(),
      contents,
      config: { ...chatConfig(), systemInstruction, tools: ALL_TOOLS },
    });

    const candidate = response.candidates?.[0];
    if (!candidate) break;

    const parts = candidate.content?.parts ?? [];
    const fnCallParts = parts.filter((p) => p.functionCall);

    contents.push({ role: "model", parts });

    if (fnCallParts.length === 0) {
      const rawText = parts.map((p) => p.text ?? "").join("").trim();
      return {
        text: sanitizeReplyText(rawText),
        imageBase64: pendingImage?.base64,
        imageMimeType: pendingImage?.mimeType,
      };
    }

    const responseParts: Content["parts"] = [];
    for (const part of fnCallParts) {
      const fc = part.functionCall!;
      const fcName = fc.name ?? "";
      const fcArgs = (fc.args ?? {}) as Record<string, unknown>;

      let toolOutput: string;

      if (MEMORY_TOOL_NAMES.has(fcName)) {
        toolOutput = await executeMemoryTool(fcName, fcArgs as Record<string, string>);
      } else if (IMAGE_TOOL_NAMES.has(fcName)) {
        const result = await executeImageTool(fcName, fcArgs);
        toolOutput = result.text;
        if (result.image) pendingImage = result.image;
      } else {
        toolOutput = `未知工具: ${fcName}`;
      }

      responseParts.push({
        functionResponse: {
          name: fcName,
          response: { output: toolOutput },
        },
      });
    }

    contents.push({ role: "user", parts: responseParts });
  }

  return { text: "" };
}
