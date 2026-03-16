/**
 * Agent 服务 - 通过 Bret Backend 进行对话
 */

import type { AgentConfig, ChatCallbacks, MessageContext } from '../type/ai-chat'
import type { BackendAgentMessage, BackendAgentSession } from '../../shared/contracts/agent'
import { AgentApiClient } from './agent/AgentApiClient'
import { AgentSSEParser } from './agent/AgentSSEParser'
import { AgentSessionStore } from './agent/AgentSessionStore'
import { ToolCallMapper } from './agent/ToolCallMapper'

export type { BackendAgentMessage, BackendAgentSession } from '../../shared/contracts/agent'

export class AgentRunAbortedError extends Error {
  readonly code = 'agent_run_aborted'

  constructor(message = '用户已手动停止任务') {
    super(message)
    this.name = 'AgentRunAbortedError'
  }
}

export class AgentService {
  private currentAgent: AgentConfig
  private readonly sessionStore = new AgentSessionStore()
  private readonly sseParser = new AgentSSEParser()
  private readonly toolCallMapper = new ToolCallMapper()
  private readonly apiClient: AgentApiClient
  private activeController: AbortController | null = null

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

  private async getAuthToken(): Promise<string | null> {
    const getter = window.authAPI?.getToken
    if (!getter) return null
    return getter()
  }

  private async ensureBackendBridge(): Promise<void> {
    const ensure = window.agentAPI.ensureBackendBridge
    if (!ensure) return
    const token = await this.getAuthToken()
    await ensure(token)
  }

  async startNewSession(): Promise<string | null> {
    const session = await this.apiClient.createSession()
    const sessionId = session?.id || null
    this.sessionStore.setSessionId(sessionId)
    return sessionId
  }

  async createAgentSession(): Promise<BackendAgentSession | null> {
    const session = await this.apiClient.createSession()
    this.sessionStore.setSessionId(session?.id || null)
    return session
  }

  async listAgentSessions(): Promise<BackendAgentSession[]> {
    return this.apiClient.listSessions()
  }

  async getAgentSession(sessionId: string): Promise<BackendAgentSession | null> {
    return this.apiClient.getSession(sessionId)
  }

  async deleteAgentSession(sessionId: string): Promise<void> {
    await this.apiClient.deleteSession(sessionId)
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

  async getHistory(): Promise<any[]> {
    return []
  }

  async clearSession(): Promise<void> {
    this.sessionStore.clear()
  }

  async sendMessage(
    content: string,
    callbacks?: ChatCallbacks,
    options?: { contexts?: MessageContext[] }
  ): Promise<void> {
    this.toolCallMapper.reset()

    if (!this.sessionStore.getSessionId()) {
      await this.startNewSession()
    }

    const sessionId = this.sessionStore.getSessionId()
    if (!sessionId) {
      throw new Error('会话创建失败')
    }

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
        if (mapped.changed) {
          this.logToolCall(mapped.toolCall)
        }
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
    if (!this.activeController) return false
    this.activeController.abort()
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

  private logToolCall(toolCall: {
    id: string
    name: string
    status: string
    sequence?: number
    args: Record<string, unknown>
    result?: string
  }): void {
    const argsPreview = this.previewValue(toolCall.args)
    const resultPreview = this.previewValue(toolCall.result)
    console.info('[工具日志] Agent 触发工具', toolCall.name, toolCall.status, argsPreview, resultPreview)
  }

  private previewValue(value: unknown, maxLength = 600): string | undefined {
    if (value === undefined || value === null) return undefined
    if (typeof value === 'string') {
      return value.length > maxLength ? `${value.slice(0, maxLength)}...` : value
    }
    try {
      const json = JSON.stringify(value)
      return json.length > maxLength ? `${json.slice(0, maxLength)}...` : json
    } catch {
      const text = String(value)
      return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text
    }
  }
}
