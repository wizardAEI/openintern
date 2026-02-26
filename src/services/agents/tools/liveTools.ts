/**
 * Live session tools — tool declarations used inside the Gemini Live session.
 *
 * These are passed to connectLiveSession() so the model can call them
 * during a real-time conversation. Execution is handled by meetingAgent.ts
 * since it controls the session and the client WebSocket.
 */

import { Type, type FunctionDeclaration } from "../../model/client.ts";

export function liveToolDeclarations(): FunctionDeclaration[] {
  return [
    {
      name: "request_screenshot",
      description:
        "请求用户截取当前屏幕截图。当你需要查看用户屏幕上的内容（如图表、文档、界面）以便更好地参与讨论时使用。",
      parameters: {
        type: Type.OBJECT,
        properties: {
          reason: {
            type: Type.STRING,
            description: "请求截图的原因，向用户说明为何需要查看屏幕",
          },
        },
        required: ["reason"],
      },
    },
  ];
}
