import { config, updateAppConfig, type AppLanguage } from "../config.ts";

const JSON_HEADERS = { "Content-Type": "application/json" };

function jsonOk(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

function jsonErr(msg: string, status = 400): Response {
  return new Response(JSON.stringify({ error: msg }), { status, headers: JSON_HEADERS });
}

export async function handleConfig(req: Request): Promise<Response> {
  if (req.method === "GET") {
    return jsonOk({ language: config.app.language });
  }

  if (req.method === "PATCH") {
    try {
      const body = (await req.json()) as { language?: string };
      const lang = body?.language;
      if (lang !== "zh-CN" && lang !== "en") {
        return jsonErr("language must be 'zh-CN' or 'en'");
      }
      updateAppConfig({ language: lang as AppLanguage });
      return jsonOk({ language: config.app.language });
    } catch {
      return jsonErr("Invalid JSON body");
    }
  }

  return new Response(null, { status: 405 });
}
