<script setup lang="ts">
import { computed, ref } from 'vue'

type Page = 'chat' | 'future'
type AuthMode = 'login' | 'register'
interface Message { role: 'user' | 'assistant'; content: string }
interface Conversation { id: number; title: string; time: string; messages: Message[] }

const isAuthenticated = ref(false)
const authMode = ref<AuthMode>('login')
const authError = ref('')
const authForm = ref({ name: '', email: '', password: '', confirm: '' })
const currentPage = ref<Page>('chat')
const sidebarOpen = ref(true)
const input = ref('')
const isSending = ref(false)
const activeId = ref(1)
const conversations = ref<Conversation[]>([
  { id: 1, title: '欢迎使用 New-Agent', time: '刚刚', messages: [] },
])

const navigation = [
  { icon: '◇', label: 'Agent 管理' },
  { icon: '▣', label: 'Skill 管理' },
  { icon: '⌁', label: 'Tool 管理' },
  { icon: '◈', label: '知识库管理' },
  { icon: '◉', label: '可观测中心' },
  { icon: '✓', label: '评测中心' },
]
const activeConversation = computed(() => conversations.value.find(item => item.id === activeId.value) ?? conversations.value[0])
const hasMessages = computed(() => activeConversation.value.messages.length > 0)

function authenticate() {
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
}

function newConversation() {
  const id = Date.now()
  conversations.value.unshift({ id, title: '新的会话', time: '刚刚', messages: [] })
  activeId.value = id
  currentPage.value = 'chat'
  input.value = ''
}

function selectNav() {
  currentPage.value = 'future'
}

function usePrompt(prompt: string) {
  input.value = prompt
  sendMessage()
}

function sendMessage() {
  const content = input.value.trim()
  if (!content || isSending.value) return
  const conversation = activeConversation.value
  conversation.messages.push({ role: 'user', content })
  if (conversation.title === '新的会话' || conversation.title === '欢迎使用 New-Agent') {
    conversation.title = content.length > 18 ? `${content.slice(0, 18)}…` : content
  }
  input.value = ''
  isSending.value = true
  window.setTimeout(() => {
    conversation.messages.push({ role: 'assistant', content: '会话已创建。这里是前端交互占位，后续可将发送逻辑接入 AI 对话、流式响应与会话持久化接口。' })
    isSending.value = false
  }, 520)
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
        <button v-for="item in conversations" :key="item.id" class="history-item" :class="{ active: item.id === activeId }" @click="activeId = item.id; currentPage = 'chat'">
          <span class="history-dot"></span>
          <span class="history-content"><b>{{ item.title }}</b><small>{{ item.time }}</small></span>
        </button>
      </div>
      <div class="sidebar-footer"><span class="status-dot"></span>服务运行正常</div>
    </aside>

    <section class="workspace">
      <header class="topbar">
        <button class="icon-btn menu-btn" @click="sidebarOpen = !sidebarOpen">☰</button>
        <button class="agent-selector"><span class="brand-mark compact">NA</span><span><b>New-Agent</b><small>AI SDK 尚未接入 · 待配置</small></span><span class="chevron">⌄</span></button>
        <div class="top-actions"><span class="role-pill">课程学员</span><button class="text-btn">空闲</button><button class="text-btn">深色</button><button class="icon-btn">↻</button><button class="text-btn" @click="logout">退出</button></div>
      </header>

      <section v-if="currentPage === 'future'" class="future-page">
        <div class="future-icon">✦</div><h2>功能正在准备中</h2><p>这里已预留模块入口。后续可按业务逐步接入 Agent、Skill、工具、知识库与评测能力。</p><button class="primary-btn small" @click="currentPage = 'chat'">返回会话</button>
      </section>

      <section v-else class="chat-page">
        <div v-if="!hasMessages" class="welcome">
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
          <div v-for="(message, index) in activeConversation.messages" :key="index" class="message" :class="message.role"><span class="avatar">{{ message.role === 'user' ? '我' : 'NA' }}</span><div>{{ message.content }}</div></div>
          <div v-if="isSending" class="message assistant"><span class="avatar">NA</span><div class="typing"><i></i><i></i><i></i></div></div>
        </div>
        <form class="composer" @submit.prevent="sendMessage">
          <textarea v-model="input" rows="3" placeholder="向 New-Agent 提问，或发起一条任务指令…" @keydown.enter.exact.prevent="sendMessage"></textarea>
          <div class="composer-footer"><span>Enter 发送 · Shift + Enter 换行</span><button class="send-btn" :disabled="!input.trim() || isSending" type="submit">↑</button></div>
        </form>
      </section>
    </section>
  </main>
</template>
