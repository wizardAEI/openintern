/**
 * Memory tools — declarations exposed to the model + executor called by the agent loop.
 */

import { Type, type FunctionDeclaration, type Tool } from "../../model/client.ts";
import {
  listTopics,
  readTopic,
  writeTopic,
  updateUnifiedMemory,
  addTopicEntryToIndex,
  updateTopicOverview,
} from "../../../memory/manager.ts";

// ── Declarations ──────────────────────────────────────────────────────────

export function memoryToolDeclarations(): FunctionDeclaration[] {
  return [
    {
      name: "list_topics",
      description: "列出所有已存在的记忆主题文件及其标题",
    },
    {
      name: "read_topic",
      description: "读取指定记忆主题的详细内容",
      parameters: {
        type: Type.OBJECT,
        properties: {
          name: {
            type: Type.STRING,
            description: "主题名称（文件名，不含 .md 后缀，如 product_docs、qa）",
          },
        },
        required: ["name"],
      },
    },
    {
      name: "write_topic",
      description:
        "写入或追加/替换记忆主题文件内容。不修改记忆入口；新建主题后需用 update_index 的 add_topic_entry 在记忆入口中新增索引。",
      parameters: {
        type: Type.OBJECT,
        properties: {
          name: {
            type: Type.STRING,
            description: "主题名称（英文小写+下划线，如 product_docs、qa、pricing）",
          },
          title: {
            type: Type.STRING,
            description: "主题的中文标题。append 且新建时作为一级标题；replace 时以 content 首行为准",
          },
          content: {
            type: Type.STRING,
            description:
              "append：本次追加的 Markdown 片段；replace：整篇文档内容，需包含 # 标题",
          },
          mode: {
            type: Type.STRING,
            enum: ["append", "replace"],
            description: "append=追加（新建则创建文件）；replace=整篇替换。默认 append",
          },
        },
        required: ["name", "title", "content"],
      },
    },
    {
      name: "update_index",
      description:
        "维护记忆入口文件：统一记忆的替换/追加、主题索引中新增一条或更新某主题的概述。",
      parameters: {
        type: Type.OBJECT,
        properties: {
          action: {
            type: Type.STRING,
            enum: ["replace_unified", "append_unified", "add_topic_entry", "set_topic_overview"],
            description:
              "replace_unified=整体替换统一记忆；append_unified=在统一记忆末尾追加；add_topic_entry=在主题索引中新增一条；set_topic_overview=更新某主题的概述",
          },
          content: {
            type: Type.STRING,
            description: "replace_unified / append_unified 时必填，为要写入或追加的 Markdown 内容",
          },
          topic_name: {
            type: Type.STRING,
            description: "add_topic_entry / set_topic_overview 时必填，对应 topics/xxx.md 的 xxx",
          },
          title: {
            type: Type.STRING,
            description: "add_topic_entry 时必填，索引中显示的链接文字（中文标题）",
          },
          overview: {
            type: Type.STRING,
            description: "add_topic_entry 时可选；set_topic_overview 时必填，该主题的概述文案",
          },
        },
        required: ["action"],
      },
    },
  ];
}

export function memoryToolSet(): Tool[] {
  return [{ functionDeclarations: memoryToolDeclarations() }];
}

export const MEMORY_TOOL_NAMES = new Set([
  "list_topics",
  "read_topic",
  "write_topic",
  "update_index",
]);

/** 仅用于会议场景的只读记忆工具（list_topics + read_topic），不包含 write_topic、update_index */
export function meetingMemoryToolDeclarations(): FunctionDeclaration[] {
  return memoryToolDeclarations().filter(
    (d) => d.name !== "write_topic" && d.name !== "update_index"
  );
}

// ── Executor ──────────────────────────────────────────────────────────────

export async function executeMemoryTool(
  name: string,
  args: Record<string, string>
): Promise<string> {
  // #region agent log
  fetch("http://127.0.0.1:7651/ingest/d161f76d-93f4-4bd2-9654-86cd6bdc2a1a", { method: "POST", headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "f3b41b" }, body: JSON.stringify({ sessionId: "f3b41b", location: "memoryTools.ts:executeMemoryTool", message: "tool called", data: { name, argKeys: Object.keys(args) }, timestamp: Date.now(), hypothesisId: "D" }) }).catch(() => {});
  // #endregion
  try {
    switch (name) {
      case "list_topics": {
        const topics = await listTopics();
        return topics.length === 0 ? "（暂无任何记忆主题）" : JSON.stringify(topics, null, 2);
      }
      case "read_topic":
        return await readTopic(args.name);
      case "write_topic": {
        const mode = (args.mode === "replace" ? "replace" : "append") as "append" | "replace";
        await writeTopic(args.name, args.title, args.content, mode);
        // #region agent log
        fetch("http://127.0.0.1:7651/ingest/d161f76d-93f4-4bd2-9654-86cd6bdc2a1a", { method: "POST", headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "f3b41b" }, body: JSON.stringify({ sessionId: "f3b41b", location: "memoryTools.ts:write_topic ok", message: "write_topic success", data: { name: args.name }, timestamp: Date.now(), hypothesisId: "D" }) }).catch(() => {});
        // #endregion
        return `✓ 已写入主题 "${args.name}"`;
      }
      case "update_index": {
        const action = args.action;
        if (action === "replace_unified" || action === "append_unified") {
          const content = args.content ?? "";
          await updateUnifiedMemory(content, action === "replace_unified" ? "replace" : "append");
          return "✓ 已更新统一记忆";
        }
        if (action === "add_topic_entry") {
          const topicName = args.topic_name ?? "";
          const title = args.title ?? "";
          const overview = args.overview;
          return await addTopicEntryToIndex(topicName, title, overview);
        }
        if (action === "set_topic_overview") {
          const topicName = args.topic_name ?? "";
          const overview = args.overview ?? "";
          return await updateTopicOverview(topicName, overview);
        }
        return `未知 action: ${action}`;
      }
      default:
        return `未知记忆工具: ${name}`;
    }
  } catch (err) {
    // #region agent log
    fetch("http://127.0.0.1:7651/ingest/d161f76d-93f4-4bd2-9654-86cd6bdc2a1a", { method: "POST", headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "f3b41b" }, body: JSON.stringify({ sessionId: "f3b41b", location: "memoryTools.ts:executeMemoryTool catch", message: "tool error", data: { name, error: String(err) }, timestamp: Date.now(), hypothesisId: "D" }) }).catch(() => {});
    // #endregion
    return `工具调用失败: ${String(err)}`;
  }
}
