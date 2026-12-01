/**
 * 会话的消息角色。后续接入模型时可按需扩展 tool、function 等角色。
 */

import { randomUUID } from "node:crypto";

export type MessageRole = 'user' | 'assistant'

/** 会话消息结构 */
export interface ConversationMessage {
  id: string
  role: MessageRole
  content: string
  createdAt: string
}

/** 应用会话结构 */
export interface Conversation {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  messages: ConversationMessage[]
}

/** 暂时使用内存存储；后续可在此处替换为数据库仓储实现。 */
/** todo：后期需要使用mysql进行重写 */
const conversations = new Map<string, Conversation>()

/** 只包含基础数据，手动复制可避免调用方修改内部 Map 中的数据。 */
function cloneConversation(conversation: Conversation): Conversation {
  return {
    ...conversation,
    messages: conversation.messages.map((message) => ({ ...message })),
  }
}

/** 返回全部会话的副本，最近更新的会话排在最上方。 */
export function listConversations(): Conversation[] {
  return Array.from(conversations.values())
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .map(cloneConversation)
}

/** 创建一条尚未包含任何消息的会话，并返回它的副本。 */
export function createConversation(title = "新会话"): Conversation {
  const now = new Date().toISOString()
  const conversation: Conversation = {
    id: randomUUID(),
    title,
    createdAt: now,
    updatedAt: now,
    messages: [],
  }

  conversations.set(conversation.id, conversation)
  return cloneConversation(conversation)
}

/** 按 ID 查询会话；未找到时返回 undefined，找到时返回副本。 */
export function getConversationById(id: string): Conversation | undefined {
  const conversation = conversations.get(id)
  return conversation ? cloneConversation(conversation) : undefined
}

/**
 * 向指定会话添加消息，并刷新会话更新时间。
 * 若会话不存在，返回 undefined；所有成功返回值均为副本。
 */
export function addMessageToConversation(
  conversationId: string,
  role: MessageRole,
  content: string
): Conversation | undefined {
  const conversation = conversations.get(conversationId)
  if (!conversation) throw new Error("会话不存在")

  const now = new Date().toISOString()
  const message: ConversationMessage = {
    id: randomUUID(),
    role,
    content,
    createdAt: now,
  }

  if (role === "user" && conversation.title === "新会话") {
    conversation.title = content.slice(0, 24) || "新会话";
  }

  conversation.messages.push(message)
  conversation.updatedAt = now
  return cloneConversation(conversation)
}
