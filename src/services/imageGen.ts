import { GoogleGenAI } from "@google/genai";
import { config } from "../config.ts";

let client: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  if (!client) {
    const apiKey = config.api.gemini_api_key;
    if (!apiKey) throw new Error("gemini_api_key is not set in config.toml");
    client = new GoogleGenAI({ apiKey });
  }
  return client;
}

export interface GeneratedImage {
  base64: string;
  mimeType: string;
  description?: string;
}

export async function generateImage(prompt: string): Promise<GeneratedImage | null> {
  const ai = getClient();

  try {
    const response = await ai.models.generateContent({
      model: config.models.image,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: {
        responseModalities: ["TEXT", "IMAGE"],
      },
    });

    let description = "";
    let imageBase64 = "";
    let imageMimeType = "image/png";

    if (response.candidates && response.candidates[0]?.content?.parts) {
      for (const part of response.candidates[0].content.parts) {
        if (part.text) {
          description = part.text;
        } else if (part.inlineData) {
          imageBase64 = part.inlineData.data ?? "";
          imageMimeType = part.inlineData.mimeType ?? "image/png";
        }
      }
    }

    if (!imageBase64) return null;

    return {
      base64: imageBase64,
      mimeType: imageMimeType,
      description,
    };
  } catch (error) {
    console.error("Image generation error:", error);
    throw error;
  }
}

export async function generateImageWithMemoryContext(
  userRequest: string,
  memoryContext: string
): Promise<GeneratedImage | null> {
  const enrichedPrompt = `基于以下会议背景，${userRequest}

会议背景：${memoryContext.substring(0, 500)}`;

  return generateImage(enrichedPrompt);
}
