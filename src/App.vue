<script setup lang="ts">
import { computed, ref } from 'vue'

type Page = 'chat' | 'future'
type AuthMode = 'login' | 'register'
interface Message { role: 'user' | 'assistant'; content: string }
interface Conversation { id: string; title: string; updatedAt: string; messages: Message[] }

const isAuthenticated = ref(false)
const authMode = ref<AuthMode>('login')
const authError = ref('')
const authForm = ref({ name: '', email: '', password: '', confirm: '' })
const currentPage = ref<Page>('chat')
const sidebarOpen = ref(true)
const input = ref('')
const isSending = ref(false)
const activeId = ref('')
const conversations = ref<Conversation[]>([])
const modelLabel = ref('等待首次对话')
const displayName = ref('课程学员')
const errorMessage = ref('')
const runId = ref('')
const runningConversationId = ref('')
const connectionOk = ref(false)
const pendingFirstMessage = ref('')

const navigation = [
  { icon: '◇', label: 'Agent 管理' },
  { icon: '▣', label: 'Skill 管理' },
  { icon: '⌁', label: 'Tool 管理' },
  { icon: '◈', label: '知识库管理' },
  { icon: '◉', label: '可观测中心' },
  { icon: '✓', label: '评测中心' },
]
const activeConversation = computed(() => conversations.value.find(item => item.id === activeId.value))
const hasMessages = computed(() => (activeConversation.value?.messages.length ?? 0) > 0)

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options)
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(body.error || `请求失败 (${response.status})`)
  }
  return response.json() as Promise<T>
}

async function refreshState() {
  try {
    const state = await api<{ conversations: Conversation[]; runtime: { model: string } }>('/api/state')
    const running = conversations.value.find(item => item.id === runningConversationId.value)
    conversations.value = state.conversations.map(item => item.id === running?.id ? running : item)
    modelLabel.value = state.runtime.model
    connectionOk.value = true
  } catch (error) {
    connectionOk.value = false
    errorMessage.value = error instanceof Error ? error.message : '无法连接后端服务'
  }
}

async function selectConversation(id: string) {
  try {
    const conversation = await api<Conversation>(`/api/conversations/${encodeURIComponent(id)}`)
    const index = conversations.value.findIndex(item => item.id === id)
    if (index >= 0 && id !== runningConversationId.value) conversations.value[index] = conversation
    activeId.value = id
    currentPage.value = 'chat'
    errorMessage.value = ''
  } catch (error) { errorMessage.value = error instanceof Error ? error.message : '获取会话失败' }
}

async function authenticate() {
  authError.value = ''
  if (!authForm.value.email || !authForm.value.password) {
    authError.value = '请输入邮箱和密码'
    return
  }
  if (authMode.value === 'register') {
    if (!authForm.value.name) { authError.value = '请输入您的姓名'; return }
    if (authForm.value.password !== authForm.value.confirm) { authError.value = '两次输入的密码不一致'; return }
  }
  isAuthenticated.value = true
  await refreshState()
  try { displayName.value = (await api<{ user: { displayName: string } }>('/api/auth/me')).user.displayName } catch { /* 状态接口已提示连接错误 */ }
}

async function newConversation() {
  try {
    const conversation = await api<Conversation>('/api/conversations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: '新会话' }) })
    conversations.value.unshift(conversation)
    activeId.value = conversation.id
    currentPage.value = 'chat'
    input.value = ''
    errorMessage.value = ''
    return conversation
  } catch (error) { errorMessage.value = error instanceof Error ? error.message : '创建会话失败' }
}

function selectNav() {
  currentPage.value = 'future'
}

function usePrompt(prompt: string) {
  input.value = prompt
  sendMessage()
}

async function sendMessage() {
  const content = input.value.trim()
  if (!content || isSending.value) return
  isSending.value = true
  errorMessage.value = ''
  input.value = ''
  let conversation: Conversation | undefined
  let accepted = false
  let optimisticStart = -1
  try {
    if (!activeConversation.value) pendingFirstMessage.value = content
    conversation = activeConversation.value ?? await newConversation()
    if (!conversation) return
    const id = conversation.id
    runningConversationId.value = id
    // 取得 Vue 的响应式对象，确保后续流式文本能实时渲染。
    conversation = conversations.value.find(item => item.id === id)!
    optimisticStart = conversation.messages.length
    conversation.messages.push({ role: 'user', content })
    conversation.messages.push({ role: 'assistant', content: '' })
    const reply = conversation.messages[conversation.messages.length - 1]!
    pendingFirstMessage.value = ''
    const response = await fetch('/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ conversationId: id, message: content }) })
    if (!response.ok || !response.body) {
      const body = await response.json().catch(() => ({}))
      throw new Error(body.error || `发送失败 (${response.status})`)
    }
    accepted = true
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let completed = false
    const handleFrame = (frame: string) => {
      let event = 'message'
      const data: string[] = []
      for (const line of frame.split(/\r?\n/)) {
        if (line.startsWith('event:')) event = line.slice(6).trim()
        if (line.startsWith('data:')) data.push(line.slice(5).trimStart())
      }
      if (!data.length) return
      const payload = JSON.parse(data.join('\n'))
      if (event === 'run') runId.value = payload.id
      if (event === 'text') reply.content += payload.delta
      if (event === 'error') throw new Error(payload.message || '生成失败')
      if (event === 'done') completed = true
    }
    while (true) {
      const chunk = await reader.read()
      buffer += decoder.decode(chunk.value, { stream: !chunk.done })
      const frames = buffer.split(/\r?\n\r?\n/)
      buffer = frames.pop() ?? ''
      for (const frame of frames) handleFrame(frame)
      if (chunk.done) break
    }
    if (buffer.trim()) handleFrame(buffer)
    if (!completed) throw new Error('连接已中断，请检查会话记录')
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '发送失败'
  } finally {
    pendingFirstMessage.value = ''
    if (!accepted) {
      if (conversation && optimisticStart >= 0) conversation.messages.splice(optimisticStart, 2)
      if (!input.value.trim()) input.value = content
    }
    runId.value = ''
    runningConversationId.value = ''
    isSending.value = false
    if (accepted) await refreshState()
  }
}

async function cancelRun() {
  if (!runId.value) return
  try { await api(`/api/runs/${encodeURIComponent(runId.value)}/cancel`, { method: 'POST' }) }
  catch (error) { errorMessage.value = error instanceof Error ? error.message : '停止生成失败' }
}

function logout() {
  isAuthenticated.value = false
  authForm.value = { name: '', email: '', password: '', confirm: '' }
}
</script>

<template>
  <main v-if="!isAuthenticated" class="auth-shell">
    <section class="auth-aside">
      <div class="brand"><span class="brand-mark">NA</span><strong>New-Agent</strong></div>
      <div class="aside-copy">
        <p class="eyebrow">INTELLIGENT WORKSPACE</p>
        <h1>让每一次思考<br />都更接近答案</h1>
        <p>构建、连接并管理您的 AI 工作流。</p>
      </div>
      <div class="orb orb-one"></div><div class="orb orb-two"></div>
    </section>
    <section class="auth-panel">
      <form class="auth-card" @submit.prevent="authenticate">
        <div class="mobile-brand"><span class="brand-mark">NA</span> New-Agent</div>
        <p class="eyebrow">WELCOME</p>
        <h2>{{ authMode === 'login' ? '欢迎回来' : '创建您的账户' }}</h2>
        <p class="subtitle">{{ authMode === 'login' ? '登录后继续您的智能工作。' : '开启高效的 AI 协作体验。' }}</p>
        <label v-if="authMode === 'register'">姓名<input v-model="authForm.name" placeholder="怎么称呼您" /></label>
        <label>邮箱<input v-model="authForm.email" type="email" placeholder="name@company.com" /></label>
        <label>密码<input v-model="authForm.password" type="password" placeholder="至少 6 位密码" /></label>
        <label v-if="authMode === 'register'">确认密码<input v-model="authForm.confirm" type="password" placeholder="再次输入密码" /></label>
        <p v-if="authError" class="auth-error">{{ authError }}</p>
        <button class="primary-btn" type="submit">{{ authMode === 'login' ? '登录' : '注册并开始使用' }} <span>→</span></button>
        <p class="auth-switch">{{ authMode === 'login' ? '还没有账号？' : '已有账号？' }} <button type="button" @click="authMode = authMode === 'login' ? 'register' : 'login'; authError = ''">{{ authMode === 'login' ? '立即注册' : '去登录' }}</button></p>
      </form>
    </section>
  </main>

  <main v-else class="app-shell" :class="{ 'sidebar-collapsed': !sidebarOpen }">
    <aside class="sidebar">
      <div class="sidebar-title">工作区</div>
      <button class="new-chat-btn" @click="newConversation"><span>＋</span> 新会话</button>
      <nav>
        <button v-for="item in navigation" :key="item.label" class="nav-item" @click="selectNav"><span>{{ item.icon }}</span>{{ item.label }}</button>
      </nav>
      <div class="history-head"><span>历史</span><button @click="newConversation">新建</button></div>
      <div class="history-list">
        <button v-for="item in conversations" :key="item.id" class="history-item" :class="{ active: item.id === activeId }" @click="selectConversation(item.id)">
          <span class="history-dot"></span>
          <span class="history-content"><b>{{ item.title }}</b><small>{{ new Date(item.updatedAt).toLocaleString() }}</small></span>
        </button>
      </div>
      <div class="sidebar-footer"><span class="status-dot"></span>{{ connectionOk ? '服务已连接' : '服务未连接' }}</div>
    </aside>

    <section class="workspace">
      <header class="topbar">
        <button class="icon-btn menu-btn" @click="sidebarOpen = !sidebarOpen">☰</button>
        <button class="agent-selector"><span class="brand-mark compact">NA</span><span><b>New-Agent</b><small>{{ modelLabel }}</small></span><span class="chevron">⌄</span></button>
        <div class="top-actions"><span class="role-pill">{{ displayName }}</span><button class="text-btn">{{ isSending ? '生成中' : '空闲' }}</button><button class="text-btn">深色</button><button class="icon-btn" @click="refreshState">↻</button><button class="text-btn" @click="logout">退出</button></div>
      </header>

      <section v-if="currentPage === 'future'" class="future-page">
        <div class="future-icon">✦</div><h2>功能正在准备中</h2><p>这里已预留模块入口。后续可按业务逐步接入 Agent、Skill、工具、知识库与评测能力。</p><button class="primary-btn small" @click="currentPage = 'chat'">返回会话</button>
      </section>

      <section v-else class="chat-page">
        <div v-if="!hasMessages && !pendingFirstMessage" class="welcome">
          <div class="command-icon">⌘</div>
          <h1>欢迎使用 <span>New-Agent</span></h1>
          <p>向 New-Agent 提问，或从下方选择一个任务开始会话。</p>
          <div class="suggestions">
            <button @click="usePrompt('帮我拆解一个代码任务：新增登录表单校验')">帮我拆解一个代码任务：新增登录表单校验 <span>↗</span></button>
            <button @click="usePrompt('分析示例任务数据并总结风险')">分析示例任务数据并总结风险 <span>↗</span></button>
            <button @click="usePrompt('整理网页信息收集任务框架')">整理网页信息收集任务框架 <span>↗</span></button>
          </div>
        </div>
        <div v-else class="message-list">
          <div v-if="pendingFirstMessage" class="message user"><span class="avatar">我</span><div>{{ pendingFirstMessage }}</div></div>
          <div v-if="pendingFirstMessage" class="message assistant" role="status"><span class="avatar">NA</span><div>正在创建会话…</div></div>
          <div v-for="(message, index) in activeConversation?.messages" :key="index" class="message" :class="message.role"><span class="avatar">{{ message.role === 'user' ? '我' : 'NA' }}</span><div>{{ message.content || (runId ? '正在思考…' : '正在准备会话…') }}</div></div>
        </div>
        <form class="composer" @submit.prevent="sendMessage">
          <p v-if="errorMessage" class="auth-error" role="alert">{{ errorMessage }}</p>
          <textarea v-model="input" rows="3" placeholder="向 New-Agent 提问，或发起一条任务指令…" @keydown.enter.exact.prevent="sendMessage"></textarea>
          <div class="composer-footer"><span>Enter 发送 · Shift + Enter 换行</span><button v-if="isSending" class="text-btn" type="button" :disabled="!runId" @click="cancelRun">停止生成</button><button v-else class="send-btn" :disabled="!input.trim()" type="submit">↑</button></div>
        </form>
      </section>
    </section>
  </main>
</template>
