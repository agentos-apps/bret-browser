import type { AgentConfig, ChatCallbacks, Message, MessageContext } from '../type/ai-chat'
import { AgentSessionStore } from './agent/AgentSessionStore'
import { ToolCallMapper } from './agent/ToolCallMapper'

export type AgentSurface = 'sidebar' | 'fullpage'

export type BackendAgentToolCall = {
  id?: string
  tool_name?: string
  status?: string
  message?: string
  instructions?: string
  arguments?: Record<string, unknown>
  result?: string
  timestamp?: string | number
}

export type BackendAgentMessage = {
  id?: string
  role?: string
  displayType?: string
  content?: string
  runId?: string
  taskState?: Message['taskState']
  hasImageAttachment?: boolean
  status?: string
  timestamp?: string | number
  tool_calls?: BackendAgentToolCall[]
  attachments?: Message['attachments']
  parts?: Message['parts']
}

export type BackendAgentSession = {
  id: string
  title?: string
  surface?: AgentSurface
  created_at?: string | number
  updated_at?: string | number
  messages?: BackendAgentMessage[]
}

type SessionSnapshot = {
  id: string
  title: string
  surface?: AgentSurface
  createdAt: number
  updatedAt: number
  messages: Message[]
}

type AgentRunStreamPayload = {
  runId: string
  chunk: {
    type: 'message' | 'reasoning' | 'tool_call' | 'done' | 'error' | 'usage'
    content?: string
    mode?: 'append' | 'replace'
    error?: string
    usage?: {
      totalTokens?: number
    }
    activity?: {
      id?: string
      text?: string
      status?: string
    }
    tool_call?: BackendAgentToolCall
  }
}

export class AgentRunAbortedError extends Error {
  readonly code = 'agent_run_aborted'

  constructor(message = '用户已手动停止任务') {
    super(message)
    this.name = 'AgentRunAbortedError'
  }
}

const toBackendMessage = (message: Message): BackendAgentMessage => ({
  id: message.id,
  role: message.role,
  displayType: message.displayType,
  content: message.content,
  runId: message.runId,
  taskState: message.taskState,
  hasImageAttachment: message.hasImageAttachment,
  status: message.status,
  timestamp: message.timestamp,
  attachments: message.attachments,
  parts: message.parts,
  tool_calls: Array.isArray(message.toolCalls)
    ? message.toolCalls.map((tool) => ({
        id: tool.id,
        tool_name: tool.name,
        status: tool.status,
        message: tool.message,
        instructions: tool.instructions,
        arguments: tool.args,
        result: typeof tool.result === 'string'
          ? tool.result
          : tool.result !== undefined
            ? JSON.stringify(tool.result)
            : undefined,
      }))
    : [],
})

const fromSnapshot = (snapshot: SessionSnapshot | null): BackendAgentSession | null => {
  if (!snapshot?.id) return null
  return {
    id: snapshot.id,
    title: snapshot.title,
    surface: snapshot.surface,
    created_at: snapshot.createdAt,
    updated_at: snapshot.updatedAt,
    messages: Array.isArray(snapshot.messages) ? snapshot.messages.map(toBackendMessage) : [],
  }
}

export class AgentService {
  private readonly sessionStore = new AgentSessionStore()
  private readonly toolCallMapper = new ToolCallMapper()
  private activeRunId: string | null = null

  constructor(_agentConfig: AgentConfig) {}

  updateConfig(_agentConfig: Partial<AgentConfig>): void {
    return
  }

  async startNewSession(): Promise<string | null> {
    const session = await this.createAgentSession()
    return session?.id || null
  }

  async createAgentSession(): Promise<BackendAgentSession | null> {
    if (typeof window.agentAPI?.createSession !== 'function') {
      throw new Error('agentAPI.createSession is not available')
    }
    const snapshot = await window.agentAPI.createSession()
    const session = fromSnapshot(snapshot)
    this.sessionStore.setSessionId(session?.id || null)
    return session
  }

  async listAgentSessions(): Promise<BackendAgentSession[]> {
    if (typeof window.agentAPI?.listSessions !== 'function') {
      throw new Error('agentAPI.listSessions is not available')
    }
    const snapshots = await window.agentAPI.listSessions()
    return snapshots
      .map((snapshot) => fromSnapshot(snapshot))
      .filter((item): item is BackendAgentSession => Boolean(item))
  }

  async getAgentSession(sessionId: string): Promise<BackendAgentSession | null> {
    if (typeof window.agentAPI?.getSession !== 'function') {
      throw new Error('agentAPI.getSession is not available')
    }
    return fromSnapshot(await window.agentAPI.getSession(sessionId))
  }

  async upsertAgentSessionSnapshot(snapshot: SessionSnapshot): Promise<void> {
    if (typeof window.agentAPI?.upsertSession !== 'function') {
      return
    }
    await window.agentAPI.upsertSession(snapshot)
  }

  async deleteAgentSession(sessionId: string): Promise<void> {
    if (typeof window.agentAPI?.deleteSession !== 'function') {
      throw new Error('agentAPI.deleteSession is not available')
    }
    await window.agentAPI.deleteSession(sessionId)
    if (this.sessionStore.getSessionId() === sessionId) {
      this.sessionStore.clear()
    }
  }

  getSessionId(): string | null {
    return this.sessionStore.getSessionId()
  }

  restoreSession(sessionId: string): void {
    this.sessionStore.setSessionId(sessionId)
  }

  async clearSession(): Promise<void> {
    this.stopCurrentRun()
    this.sessionStore.clear()
    this.toolCallMapper.reset()
  }

  async sendMessage(
    content: string,
    callbacks?: ChatCallbacks,
    options?: {
      contexts?: MessageContext[]
      attachments?: Array<{
        name?: string
        mimeType?: string
        dataUrl: string
      }>
    }
  ): Promise<void> {
    if (!this.sessionStore.getSessionId()) {
      await this.startNewSession()
    }

    const sessionId = this.sessionStore.getSessionId()
    if (!sessionId) {
      throw new Error('会话未初始化')
    }

    if (typeof window.agentAPI?.startRun !== 'function') {
      throw new Error('agentAPI.startRun is not available')
    }

    this.stopCurrentRun()
    this.toolCallMapper.reset()

    const { runId } = await window.agentAPI.startRun({
      sessionId,
      message: content,
      attachments: options?.attachments,
      contexts: options?.contexts || [],
    })

    this.activeRunId = runId
    callbacks?.onRunStart?.(runId)

    return await new Promise<void>((resolve, reject) => {
      let messageBuffer = ''
      const unsubscribe = window.agentAPI.onStreamEvent((payload: AgentRunStreamPayload) => {
        if (!payload || payload.runId !== runId) {
          return
        }

        const chunk = payload.chunk
        if (chunk.type === 'message') {
          const text = typeof chunk.content === 'string' ? chunk.content : ''
          if (text) {
            messageBuffer += text
            callbacks?.onChunk?.(text)
          }
          return
        }

        if (chunk.type === 'reasoning') {
          const text = typeof chunk.content === 'string' ? chunk.content : ''
          if (text) {
            callbacks?.onReasoningChunk?.(text)
          }
          return
        }

        if (chunk.type === 'tool_call' && chunk.tool_call) {
          const mapped = this.toolCallMapper.map(chunk.tool_call)
          callbacks?.onToolCall?.(mapped.toolCall)
          if (typeof chunk.activity?.text === 'string' && chunk.activity.text) {
            callbacks?.onToolActivity?.({
              id: typeof chunk.activity.id === 'string' && chunk.activity.id
                ? chunk.activity.id
                : mapped.toolCall.id,
              text: chunk.activity.text,
              status: chunk.activity.status,
            })
          }
          return
        }

        if (chunk.type === 'error') {
          unsubscribe()
          if (this.activeRunId === runId) {
            this.activeRunId = null
          }
          if (chunk.error === '__agent_aborted__') {
            const abortError = new AgentRunAbortedError()
            callbacks?.onError?.(abortError)
            reject(abortError)
            return
          }
          const error = new Error(chunk.error || 'Agent 运行失败')
          callbacks?.onError?.(error)
          reject(error)
          return
        }

        if (chunk.type === 'done') {
          unsubscribe()
          if (this.activeRunId === runId) {
            this.activeRunId = null
          }
          callbacks?.onComplete?.(messageBuffer)
          resolve()
        }
      })
    })
  }

  async sendToolResult(_toolCallId?: string, _result?: any): Promise<void> {
    return
  }

  switchAgent(_agentConfig: AgentConfig): void {
    this.stopCurrentRun()
    this.sessionStore.clear()
    this.toolCallMapper.reset()
  }

  destroy(): void {
    this.stopCurrentRun()
    this.sessionStore.clear()
    this.toolCallMapper.reset()
  }

  stopCurrentRun(): boolean {
    if (this.activeRunId) {
      if (typeof window.agentAPI?.stopRun === 'function') {
        void window.agentAPI.stopRun(this.activeRunId)
      }
      this.activeRunId = null
      return true
    }
    return false
  }

  stopRun(runId?: string): boolean {
    const targetRunId = runId || this.activeRunId
    if (!targetRunId) return false
    void window.agentAPI.stopRun(targetRunId)
    if (this.activeRunId === targetRunId) {
      this.activeRunId = null
    }
    return true
  }

  static isRunAbortedError(error: unknown): boolean {
    return error instanceof AgentRunAbortedError
  }
}
