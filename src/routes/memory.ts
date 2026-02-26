import {
  readIndex,
  writeIndex,
  clearMemory,
  listScreenshotFilenames,
  getScreenshotByFilename,
  listTopics,
  readTopic,
  overwriteTopic,
  writeTopic,
  addTopicEntryToIndex,
  deleteTopic,
  deleteAsset,
  replaceAsset,
  saveScreenshot,
} from "../memory/manager.ts";

const JSON_HEADERS = { "Content-Type": "application/json" };

function jsonOk(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

function jsonErr(msg: string, status = 500): Response {
  return new Response(JSON.stringify({ error: msg }), { status, headers: JSON_HEADERS });
}

export async function handleMemory(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const pathname = url.pathname;

  // GET /api/memory/topics — list all topics with content
  if (pathname === "/api/memory/topics" && req.method === "GET") {
    try {
      const topics = await listTopics();
      const result = await Promise.all(
        topics.map(async (t) => ({
          name: t.name,
          title: t.title,
          content: await readTopic(t.name),
        }))
      );
      return jsonOk({ topics: result });
    } catch {
      return jsonErr("Failed to list topics");
    }
  }

  // PUT /api/memory/topics/:name — overwrite a topic
  const topicMatch = pathname.match(/^\/api\/memory\/topics\/([^/]+)$/);
  if (topicMatch) {
    const name = decodeURIComponent(topicMatch[1]);

    if (req.method === "PUT") {
      try {
        const { content } = await req.json() as { content: string };
        await overwriteTopic(name, content);
        return jsonOk({ success: true });
      } catch (err) {
        return jsonErr(err instanceof Error ? err.message : "Failed to update topic", 400);
      }
    }

    if (req.method === "DELETE") {
      try {
        await deleteTopic(name);
        return jsonOk({ success: true });
      } catch (err) {
        return jsonErr(err instanceof Error ? err.message : "Failed to delete topic", 400);
      }
    }
  }

  // POST /api/memory/topics — create a new topic
  if (pathname === "/api/memory/topics" && req.method === "POST") {
    try {
      const { name, title, content } = await req.json() as { name: string; title: string; content?: string };
      if (!name?.trim()) return jsonErr("name is required", 400);
      const safeName = name.trim().toLowerCase().replace(/\s+/g, "_").replace(/[^a-z0-9_]/g, "");
      if (!safeName) return jsonErr("Invalid topic name", 400);
      const finalTitle = (title?.trim() || safeName);
      await writeTopic(safeName, finalTitle, (content?.trim() || ""), "append");
      await addTopicEntryToIndex(safeName, finalTitle);
      return jsonOk({ success: true, name: safeName });
    } catch (err) {
      return jsonErr(err instanceof Error ? err.message : "Failed to create topic", 400);
    }
  }

  // GET /api/memory/assets — list screenshot filenames
  if (pathname === "/api/memory/assets" && req.method === "GET") {
    try {
      const filenames = listScreenshotFilenames();
      return jsonOk({ filenames });
    } catch {
      return jsonErr("Failed to list assets");
    }
  }

  // POST /api/memory/assets — upload new screenshot
  if (pathname === "/api/memory/assets" && req.method === "POST") {
    try {
      const { base64, mimeType, caption } = await req.json() as { base64: string; mimeType?: string; caption?: string };
      if (!base64) return jsonErr("base64 is required", 400);
      const filename = await saveScreenshot(base64, mimeType || "image/png", caption?.trim() || "");
      return jsonOk({ success: true, filename });
    } catch (err) {
      return jsonErr(err instanceof Error ? err.message : "Failed to upload asset", 400);
    }
  }

  // GET/PUT/DELETE /api/memory/assets/:filename
  const assetMatch = pathname.match(/^\/api\/memory\/assets\/([^/]+)$/);
  if (assetMatch) {
    const filename = decodeURIComponent(assetMatch[1]);

    if (req.method === "GET") {
      try {
        const shot = await getScreenshotByFilename(filename);
        if (!shot) return jsonErr("Not found", 404);
        return jsonOk(shot);
      } catch {
        return jsonErr("Failed to read asset");
      }
    }

    if (req.method === "DELETE") {
      try {
        await deleteAsset(filename);
        return jsonOk({ success: true });
      } catch (err) {
        return jsonErr(err instanceof Error ? err.message : "Failed to delete asset", 400);
      }
    }

    if (req.method === "PUT") {
      try {
        const { base64, mimeType } = await req.json() as { base64: string; mimeType?: string };
        await replaceAsset(filename, base64, mimeType);
        return jsonOk({ success: true });
      } catch (err) {
        return jsonErr(err instanceof Error ? err.message : "Failed to replace asset", 400);
      }
    }
  }

  // GET /api/memory — return the index content
  if (pathname === "/api/memory" && req.method === "GET") {
    try {
      const content = await readIndex();
      return jsonOk({ content });
    } catch (error) {
      console.error("Memory read error:", error);
      return jsonErr("Failed to read memory");
    }
  }

  // PUT /api/memory — overwrite the full index content
  if (pathname === "/api/memory" && req.method === "PUT") {
    try {
      const { content } = await req.json() as { content: string };
      if (typeof content !== "string") return jsonErr("content must be a string", 400);
      await writeIndex(content);
      return jsonOk({ success: true });
    } catch (err) {
      return jsonErr(err instanceof Error ? err.message : "Failed to update index", 400);
    }
  }

  // DELETE /api/memory — clear all memory
  if (pathname === "/api/memory" && req.method === "DELETE") {
    try {
      await clearMemory();
      return jsonOk({ success: true });
    } catch (error) {
      console.error("Memory clear error:", error);
      return jsonErr("Failed to clear memory");
    }
  }

  return new Response("Method Not Allowed", { status: 405 });
}
