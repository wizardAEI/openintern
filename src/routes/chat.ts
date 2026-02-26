import { chat, type ChatMessage } from "../services/gemini.ts";

const MAX_ATTACHMENTS = 5;
const ALLOWED_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"];

export async function handleChat(req: Request): Promise<Response> {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  let body: {
    message: string;
    history?: ChatMessage[];
    attachments?: { base64: string; mimeType: string; filename?: string }[];
  };
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const { message, history = [], attachments } = body;

  const hasText = message?.trim().length > 0;
  const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
  if (!hasText && !hasAttachments) {
    return new Response(
      JSON.stringify({ error: "Message or at least one attachment is required" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  if (hasAttachments) {
    if (attachments.length > MAX_ATTACHMENTS) {
      return new Response(
        JSON.stringify({ error: `At most ${MAX_ATTACHMENTS} attachments allowed` }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }
    for (let i = 0; i < attachments.length; i++) {
      const a = attachments[i];
      if (!a.base64?.trim()) {
        return new Response(
          JSON.stringify({ error: `Attachment ${i + 1}: base64 is required` }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        );
      }
      if (!ALLOWED_MIME_TYPES.includes(a.mimeType)) {
        return new Response(
          JSON.stringify({ error: `Attachment ${i + 1}: allowed types are ${ALLOWED_MIME_TYPES.join(", ")}` }),
          { status: 400, headers: { "Content-Type": "application/json" } }
        );
      }
    }
  }

  try {
    const normalizedAttachments = hasAttachments
      ? attachments.map((a) => ({ base64: a.base64, mimeType: a.mimeType, filename: a.filename }))
      : undefined;
    const result = await chat(history, message?.trim() ?? "", normalizedAttachments);
    return new Response(
      JSON.stringify({
        text: result.text,
        imageBase64: result.imageBase64,
        imageMimeType: result.imageMimeType,
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Chat error:", error);
    const errMsg = error instanceof Error ? error.message : "Unknown error";
    return new Response(JSON.stringify({ error: errMsg }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}
