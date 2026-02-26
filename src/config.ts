import { parse, stringify } from "smol-toml";
import { readFileSync, writeFileSync } from "fs";
import { join } from "path";

export type AppLanguage = "zh-CN" | "en";

interface Config {
  server: {
    port: number;
  };
  api: {
    gemini_api_key: string;
  };
  app: {
    language: AppLanguage;
  };
  models: {
    chat: string;
    /** 思考等级：low | medium | high，仅对支持 thinking 的 chat 模型生效，默认 low */
    chat_thinking?: "low" | "medium" | "high";
    image: string;
    live: string;
  };
  live: {
    voice_name: string;
    media_resolution: "low" | "medium" | "high";
    context_trigger_tokens: number;
    context_target_tokens: number;
  };
}

const configPath = join(process.cwd(), "config.toml");

function loadConfig(): Config {
  const raw = readFileSync(configPath, "utf-8");
  const parsed = parse(raw) as Record<string, unknown>;
  const lang = parsed.app && typeof (parsed.app as Record<string, string>).language === "string"
    ? (parsed.app as Record<string, string>).language
    : "zh-CN";
  return {
    ...parsed,
    app: {
      language: (lang === "en" ? "en" : "zh-CN") as AppLanguage,
    },
  } as Config;
}

export const config = loadConfig();

/** Update [app] in config.toml and in-memory config. Only safe fields (e.g. language) are writable. */
export function updateAppConfig(patch: { language?: AppLanguage }): void {
  if (!patch.language || (patch.language !== "zh-CN" && patch.language !== "en")) return;
  const raw = readFileSync(configPath, "utf-8");
  const obj = parse(raw) as Record<string, unknown>;
  if (!obj.app || typeof obj.app !== "object") obj.app = {};
  (obj.app as Record<string, string>).language = patch.language;
  writeFileSync(configPath, stringify(obj), "utf-8");
  config.app.language = patch.language;
}
