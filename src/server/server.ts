import express from "express";

import { randomUUID } from "node:crypto";

import {
  addMessageToConversation,
  createConversation,
  getConversationById,
  listConversations,
} from "./converation-store.js";

import {
  cancelGeneration,
  disposeAllSessions,
  getActiveModelLabel,
  getOrCreateSession,
} from "./session-runtime.js";

/** 创建 Express 应用；端口允许通过 .env 中的 PORT 覆盖。*/ 
const app = express();
const port = Number(process.env.PORT || 3100);

/** runId 标识一次生成任务；conversationId 标识长期会话。*/ 
/** 停止按钮先用 runId 找到会话，再中止该会话正在进行的生成。*/ 
const activeRuns = new Map<string, { conversationId: string }>();

/** 隐藏框架标识，解析 JSON 请求体，并托管 public 目录中的前端资源。*/ 
app.disable("x-powered-by");
app.use(express.json({ limit: "64kb" }));
app.use(express.static("public"));

/** 写入一个完整 SSE 事件。 */ 
/** 协议格式必须是 event 行 + data 行 + 空行；空行代表当前事件结束。*/ 
function writeSse(
  response: express.Response,
  event: string,
  data: unknown,
): void {
  // 单个换行结束 event 字段。
  response.write("event: " + event + "\n");
  // 两个换行中的第二个换行形成空行，浏览器才能立即解析这一帧。
  response.write("data: " + JSON.stringify(data) + "\n\n");
}

/** 第一节使用固定演示用户，避免登录业务干扰 Agent 主线。*/ 
app.get("/api/auth/me", (_request, response) => {
  response.json({
    user: { id: "course-user", username: "student", displayName: "课程学员" },
  });
});

/**  页面启动时读取整体状态。 */
/** 尚未教学的模块返回稳定空结构，让完整版前端也能正常渲染 */ 
app.get("/api/state", (_request, response) => {
  response.json({
    agents: [],
    skills: [],
    tools: [],
    knowledge: [],
    conversations: listConversations(),
    tasks: [],
    observability: { runs: [] },
    runtime: {
      model: getActiveModelLabel(),
      busy: activeRuns.size > 0,
      status: activeRuns.size > 0 ? "running" : "idle",
    },
  });
});

/** 完整前端会请求可观测性接口；第一节先返回约定好的空数据结构。 */ 
app.get("/api/observability", (_request, response) => {
  response.json({
    overview: {},
    runs: [],
    alerts: [],
    skillStats: [],
    toolStats: [],
    trends: [],
  });
});

/**  评测工作台同样保留空结构，避免页面出现 404 或字段缺失错误。 */ 
app.get("/api/evals", (_request, response) => {
  response.json({
    summary: { totalCases: 0 },
    cases: [],
    datasets: [],
    runs: [],
    jobs: [],
    gate: { minPassRate: 1, maxRegressions: 0 },
  });
});

/** 创建应用会话 */
app.post("/api/conversations", (request, response) => {
  const title = String(request.body?.title || "新会话").trim() || "新会话";
  response.status(201).json(createConversation(title));
});

/** 查询单个会话 */ 
app.get("/api/conversations/:id", (request, response) => {
  const conversation = getConversationById(request.params.id);
  if (!conversation) {
    return response.status(404).json({ error: "会话不存在" });
  }
  response.json(conversation)
});

/** 取消指定 runId 对应的当前生成 */ 
app.post("/api/runs/:runId/cancel", async (request, response) => {
  const run = activeRuns.get(request.params.runId);
  if (!run) {
    return response.status(404).json({ error: "运行不存在" });
  }
  await cancelGeneration(run.conversationId);
  response.json({ ok: true });
});

/** 核心聊天接口 */ 
app.post("/chat", async (request, response) => {
  // trim 防止空格消息进入模型
  const message = String(request.body?.message || "").trim();
  const conversationId = String(request.body?.conversationId || "").trim();

  if (!message) {
    return response.status(400).json({ error: "message 不能为空" });
  }

  if (!conversationId) {
    return response.status(400).json({ error: "conversationId 不能为空" });
  }

  const conversation = getConversationById(conversationId);
  if (!conversation) {
    return response.status(404).json({ error: "conversation 不存在" });
  }

  // 初始化 Session
  let session;
  try {
    session = await getOrCreateSession(conversationId);
  } catch (error) {
    const text = error instanceof Error ? error.message : "会话初始化失败";
    return response.status(500).json({ error: text });
  }

  const runId = randomUUID();
  let clientClosed = false;
  let assistantText = "";

  // 先登记运行并保存用户信息，随后向客户端发送流
  activeRuns.set(runId, { conversationId });
  addMessageToConversation(conversationId, "user", message);

  // 设置响应头
  response.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });

  // 把响应头发送给客户端
  response.flushHeaders?.();

  writeSse(response, "run", { id: runId });
  writeSse(response, "conversation", { id: conversationId });
  writeSse(response, "status", { state: "running", lable: "思考中" });

  // *** 订阅事件
  const unsubscribe = session.subscribe((event) => {
    if (
      event.type === "message_update" &&
      event.assistantMessageEvent?.type === "text_delta"
    ) {
      const delta = event.assistantMessageEvent.delta || "";

      assistantText += delta;

      if (!clientClosed) {
        writeSse(response, "text", { delta });
      }
    }
  });

  // 浏览器关闭，刷新、abort 取消
  response.on("close", () => {
    if (!response.writableEnded) {
      clientClosed = true;
      void session.abort();
    }
  });

  try {
    await session.prompt(message);
    const finalText = assistantText.trim() || "模型本轮没有返回文本。";
    addMessageToConversation(conversationId, "assistant", finalText);

    if (!clientClosed) {
      writeSse(response, "status", { state: "idle", lable: "空闲" });
      writeSse(response, "done", { runId });
    }
  } catch (error) {
    if (!clientClosed) {
      const text = error instanceof Error ? error.message : "Agent 执行失败";
      writeSse(response, "error", { message: text });
    }
  } finally {
    unsubscribe();
    activeRuns.delete(runId);
    if(!clientClosed) response.end();
  }
});

/** 启动服务端 */
const server = app.listen(port, () => {
  console.log("New-Agent: http://localhost:" + port);
});

// 退出：先释放session，再关闭http服务
function shutdown(signal: string): void {
  console.log("收到 " + signal + "，正在释放资源");
  disposeAllSessions();
  server.close(() => process.exit(0));
}

/** 监听进程退出信号，触发优雅关闭 */
process.once("SIGINT", () => shutdown("SIGINT"))
process.once("SIGTERM", () => shutdown("SIGTERM"))