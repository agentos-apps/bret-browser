import type { AgentConfig, ChatCallbacks, Message, MessageContext } from '../type/ai-chat'
import { AgentApiClient } from './agent/AgentApiClient'
import { AgentSSEParser } from './agent/AgentSSEParser'
import { AgentSessionStore } from './agent/AgentSessionStore'
import { ToolCallMapper } from './agent/ToolCallMapper'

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
  created_at?: string | number
  updated_at?: string | number
  messages?: BackendAgentMessage[]
}

type SessionSnapshot = {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messages: Message[]
}

type AgentRunStreamPayload = {
  runId: string
  chunk: {
    type: 'message' | 'reasoning' | 'tool_call' | 'done' | 'error' | 'usage'
    content?: string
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
    created_at: snapshot.createdAt,
    updated_at: snapshot.updatedAt,
    messages: Array.isArray(snapshot.messages) ? snapshot.messages.map(toBackendMessage) : [],
  }
}

export class AgentService {
  private currentAgent: AgentConfig
  private readonly sessionStore = new AgentSessionStore()
  private readonly sseParser = new AgentSSEParser()
  private readonly toolCallMapper = new ToolCallMapper()
  private readonly apiClient: AgentApiClient
  private activeController: AbortController | null = null
  private activeRunId: string | null = null

  constructor(agentConfig: AgentConfig) {
    this.currentAgent = agentConfig
    this.apiClient = new AgentApiClient({
      getAgentConfig: () => this.currentAgent,
      getAuthToken: () => this.getAuthToken(),
      ensureBackendBridge: () => this.ensureBackendBridge(),
    })
  }

  updateConfig(agentConfig: Partial<AgentConfig>): void {
    this.currentAgent = {
      ...this.currentAgent,
      ...agentConfig,
    }
  }

  async startNewSession(): Promise<string | null> {
    const session = await this.createAgentSession()
    return session?.id || null
  }

  async createAgentSession(): Promise<BackendAgentSession | null> {
    if (typeof window.agentAPI?.createSession !== 'function') {
      const session = await this.apiClient.createSession() as BackendAgentSession | null
      this.sessionStore.setSessionId(session?.id || null)
      return session
    }
    const snapshot = await window.agentAPI.createSession()
    const session = fromSnapshot(snapshot)
    this.sessionStore.setSessionId(session?.id || null)
    return session
  }

  async listAgentSessions(): Promise<BackendAgentSession[]> {
    if (typeof window.agentAPI?.listSessions !== 'function') {
      return await this.apiClient.listSessions() as BackendAgentSession[]
    }
    const snapshots = await window.agentAPI.listSessions()
    return snapshots
      .map((snapshot) => fromSnapshot(snapshot))
      .filter((item): item is BackendAgentSession => Boolean(item))
  }

  async getAgentSession(sessionId: string): Promise<BackendAgentSession | null> {
    if (typeof window.agentAPI?.getSession !== 'function') {
      return await this.apiClient.getSession(sessionId) as BackendAgentSession | null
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
    if (typeof window.agentAPI?.deleteSession === 'function') {
      await window.agentAPI.deleteSession(sessionId)
    } else {
      await this.apiClient.deleteSession(sessionId)
    }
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
      return this.sendMessageViaBackend(sessionId, content, callbacks, options)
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
      const unsubscribe = window.agentAPI.onStreamEvent((payload: AgentRunStreamPayload) => {
        if (!payload || payload.runId !== runId) {
          return
        }

        const chunk = payload.chunk
        if (chunk.type === 'message') {
          const text = typeof chunk.content === 'string' ? chunk.content : ''
          if (text) {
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
          callbacks?.onComplete?.('')
          resolve()
        }
      })
    })
  }

  private async getAuthToken(): Promise<string | null> {
    const getter = window.authAPI?.getToken
    if (!getter) return null
    return getter()
  }

  private async ensureBackendBridge(): Promise<void> {
    const ensure = (window.agentAPI as typeof window.agentAPI & {
      ensureBackendBridge?: (token?: string | null) => Promise<void>
    } | undefined)?.ensureBackendBridge
    if (!ensure) return
    const token = await this.getAuthToken()
    await ensure(token)
  }

  private async sendMessageViaBackend(
    sessionId: string,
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
    this.stopCurrentRun()
    this.toolCallMapper.reset()

    const controller = new AbortController()
    this.activeController = controller

    try {
      const response = await this.apiClient.sendMessage(
        sessionId,
        content,
        Array.isArray(options?.contexts) ? options.contexts : [],
        controller.signal
      )

      if (!response.ok || !response.body) {
        const error = new Error(`发送消息失败: ${response.status} ${await response.text()}`)
        callbacks?.onError?.(error)
        throw error
      }

      const reader = response.body.getReader()
      const decoder = new TextDecoder('utf-8')
      let buffer = ''
      let fullMessage = ''
      let hadError = false

      while (true) {
        const { value, done } = await reader.read()
        if (done) {
          if (buffer.trim()) {
            hadError = this.handleParsedChunk(buffer, callbacks, (text) => {
              fullMessage += text
            }) || hadError
          }
          break
        }

        buffer += decoder.decode(value, { stream: true })

        let boundary = buffer.indexOf('\n\n')
        while (boundary !== -1) {
          const chunk = buffer.slice(0, boundary)
          buffer = buffer.slice(boundary + 2)
          const shouldStop = this.handleParsedChunk(chunk, callbacks, (text) => {
            fullMessage += text
          })
          if (shouldStop) {
            hadError = true
            await reader.cancel()
            break
          }
          boundary = buffer.indexOf('\n\n')
        }
      }

      if (!hadError) {
        callbacks?.onComplete?.(fullMessage)
      }
    } catch (error: unknown) {
      if (AgentService.isAbortError(error)) {
        throw new AgentRunAbortedError()
      }
      const err = error instanceof Error ? error : new Error(String(error))
      callbacks?.onError?.(err)
      throw err
    } finally {
      if (this.activeController === controller) {
        this.activeController = null
      }
    }
  }

  private handleParsedChunk(
    raw: string,
    callbacks: ChatCallbacks | undefined,
    onText: (text: string) => void
  ): boolean {
    let shouldStop = false

    for (const data of this.sseParser.parseEventChunk(raw)) {
      if (data.type === 'message') {
        const cleanText = (data.content || '').replace(/\uFFFD/g, '')
        if (cleanText) {
          onText(cleanText)
          callbacks?.onChunk?.(cleanText)
        }
        continue
      }

      if (data.type === 'tool_call' && data.tool_call) {
        const mapped = this.toolCallMapper.map(data.tool_call)
        callbacks?.onToolCall?.(mapped.toolCall)
        continue
      }

      if (data.type === 'error' && data.error) {
        callbacks?.onError?.(new Error(data.error))
        shouldStop = true
      }
    }

    return shouldStop
  }

  async sendToolResult(_toolCallId?: string, _result?: any): Promise<void> {
    return
  }

  switchAgent(agentConfig: AgentConfig): void {
    this.currentAgent = agentConfig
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
    if (!this.activeController) return false
    this.activeController.abort()
    return true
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

  private static isAbortError(error: unknown): boolean {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return true
    }
    if (error instanceof Error) {
      return error.name === 'AbortError'
    }
    return false
  }
}
