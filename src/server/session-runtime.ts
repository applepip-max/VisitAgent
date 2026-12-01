import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  createAgentSession,
  DefaultResourceLoader,
  getAgentDir,
  ModelRuntime,
  SessionManager,
} from "@earendil-works/pi-coding-agent";

import type { Model } from "@earendil-works/pi-ai";

/** 从 sdk 工厂函数的真实返回类型推到 Session */
type PiSession = Awaited<ReturnType<typeof createAgentSession>>["session"];

/** 一个 conversationId 对应一个生命周期的 AgentSession */
const sessions = new Map<string, PiSession>();

/** 模型运行时只初始化一次 */
const modleRuntimePromise = ModelRuntime.create();

/** 页面启动时尚未选择模型，首次创建 Session 后会更新真实的模型名称 */
let activeModelLabel = "等待首次对话";

/** 读系统提示词 */
function readSystemPrompt(): string {
  const promptPath = join(process.cwd(), "prompts", "new-agent.md");
  return readFileSync(promptPath, "utf8");
}

/** 从 pi 里面选出可用模型 */
async function selectModel() {
  const modelRuntime = await modleRuntimePromise;
  const availableModels = await modelRuntime.getAllAvailable();

  if (availableModels.length === 0) {
    throw new Error("没有可用模型，请先完成 Pi 模型配置")
  }
  // AGENT_MODEL 支持 model-id，也支持更明确的 provider/model-id。
  const requestedModel = process.env.AGENT_MODEL?.trim();
  const model = requestedModel
    ? availableModels.find(
        (item) =>
          item.id === requestedModel ||
          item.provider + "/" + item.id === requestedModel,
      )
    : availableModels[0];

  // 配置了模型却没有匹配时立即报错，不能静默切换到其他模型。
  if (!model) {
    throw new Error("指定模型不可用：" + requestedModel);
  }

  activeModelLabel = model.provider + "/" + model.id;
  return { modelRuntime, model };
}

/**
 * 获取已有 Session；只有 conversationId 第一次出现时才创建新 Session。
 */
export async function getOrCreateSession(
  conversationId: string,
): Promise<PiSession> {
  const existing = sessions.get(conversationId);
  if (existing) return existing;

  const { modelRuntime, model } = await selectModel();

  // ResourceLoader 负责加载系统提示词以及 Pi 的资源配置。
  const resourceLoader = new DefaultResourceLoader({
    cwd: process.cwd(),
    agentDir: getAgentDir(),
    systemPromptOverride: () => readSystemPrompt(),
    // 第一节没有额外追加提示词，明确返回空数组。
    appendSystemPromptOverride: () => [],
  });

  // 先扫描资源并完成诊断；失败时不要创建一个配置不完整的 Session。
  await resourceLoader.reload();

  const { session } = await createAgentSession({
    cwd: process.cwd(),
    modelRuntime,
    model: model as Model<any>,
    resourceLoader,
    // 第一节只要求进程内多轮记忆，重启恢复留到持久化课程。
    sessionManager: SessionManager.inMemory(process.cwd()),
    // 禁用全部工具，确保第一节只关注会话和流式事件。
    noTools: "all",
  });

  // 创建成功后再缓存，避免把初始化失败的 Session 放入 Map。
  sessions.set(conversationId, session);
  return session;
}

/** 便于前端展示真实模型信息 */
export function getActiveModelLabel(): string {
  return activeModelLabel;
}

/** 取消指定会话正在进行的模型生成。找不到会话时返回 false。 */
export async function cancelGeneration(conversationId: string): Promise<boolean> {
  const session = sessions.get(conversationId);
  if (!session) return false;
  await session.abort();
  return true;
}

/** Node.js 进程退出前释放所有监听器和模型相关资源。 */
export function disposeAllSessions(): void {
  for (const session of sessions.values()) {
    session.dispose();
  }
  sessions.clear();
}

