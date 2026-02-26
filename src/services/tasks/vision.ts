/**
 * Vision tasks — one-shot image operations that don't require an agent loop.
 */

import { getAIClient, chatModel, chatConfig, imageModel, type ChatResponse } from "../model/client.ts";
import { config } from "../../config.ts";

const FALLBACK_CAPTION = { "zh-CN": "会议截图", en: "Screenshot" } as const;

export async function annotateImage(
  imageBase64: string,
  mimeType: string,
  instruction: string
): Promise<ChatResponse> {
  const ai = getAIClient();

  const response = await ai.models.generateContent({
    model: imageModel(),
    contents: [
      {
        role: "user",
        parts: [
          { text: instruction },
          { inlineData: { data: imageBase64, mimeType } },
        ],
      },
    ],
    config: { responseModalities: ["TEXT", "IMAGE"] },
  });

  let text = "";
  let imageBase64Out: string | undefined;
  let imageMimeTypeOut: string | undefined;

  for (const part of response.candidates?.[0]?.content?.parts ?? []) {
    if (part.text) text += part.text;
    else if (part.inlineData) {
      imageBase64Out = part.inlineData.data ?? undefined;
      imageMimeTypeOut = part.inlineData.mimeType ?? undefined;
    }
  }

  return { text, imageBase64: imageBase64Out, imageMimeType: imageMimeTypeOut };
}

export async function describeScreenshot(
  imageBase64: string,
  mimeType: string
): Promise<string> {
  const ai = getAIClient();
  const lang = config.app.language === "en" ? "English" : "Chinese (Simplified)";
  const fallback = FALLBACK_CAPTION[config.app.language];

  try {
    const response = await ai.models.generateContent({
      model: chatModel(),
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `In one short sentence (under 40 words), describe the main content of this screenshot. Focus on the most important information. Do not say things like "this is a screenshot". Write the description in ${lang} only.`,
            },
            { inlineData: { data: imageBase64, mimeType } },
          ],
        },
      ],
      config: chatConfig(),
    });
    return response.text?.trim() ?? fallback;
  } catch {
    return fallback;
  }
}
