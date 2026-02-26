import { existsSync, mkdirSync, readdirSync } from "fs";
import { unlink } from "fs/promises";
import { join } from "path";
import { config } from "../config.ts";

const DATA_DIR = join(process.cwd(), "data");
const INDEX_FILE = join(DATA_DIR, "index.md");
const TOPICS_DIR = join(DATA_DIR, "topics");
const ASSETS_DIR = join(DATA_DIR, "assets");

/** 记忆入口文件中的章节标题（与 INDEX_TEMPLATE 一致） */
const SECTION_UNIFIED = "## 统一记忆";
const SECTION_TOPICS = "## 主题索引";
const SECTION_SCREENSHOTS = "## 截图素材";

const INDEX_TEMPLATE = `# 记忆入口

> 此文件是记忆系统的入口：上方的「统一记忆」存放人设、工作职责、产品/业务基本信息等笼统且统一的记忆；「主题索引」列出各场景主题（如 QA、定价、BUG）及概述；文末为截图素材清单。由 Intern AI 自动维护。

${SECTION_UNIFIED}

（在此填写当前人设、工作职责、产品或业务基本信息等。可多段，支持 Markdown。）

${SECTION_TOPICS}

（暂无。新建主题时会自动在此列出，可在此补充各主题的概述。）

${SECTION_SCREENSHOTS}

（暂无）
`;

function ensureDirs(): void {
  for (const dir of [DATA_DIR, TOPICS_DIR, ASSETS_DIR]) {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  }
}

function ensureIndex(): void {
  ensureDirs();
  if (!existsSync(INDEX_FILE)) {
    Bun.write(INDEX_FILE, INDEX_TEMPLATE);
  }
}

// ── Index ──────────────────────────────────────────────────────────────────

export async function readIndex(): Promise<string> {
  ensureIndex();
  return await Bun.file(INDEX_FILE).text();
}

/** 覆盖整个索引文件内容（用于前端直接编辑） */
export async function writeIndex(content: string): Promise<void> {
  ensureDirs();
  await Bun.write(INDEX_FILE, content);
}

/** 只改写「统一记忆」段落内容，不碰主题索引与截图区块 */
export async function updateUnifiedMemory(
  content: string,
  mode: "replace" | "append"
): Promise<void> {
  let index = await readIndex();
  const re = new RegExp(
    `(${SECTION_UNIFIED.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\n\\n)([\\s\\S]*?)(\\n\\n${SECTION_TOPICS.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`
  );
  const match = index.match(re);
  if (!match) return;
  const [, prefix, body, suffix] = match;
  const newBody = mode === "replace" ? content.trim() : (body.trimEnd() + "\n\n" + content).trim();
  index = index.replace(re, `${prefix}${newBody}${suffix}`);
  await Bun.write(INDEX_FILE, index);
}

/** 在「主题索引」中新增一行；若已存在则 no-op。overview 可选。 */
export async function addTopicEntryToIndex(
  name: string,
  title: string,
  overview?: string
): Promise<string> {
  let index = await readIndex();
  if (index.includes(`topics/${name}.md`)) return "（该主题已在索引中）";
  const line = overview
    ? `- [${title}](topics/${name}.md) — ${overview}`
    : `- [${title}](topics/${name}.md)`;
  const placeholder = "（暂无。新建主题时会自动在此列出，可在此补充各主题的概述。）";
  if (index.includes(placeholder)) {
    index = index.replace(`${placeholder}\n\n${SECTION_SCREENSHOTS}`, `${line}\n\n${SECTION_SCREENSHOTS}`);
  } else {
    index = index.replace(
      new RegExp(`(${SECTION_TOPICS.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\n)([\\s\\S]*?)(\\n${SECTION_SCREENSHOTS.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`),
      (_, h, body, next) => `${h}${body.trimEnd()}\n${line}${next}`
    );
  }
  await Bun.write(INDEX_FILE, index);
  return "✓ 已加入主题索引";
}

/** 更新主题索引中某条的概述（保留链接与标题） */
export async function updateTopicOverview(topicName: string, overview: string): Promise<string> {
  let index = await readIndex();
  const topicRef = `topics/${topicName}.md`;
  if (!index.includes(topicRef)) return `（索引中未找到主题 "${topicName}"）`;
  const escaped = topicRef.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const lineRe = new RegExp(`^(- \\[)([^\\]]+)(\\]\\(${escaped}\\))( — [^\n]*)?$`, "m");
  const newLine = `$1$2$3 — ${overview}`;
  if (!lineRe.test(index)) return `（无法解析主题 "${topicName}" 的索引行）`;
  index = index.replace(lineRe, newLine);
  await Bun.write(INDEX_FILE, index);
  return "✓ 已更新概述";
}

/** 仅更新主题索引中的链接文字（标题） */
export async function updateTopicTitleInIndex(topicName: string, newTitle: string): Promise<string> {
  let index = await readIndex();
  const topicRef = `topics/${topicName}.md`;
  if (!index.includes(topicRef)) return `（索引中未找到主题 "${topicName}"）`;
  const escaped = topicRef.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const lineRe = new RegExp(`^(- \\[)[^\\]]+(\\]\\(${escaped}\\))( — [^\n]*)?$`, "m");
  const match = index.match(lineRe);
  if (!match) return `（无法解析主题 "${topicName}" 的索引行）`;
  const rest = match[3] ?? "";
  index = index.replace(lineRe, `$1${newTitle}$2${rest}`);
  await Bun.write(INDEX_FILE, index);
  return "✓ 已更新索引标题";
}

// ── Topics ─────────────────────────────────────────────────────────────────

export interface TopicInfo {
  name: string;
  title: string;
}

export async function listTopics(): Promise<TopicInfo[]> {
  ensureDirs();
  if (!existsSync(TOPICS_DIR)) return [];

  const files = readdirSync(TOPICS_DIR).filter((f) => f.endsWith(".md"));
  const topics: TopicInfo[] = [];

  for (const file of files) {
    const name = file.replace(/\.md$/, "");
    const content = await Bun.file(join(TOPICS_DIR, file)).text();
    const titleMatch = content.match(/^# (.+)/m);
    const title = titleMatch ? titleMatch[1].trim() : name;
    topics.push({ name, title });
  }

  return topics;
}

export async function readTopic(name: string): Promise<string> {
  ensureDirs();
  const filePath = join(TOPICS_DIR, `${name}.md`);
  if (!existsSync(filePath)) return `（主题 "${name}" 不存在）`;
  return await Bun.file(filePath).text();
}

export async function writeTopic(
  name: string,
  title: string,
  content: string,
  mode: "append" | "replace" = "append"
): Promise<void> {
  ensureDirs();
  const filePath = join(TOPICS_DIR, `${name}.md`);
  const isNew = !existsSync(filePath);

  if (isNew) {
    if (mode === "replace") {
      await Bun.write(filePath, content.trimEnd() + "\n");
    } else {
      await Bun.write(filePath, `# ${title}\n\n${content}\n`);
    }
  } else {
    if (mode === "replace") {
      await overwriteTopic(name, content);
    } else {
      const existing = await Bun.file(filePath).text();
      await Bun.write(filePath, existing.trimEnd() + `\n\n---\n\n${content}\n`);
    }
  }
}

export async function overwriteTopic(name: string, content: string): Promise<void> {
  ensureDirs();
  const filePath = join(TOPICS_DIR, `${name}.md`);
  if (!existsSync(filePath)) throw new Error(`Topic "${name}" does not exist`);
  await Bun.write(filePath, content);
}

/** 删除主题文件并从索引中移除该主题条目 */
export async function deleteTopic(name: string): Promise<void> {
  ensureDirs();
  const filePath = join(TOPICS_DIR, `${name}.md`);
  if (!existsSync(filePath)) throw new Error(`Topic "${name}" does not exist`);
  await unlink(filePath);

  let index = await readIndex();
  const topicRef = `topics/${name}.md`;
  const lineRe = new RegExp(`^- \\[[^\\]]+\\]\\(${topicRef.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\)( — [^\n]*)?\n?`, "m");
  index = index.replace(lineRe, "");
  await Bun.write(INDEX_FILE, index);
}

// ── Screenshots ────────────────────────────────────────────────────────────

export interface ScreenshotInfo {
  filename: string;
  base64: string;
  mimeType: string;
  caption: string;
}

export async function saveScreenshot(
  base64: string,
  mimeType: string,
  caption = "屏幕截图"
): Promise<string> {
  ensureDirs();
  const ext = mimeType.includes("png") ? "png" : "jpg";
  const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const filename = `screenshot_${ts}.${ext}`;
  const filePath = join(ASSETS_DIR, filename);

  const binary = Buffer.from(base64, "base64");
  await Bun.write(filePath, binary);

  const dateStr = new Date().toLocaleString(config.app.language === "en" ? "en-US" : "zh-CN");
  await addScreenshotToIndex(filename, caption, dateStr);

  return filename;
}

async function addScreenshotToIndex(
  filename: string,
  caption: string,
  datetime: string
): Promise<void> {
  let index = await readIndex();
  const entry = `- \`${filename}\` — ${caption}（${datetime}）`;
  if (index.includes(filename)) return;

  if (index.includes(`${SECTION_SCREENSHOTS}\n\n（暂无）`)) {
    index = index.replace(`${SECTION_SCREENSHOTS}\n\n（暂无）`, `${SECTION_SCREENSHOTS}\n\n${entry}`);
  } else {
    index = index.trimEnd() + `\n${entry}\n`;
  }
  await Bun.write(INDEX_FILE, index);
}

export async function getLatestScreenshots(n: number): Promise<ScreenshotInfo[]> {
  ensureDirs();
  if (!existsSync(ASSETS_DIR)) return [];

  const files = readdirSync(ASSETS_DIR)
    .filter((f) => f.startsWith("screenshot_") && (f.endsWith(".jpg") || f.endsWith(".png")))
    .sort()
    .slice(-n);

  const indexContent = await readIndex();
  const result: ScreenshotInfo[] = [];

  for (const file of files) {
    const filePath = join(ASSETS_DIR, file);
    const binary = await Bun.file(filePath).arrayBuffer();
    const base64 = Buffer.from(binary).toString("base64");
    const mimeType = file.endsWith(".png") ? "image/png" : "image/jpeg";
    const captionMatch = indexContent.match(
      new RegExp(`\`${file.replace(".", "\\.")}\` — ([^（\\n]+)`)
    );
    const caption = captionMatch ? captionMatch[1].trim() : "";
    result.push({ filename: file, base64, mimeType, caption });
  }

  return result;
}

export async function getScreenshotByFilename(
  filename: string
): Promise<ScreenshotInfo | null> {
  ensureDirs();
  const filePath = join(ASSETS_DIR, filename);
  if (!existsSync(filePath)) return null;

  const binary = await Bun.file(filePath).arrayBuffer();
  const base64 = Buffer.from(binary).toString("base64");
  const mimeType = filename.endsWith(".png") ? "image/png" : "image/jpeg";
  const indexContent = await readIndex();
  const captionMatch = indexContent.match(
    new RegExp(`\`${filename.replace(".", "\\.")}\` — ([^（\\n]+)`)
  );
  const caption = captionMatch ? captionMatch[1].trim() : "";

  return { filename, base64, mimeType, caption };
}

export function listScreenshotFilenames(): string[] {
  if (!existsSync(ASSETS_DIR)) return [];
  return readdirSync(ASSETS_DIR)
    .filter((f) => f.startsWith("screenshot_") && (f.endsWith(".jpg") || f.endsWith(".png")))
    .sort();
}

export async function deleteAsset(filename: string): Promise<void> {
  ensureDirs();
  const filePath = join(ASSETS_DIR, filename);
  if (!existsSync(filePath)) throw new Error(`Asset "${filename}" not found`);
  await unlink(filePath);

  let index = await readIndex();
  const lines = index.split("\n").filter((line) => !line.includes(`\`${filename}\``));
  await Bun.write(INDEX_FILE, lines.join("\n"));
}

export async function replaceAsset(
  filename: string,
  base64: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _mimeType?: string
): Promise<void> {
  ensureDirs();
  const filePath = join(ASSETS_DIR, filename);
  if (!existsSync(filePath)) throw new Error(`Asset "${filename}" not found`);
  const binary = Buffer.from(base64, "base64");
  await Bun.write(filePath, binary);
}

// ── Clear ──────────────────────────────────────────────────────────────────

export async function clearMemory(): Promise<void> {
  ensureDirs();

  if (existsSync(TOPICS_DIR)) {
    for (const f of readdirSync(TOPICS_DIR)) {
      await unlink(join(TOPICS_DIR, f)).catch(() => {});
    }
  }

  if (existsSync(ASSETS_DIR)) {
    for (const f of readdirSync(ASSETS_DIR)) {
      await unlink(join(ASSETS_DIR, f)).catch(() => {});
    }
  }

  await Bun.write(INDEX_FILE, INDEX_TEMPLATE);
}
