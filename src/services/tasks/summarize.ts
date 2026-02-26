/**
 * Summarization tasks — one-shot LLM calls for meeting transcript summaries.
 */

import { getAIClient, chatModel, chatConfig } from "../model/client.ts";
import { config } from "../../config.ts";

function getOutputLanguageLine(): string {
  const lang = config.app.language === "en" ? "English" : "Chinese (Simplified, zh-CN)";
  return `Write the summary in ${lang} only.`;
}

export async function summarizeTranscript(transcript: string): Promise<string> {
  const ai = getAIClient();

  const prompt = `Below is a segment of meeting dialogue. Summarize the main points in 3-5 sentences in natural language. Output only the summary text; no categories, no bullet list, no JSON.

${getOutputLanguageLine()}

${transcript}`;

  const response = await ai.models.generateContent({
    model: chatModel(),
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    config: chatConfig(),
  });

  return response.text?.trim() ?? "";
}

export async function generateFinalSummary(fullTranscript: string): Promise<string> {
  const ai = getAIClient();

  const prompt = `Below is the full meeting transcript. Produce a concise meeting summary for display (5-8 sentences) in natural language. Output only the summary text; no categories, no bullet list, no JSON.

${getOutputLanguageLine()}

${fullTranscript}`;

  const response = await ai.models.generateContent({
    model: chatModel(),
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    config: chatConfig(),
  });

  return response.text?.trim() ?? "";
}
