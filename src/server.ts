import { join } from "path";
import { existsSync } from "fs";
import { handleChat } from "./routes/chat.ts";
import { handleConfig } from "./routes/config.ts";
import { handleMemory } from "./routes/memory.ts";
import {
  createMeetingSession,
  sendAudioToSession,
  sendVideoToSession,
  endMeetingSession,
  addUserTranscript,
  sendScreenshotToSession,
} from "./services/agents/meetingAgent.ts";
import { config } from "./config.ts";

const PORT = config.server.port;
const PUBLIC_DIR = join(process.cwd(), "public");
const INDEX_HTML = join(PUBLIC_DIR, "index.html");

function serveStatic(pathname: string): Response | null {
  const filePath = join(PUBLIC_DIR, pathname);
  if (!filePath.startsWith(PUBLIC_DIR)) return null;
  if (!existsSync(filePath)) return null;
  return new Response(Bun.file(filePath));
}

function serveSPA(): Response {
  return new Response(Bun.file(INDEX_HTML));
}

const server = Bun.serve({
  port: PORT,

  fetch(req, server) {
    const url = new URL(req.url);
    const pathname = url.pathname;

    if (pathname === "/ws/meeting") {
      const upgraded = server.upgrade(req, {
        data: { type: "meeting" },
      });
      if (!upgraded) {
        return new Response("WebSocket upgrade failed", { status: 400 });
      }
      return undefined;
    }

    if (pathname === "/api/chat") return handleChat(req);
    if (pathname === "/api/config") return handleConfig(req);
    if (pathname.startsWith("/api/memory")) return handleMemory(req);

    if (pathname.startsWith("/api/")) {
      return new Response(JSON.stringify({ error: "Not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Static assets (dist, logo, etc.)
    if (pathname.includes(".")) {
      const staticResponse = serveStatic(pathname);
      if (staticResponse) return staticResponse;
      return new Response("Not Found", { status: 404 });
    }

    // All other routes → SPA
    return serveSPA();
  },

  websocket: {
    open(ws) {
      const sessionId = crypto.randomUUID();
      (ws.data as Record<string, unknown>).sessionId = sessionId;
      console.log(`[WS] Client connected, session: ${sessionId}`);

      createMeetingSession(ws as import("bun").ServerWebSocket<unknown>, sessionId).catch(
        (err) => {
          console.error("[WS] Failed to create meeting session:", err);
          ws.send(
            JSON.stringify({ type: "error", message: "Failed to start meeting" })
          );
        }
      );
    },

    message(ws, message) {
      const sessionId = (ws.data as Record<string, unknown>).sessionId as string;

      try {
        const data =
          typeof message === "string"
            ? JSON.parse(message)
            : JSON.parse(Buffer.from(message as ArrayBuffer).toString());

        switch (data.type) {
          case "audio":
            sendAudioToSession(sessionId, data.data, data.mimeType);
            break;

          case "video":
            sendVideoToSession(sessionId, data.data, data.mimeType);
            break;

          case "transcript":
            addUserTranscript(sessionId, data.text);
            break;

          case "screenshot":
            sendScreenshotToSession(
              sessionId,
              data.data as string,
              (data.mimeType as string) || "image/jpeg"
            ).then((filename) => {
              if (filename) {
                ws.send(JSON.stringify({ type: "screenshot_saved", filename }));
              }
            }).catch((err) => {
              console.error("[WS] Screenshot error:", err);
            });
            break;

          case "end_meeting":
            endMeetingSession(sessionId).then(() => {
              console.log(`[WS] Meeting ended for session ${sessionId}`);
            });
            break;

          default:
            console.warn(`[WS] Unknown message type: ${data.type}`);
        }
      } catch (err) {
        console.error("[WS] Failed to parse message:", err);
      }
    },

    close(ws) {
      const sessionId = (ws.data as Record<string, unknown>).sessionId as string;
      console.log(`[WS] Client disconnected, session: ${sessionId}`);
      endMeetingSession(sessionId).catch((err) => {
        console.error("[WS] Error ending session on disconnect:", err);
      });
    },
  },
});

console.log(`
╔══════════════════════════════════════╗
║        openInter Agent APP           ║
║                                      ║
║  🚀 Server: http://localhost:${PORT}   ║
║  📋 Meeting:  /meeting               ║
║  💬 Chat:     /chat                  ║
╚══════════════════════════════════════╝
`);
