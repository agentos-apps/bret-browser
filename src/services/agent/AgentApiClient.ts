import type { MessageContext, AgentConfig } from '../../type/ai-chat'
import type { BackendAgentSession } from '../../../shared/contracts/agent'

type AgentApiClientDeps = {
  getAgentConfig: () => AgentConfig
  getAuthToken: () => Promise<string | null>
  ensureBackendBridge: () => Promise<void>
}

export class AgentApiClient {
  constructor(private readonly deps: AgentApiClientDeps) {}

  async createSession(): Promise<BackendAgentSession | null> {
    await this.deps.ensureBackendBridge()
    const response = await fetch(`${this.baseUrl}/api/v1/agent/sessions`, {
      method: 'POST',
      headers: await this.buildHeaders(true),
      body: JSON.stringify({
        llm_config_id: this.deps.getAgentConfig().llmConfigId,
      }),
    })

    if (!response.ok) {
      throw new Error(`创建会话失败: ${response.status} ${await response.text()}`)
    }

    const data = await response.json()
    return (data?.session || null) as BackendAgentSession | null
  }

  async listSessions(): Promise<BackendAgentSession[]> {
    const response = await fetch(`${this.baseUrl}/api/v1/agent/sessions`, {
      method: 'GET',
      headers: await this.buildHeaders(false),
    })

    if (!response.ok) {
      throw new Error(`获取会话列表失败: ${response.status} ${await response.text()}`)
    }

    const data = await response.json()
    return Array.isArray(data?.sessions) ? data.sessions : []
  }

  async getSession(sessionId: string): Promise<BackendAgentSession | null> {
    const response = await fetch(`${this.baseUrl}/api/v1/agent/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'GET',
      headers: await this.buildHeaders(false),
    })

    if (!response.ok) {
      if (response.status === 404) return null
      throw new Error(`获取会话失败: ${response.status} ${await response.text()}`)
    }

    const data = await response.json()
    return (data?.session || null) as BackendAgentSession | null
  }

  async deleteSession(sessionId: string): Promise<void> {
    const response = await fetch(`${this.baseUrl}/api/v1/agent/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
      headers: await this.buildHeaders(false),
    })

    if (!response.ok) {
      throw new Error(`删除会话失败: ${response.status} ${await response.text()}`)
    }
  }

  async sendMessage(
    sessionId: string,
    content: string,
    contexts: MessageContext[],
    signal: AbortSignal
  ): Promise<Response> {
    await this.deps.ensureBackendBridge()
    return fetch(`${this.baseUrl}/api/v1/agent/sessions/${encodeURIComponent(sessionId)}/messages`, {
      method: 'POST',
      headers: await this.buildHeaders(true),
      body: JSON.stringify({
        llm_config_id: this.deps.getAgentConfig().llmConfigId,
        message: content,
        contexts,
      }),
      signal,
    })
  }

  private get baseUrl(): string {
    return this.deps.getAgentConfig().baseUrl.replace(/\/+$/, '')
  }

  private async buildHeaders(json = true): Promise<Record<string, string>> {
    const headers: Record<string, string> = {}
    if (json) {
      headers['Content-Type'] = 'application/json'
    }
    const token = await this.deps.getAuthToken()
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }
    return headers
  }
}
