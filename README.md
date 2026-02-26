# openInter Agent APP

与 AI 助手 **Intern** 一起开会和对话。

## 功能

### 🎥 发起会议
- 屏幕录制 + 麦克风实时采集
- Intern 通过 Gemini Live API 实时语音参与会议
- 支持定时截图，经视觉理解后纳入会议上下文
- 每 30 秒自动生成阶段性摘要
- 会议结束后由 Memory Agent 整理并写入知识主题（`data/topics/`）

### 💬 直接对话
- 读取历史会议记忆与知识主题作为上下文
- 支持文字对话，Intern 可引用会议记录、主题与截图素材
- 支持多轮 Tool 调用（记忆检索、截图查看、图像生成等）

## 快速开始

### 1. 安装依赖

```bash
bun install
```

### 2. 配置

```bash
cp config.toml.example config.toml
# 编辑 config.toml，填入你的 GEMINI_API_KEY
```

### 3. 构建前端 & 启动服务

```bash
# 开发模式（自动构建 + watch 重启）
bun run dev

# 生产模式
bun run start
```

访问 http://localhost:3000

## 配置文件

配置集中在 `config.toml`，无需环境变量：

```toml
[server]
port = 3000

[api]
gemini_api_key = "your_key_here"

[models]
chat  = "gemini-3-flash-preview"
image = "gemini-3-pro-image-preview"
live  = "gemini-2.5-flash-native-audio-preview-12-2025"

[live]
voice_name             = "Leda"
media_resolution       = "medium"
context_trigger_tokens = 25600
context_target_tokens  = 12800
```

## 技术栈

- **Runtime**: Bun
- **Language**: TypeScript
- **Frontend**: React 19 + React Router v7
- **Build**: Bun bundler（输出到 `public/dist/`）
- **SDK**: `@google/genai`
- **Live API 模型**: `gemini-2.5-flash-native-audio-preview-12-2025`
- **对话模型**: `gemini-3-flash-preview`
- **图像模型**: `gemini-3-pro-image-preview`

## 项目结构

```
src/
├── server.ts               # Bun HTTP + WebSocket 服务器（/ws/meeting, /api/*, SPA fallback）
├── config.ts               # TOML 配置加载
├── routes/
│   ├── chat.ts             # POST /api/chat（对话，支持历史与图片回复）
│   └── memory.ts           # 记忆 API：/api/memory, /api/memory/topics, /api/memory/assets
├── services/
│   ├── gemini.ts           # 对外 API 桶（chat、记忆相关、vision、summarize）
│   ├── model/
│   │   ├── client.ts       # Gemini 客户端与 chat/image 模型
│   │   └── liveClient.ts   # Live API 连接与流式音频
│   ├── agents/
│   │   ├── agentLoop.ts    # 通用 Tool 调用循环
│   │   ├── chatAgent.ts    # 对话 Agent（记忆 + 截图 + 图像工具）
│   │   ├── meetingAgent.ts # 会议会话：Live 连接、摘要、截图处理
│   │   ├── memoryAgent.ts  # 会议结束后的记忆整理
│   │   └── tools/
│   │       ├── liveTools.ts    # Live 会话内工具
│   │       ├── memoryTools.ts  # 记忆读写、主题、素材
│   │       └── imageTools.ts   # 截图列表、描述、图像生成
│   └── tasks/
│       ├── vision.ts       # 截图标注与描述
│       └── summarize.ts    # 阶段性摘要与最终摘要
├── memory/
│   └── manager.ts          # data/ 下 index.md、topics、assets 读写
└── client/                 # React 前端（由 Bun 打包）
    ├── main.tsx            # 挂载入口
    ├── App.tsx             # BrowserRouter + Routes
    ├── styles.css          # 全局样式
    ├── components/
    │   └── Sidebar.tsx     # 侧边导航栏
    ├── pages/
    │   ├── HomePage.tsx    # 主页（/）
    │   ├── ChatPage.tsx    # 对话页（/chat）
    │   └── MeetingPage.tsx # 会议页（/meeting）
    └── lib/
        └── api.ts          # 后端 API 调用封装

public/
├── index.html              # SPA 入口
├── logo.png                # 应用图标
└── dist/                   # Bun 构建产物（自动生成，勿提交）

data/
├── index.md                # 记忆索引（知识分类、截图清单）
├── topics/                 # 知识主题 .md 文件
└── assets/                 # 会议截图等素材
```