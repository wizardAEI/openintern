/**
 * Image tools — declarations exposed to the model + executor called by the agent loop.
 *
 * The executor returns ImageToolResult so that generated/edited images can be
 * surfaced to the caller without relying on shared mutable state.
 */

import { getAIClient, chatModel, chatConfig, imageModel } from "../../model/client.ts";
import { getLatestScreenshots } from "../../../memory/manager.ts";
import { FunctionDeclaration, Tool, Type } from "@google/genai";

// ── Declarations ──────────────────────────────────────────────────────────

export function imageToolDeclarations(): FunctionDeclaration[] {
  return [
    {
      name: "list_screenshots",
      description:
        "列出会议中保存的截图清单，返回每张图的索引（0 为最新）、文件名、描述。不返回图片数据本身。",
    },
    {
      name: "understand_image",
      description:
        "读取指定截图并分析其内容，回答关于该截图的问题。图片数据由系统内部加载，无需传入。",
      parameters: {
        type: Type.OBJECT,
        properties: {
          screenshot_index: {
            type: Type.NUMBER,
            description: "截图索引，0 表示最新截图，1 表示次新截图，以此类推",
          },
          question: {
            type: Type.STRING,
            description: "关于该截图需要回答的问题或分析要求",
          },
        },
        required: ["screenshot_index", "question"],
      },
    },
    {
      name: "edit_image",
      description:
        "对指定截图进行修改，如添加箭头、文字标注、高亮区域等。图片数据由系统内部加载，无需传入。修改后的图片将直接展示给用户。",
      parameters: {
        type: Type.OBJECT,
        properties: {
          screenshot_index: {
            type: Type.NUMBER,
            description: "截图索引，0 表示最新截图，1 表示次新截图，以此类推",
          },
          instruction: {
            type: Type.STRING,
            description: '对图片的修改指令，如"在右上角按钮处添加红色箭头标注"',
          },
        },
        required: ["screenshot_index", "instruction"],
      },
    },
    {
      name: "generate_image",
      description: "根据文字描述生成全新图片并展示给用户。",
      parameters: {
        type: Type.OBJECT,
        properties: {
          prompt: {
            type: Type.STRING,
            description: "图片生成的详细描述，越具体越好",
          },
        },
        required: ["prompt"],
      },
    },
  ];
}

export function imageToolSet(): Tool[] {
  return [{ functionDeclarations: imageToolDeclarations() }];
}

export const IMAGE_TOOL_NAMES = new Set([
  "list_screenshots",
  "understand_image",
  "edit_image",
  "generate_image",
]);

// ── Result type ───────────────────────────────────────────────────────────

export interface ImageToolResult {
  text: string;
  image?: { base64: string; mimeType: string };
}

// ── Executor ──────────────────────────────────────────────────────────────

export async function executeImageTool(
  name: string,
  args: Record<string, unknown>
): Promise<ImageToolResult> {
  const ai = getAIClient();

  if (name === "list_screenshots") {
    const shots = await getLatestScreenshots(10);
    if (shots.length === 0) return { text: "（暂无会议截图）" };
    const list = [...shots].reverse().map((s, i) => ({
      index: i,
      filename: s.filename,
      description: s.caption || "（无描述）",
    }));
    return { text: JSON.stringify(list, null, 2) };
  }

  if (name === "understand_image") {
    const idx = Number(args.screenshot_index ?? 0);
    const question = String(args.question ?? "请描述这张图片的内容");
    const shots = await getLatestScreenshots(10);
    const reversed = [...shots].reverse();
    const shot = reversed[idx];
    if (!shot) return { text: `（截图索引 ${idx} 不存在，共 ${reversed.length} 张）` };

    const response = await ai.models.generateContent({
      model: chatModel(),
      contents: [
        {
          role: "user",
          parts: [
            { text: question },
            { inlineData: { data: shot.base64, mimeType: shot.mimeType } },
          ],
        },
      ],
      config: chatConfig(),
    });
    const analysisText = response.text?.trim() ?? "（无法理解该图片）";
    // 同时返回该截图 base64，便于前端展示「正在说的这张图」
    return {
      text: analysisText,
      image: { base64: shot.base64, mimeType: shot.mimeType },
    };
  }

  if (name === "edit_image") {
    const idx = Number(args.screenshot_index ?? 0);
    const instruction = String(args.instruction ?? "");
    const shots = await getLatestScreenshots(10);
    const reversed = [...shots].reverse();
    const shot = reversed[idx];
    if (!shot) return { text: `（截图索引 ${idx} 不存在，共 ${reversed.length} 张）` };

    const response = await ai.models.generateContent({
      model: imageModel(),
      contents: [
        {
          role: "user",
          parts: [
            { text: instruction },
            { inlineData: { data: shot.base64, mimeType: shot.mimeType } },
          ],
        },
      ],
      config: { responseModalities: ["TEXT", "IMAGE"] },
    });

    let editText = "";
    let image: ImageToolResult["image"];
    for (const part of response.candidates?.[0]?.content?.parts ?? []) {
      if (part.text) editText += part.text;
      else if (part.inlineData?.data) {
        image = { base64: part.inlineData.data, mimeType: part.inlineData.mimeType ?? "image/png" };
      }
    }
    return image
      ? { text: `图片已修改完成。${editText}`.trim(), image }
      : { text: `图片修改失败：${editText || "模型未返回图片"}` };
  }

  if (name === "generate_image") {
    const prompt = String(args.prompt ?? "");
    const response = await ai.models.generateContent({
      model: imageModel(),
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: { responseModalities: ["TEXT", "IMAGE"] },
    });

    let genText = "";
    let image: ImageToolResult["image"];
    for (const part of response.candidates?.[0]?.content?.parts ?? []) {
      if (part.text) genText += part.text;
      else if (part.inlineData?.data) {
        image = { base64: part.inlineData.data, mimeType: part.inlineData.mimeType ?? "image/png" };
      }
    }
    return image
      ? { text: `图片已生成。${genText}`.trim(), image }
      : { text: `图片生成失败：${genText || "模型未返回图片"}` };
  }

  return { text: `未知图像工具: ${name}` };
}
