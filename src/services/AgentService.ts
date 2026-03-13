/**
 * Agent 服务 - 通过 BrowserWing Backend 进行对话
 */

import type { AgentConfig, ChatCallbacks, ToolCallName } from '../type/ai-chat';
import type { MessageContext } from '../type/ai-chat';

type StreamChunk = {
  type: 'message' | 'tool_call' | 'done' | 'error';
  content?: string;
  tool_call?: {
    id?: string;
    tool_name?: string;
    status?: string;
    message?: string;
    instructions?: string;
    arguments?: Record<string, unknown>;
    result?: string;
  };
  error?: string;
};

export type BackendAgentMessage = {
  id?: string;
  role?: string;
  content?: string;
  timestamp?: string | number;
  tool_calls?: Array<{
    id?: string;
    tool_name?: string;
    status?: string;
    message?: string;
    instructions?: string;
    arguments?: Record<string, unknown>;
    result?: string;
    timestamp?: string | number;
  }>;
};

export type BackendAgentSession = {
  id: string;
  llm_config_id?: string;
  messages?: BackendAgentMessage[];
  created_at?: string | number;
  updated_at?: string | number;
};

export class AgentRunAbortedError extends Error {
  readonly code = 'agent_run_aborted';

  constructor(message = '用户已手动停止任务') {
    super(message);
    this.name = 'AgentRunAbortedError';
  }
}

export class AgentService {
  private currentAgent: AgentConfig;
  private toolCallSeq = 0;
  private sessionId: string | null = null;
  private toolCallMap = new Map<string, { id: string; sequence: number }>();
  private toolStatusMap = new Map<string, string>();
  private activeController: AbortController | null = null;

  constructor(agentConfig: AgentConfig) {
    this.currentAgent = agentConfig;
  }

  updateConfig(agentConfig: Partial<AgentConfig>): void {
    this.currentAgent = {
      ...this.currentAgent,
      ...agentConfig,
    };
  }

  private get baseUrl(): string {
    return this.currentAgent.baseUrl.replace(/\/+$/, '');
  }

  private async getAuthToken(): Promise<string | null> {
    const getter = window.authAPI?.getToken;
    if (!getter) return null;
    return getter();
  }

  private async buildHeaders(json = true): Promise<Record<string, string>> {
    const headers: Record<string, string> = {};
    if (json) {
      headers['Content-Type'] = 'application/json';
    }
    const token = await this.getAuthToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  }

  private async ensureBackendBridge(): Promise<void> {
    const ensure = window.agentAPI.ensureBackendBridge;
    if (!ensure) return;
    const token = await this.getAuthToken();
    await ensure(token);
  }

  /**
   * 启动新会话并返回会话 ID
   */
  async startNewSession(): Promise<string | null> {
    await this.ensureBackendBridge();
    const response = await fetch(`${this.baseUrl}/api/v1/agent/sessions`, {
      method: 'POST',
      headers: await this.buildHeaders(true),
      body: JSON.stringify({
        llm_config_id: this.currentAgent.llmConfigId,
      }),
    });

    if (!response.ok) {
      const message = await response.text();
      throw new Error(`创建会话失败: ${response.status} ${message}`);
    }

    const data = await response.json();
    const sessionId = data?.session?.id || data?.session_id || null;
    this.sessionId = sessionId;
    return sessionId;
  }

  /**
   * 通过会话接口创建会话（用于会话列表管理）
   */
  async createAgentSession(): Promise<BackendAgentSession | null> {
    await this.ensureBackendBridge();
    const response = await fetch(`${this.baseUrl}/api/v1/agent/sessions`, {
      method: 'POST',
      headers: await this.buildHeaders(true),
      body: JSON.stringify({
        llm_config_id: this.currentAgent.llmConfigId,
      }),
    });

    if (!response.ok) {
      const message = await response.text();
      throw new Error(`创建会话失败: ${response.status} ${message}`);
    }

    const data = await response.json();
    const session = (data?.session || null) as BackendAgentSession | null;
    if (session?.id) {
      this.sessionId = session.id;
    }
    return session;
  }

  /**
   * 获取后端会话列表
   */
  async listAgentSessions(): Promise<BackendAgentSession[]> {
    const response = await fetch(`${this.baseUrl}/api/v1/agent/sessions`, {
      method: 'GET',
      headers: await this.buildHeaders(false),
    });

    if (!response.ok) {
      const message = await response.text();
      throw new Error(`获取会话列表失败: ${response.status} ${message}`);
    }

    const data = await response.json();
    return Array.isArray(data?.sessions) ? data.sessions : [];
  }

  /**
   * 获取单个后端会话
   */
  async getAgentSession(sessionId: string): Promise<BackendAgentSession | null> {
    const response = await fetch(`${this.baseUrl}/api/v1/agent/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'GET',
      headers: await this.buildHeaders(false),
    });

    if (!response.ok) {
      if (response.status === 404) return null;
      const message = await response.text();
      throw new Error(`获取会话失败: ${response.status} ${message}`);
    }

    const data = await response.json();
    return (data?.session || null) as BackendAgentSession | null;
  }

  /**
   * 删除后端会话
   */
  async deleteAgentSession(sessionId: string): Promise<void> {
    const response = await fetch(`${this.baseUrl}/api/v1/agent/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
      headers: await this.buildHeaders(false),
    });

    if (!response.ok) {
      const message = await response.text();
      throw new Error(`删除会话失败: ${response.status} ${message}`);
    }
    if (this.sessionId === sessionId) {
      this.sessionId = null;
    }
  }

  /**
   * 获取当前会话 ID
   */
  getSessionId(): string | null {
    return this.sessionId;
  }

  /**
   * 恢复已有会话
   */
  restoreSession(sessionId: string): void {
    this.sessionId = sessionId;
  }

  /**
   * 获取会话历史（暂不支持）
   */
  async getHistory(): Promise<any[]> {
    return [];
  }

  /**
   * 清除当前会话
   */
  async clearSession(): Promise<void> {
    this.sessionId = null;
  }

  /**
   * 发送消息（流式响应）
   */
  async sendMessage(
    content: string,
    callbacks?: ChatCallbacks,
    options?: { contexts?: MessageContext[] }
  ): Promise<void> {
    this.toolCallSeq = 0;
    this.toolCallMap.clear();
    this.toolStatusMap.clear();

    await this.ensureBackendBridge();
    if (!this.sessionId) {
      await this.startNewSession();
    }
    if (!this.sessionId) {
      throw new Error('会话创建失败');
    }

    const controller = new AbortController();
    this.activeController = controller;

    try {
      const response = await fetch(`${this.baseUrl}/api/v1/agent/sessions/${encodeURIComponent(this.sessionId)}/messages`, {
        method: 'POST',
        headers: await this.buildHeaders(true),
        body: JSON.stringify({
          llm_config_id: this.currentAgent.llmConfigId,
          message: content,
          contexts: Array.isArray(options?.contexts) ? options?.contexts : [],
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        const message = await response.text();
        const error = new Error(`发送消息失败: ${response.status} ${message}`);
        callbacks?.onError?.(error);
        throw error;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let fullMessage = '';
      let hadError = false;

      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          // 处理剩余的 buffer
          if (buffer.trim()) {
            this.handleSSEChunk(buffer, callbacks, (text) => {
              fullMessage += text;
            }, () => {
              hadError = true;
            });
          }
          break;
        }
        
        // 使用 stream: true 确保多字节字符不会被截断
        buffer += decoder.decode(value, { stream: true });

        let boundary = buffer.indexOf('\n\n');
        while (boundary !== -1) {
          const chunk = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const shouldStop = this.handleSSEChunk(chunk, callbacks, (text) => {
            fullMessage += text;
          }, () => {
            hadError = true;
          });
          if (shouldStop) {
            await reader.cancel();
            break;
          }
          boundary = buffer.indexOf('\n\n');
        }
      }
      if (!hadError) {
        callbacks?.onComplete?.(fullMessage);
      }
    } catch (error: any) {
      if (AgentService.isAbortError(error)) {
        throw new AgentRunAbortedError();
      }
      const err = error instanceof Error ? error : new Error(String(error));
      callbacks?.onError?.(err);
      throw err;
    } finally {
      if (this.activeController === controller) {
        this.activeController = null;
      }
    }
  }

  private handleSSEChunk(
    raw: string,
    callbacks: ChatCallbacks | undefined,
    onText: (text: string) => void,
    onErrorFlag: () => void
  ): boolean {
    const lines = raw.split('\n');
    let shouldStop = false;
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const dataText = line.slice(5).trim();
      if (!dataText) continue;

      let data: StreamChunk | null = null;
      try {
        data = JSON.parse(dataText) as StreamChunk;
      } catch (error) {
        console.warn('解析 SSE 数据失败:', error, 'Raw:', dataText);
        continue;
      }

      if (!data) continue;

      if (data.type === 'message') {
        const text = data.content || '';
        if (text) {
          // 确保文本是有效的 UTF-8 字符串
          const cleanText = text.replace(/\uFFFD/g, ''); // 移除替换字符（表示无效的 UTF-8 序列）
          if (cleanText) {
            onText(cleanText);
            callbacks?.onChunk?.(cleanText);
          }
        }
      }

      if (data.type === 'tool_call' && data.tool_call) {
        console.log('tool_call', data.tool_call);
        const toolName = (data.tool_call.tool_name || 'tool') as ToolCallName;
        const rawCallId = typeof data.tool_call.id === 'string' ? data.tool_call.id.trim() : '';
        const mapKey = rawCallId ? `id:${rawCallId}` : `name:${toolName}`;
        const existing = this.toolCallMap.get(mapKey);
        let toolId = existing?.id;
        let sequence = existing?.sequence;

        if (!toolId || !sequence) {
          const nextSeq = this.toolCallSeq + 1;
          this.toolCallSeq = nextSeq;
          toolId = rawCallId || `tool_${toolName}_${nextSeq}`;
          sequence = nextSeq;
          this.toolCallMap.set(mapKey, { id: toolId, sequence });
        }

        const status = this.mapToolStatus(data.tool_call.status);
        const previousStatus = toolId ? this.toolStatusMap.get(toolId) : undefined;
        if (toolId && previousStatus !== status) {
          this.toolStatusMap.set(toolId, status);
          this.logToolCall({
            toolId,
            toolName,
            status,
            sequence,
            payload: data.tool_call,
          });
        }

        callbacks?.onToolCall?.({
          id: toolId,
          name: toolName,
          args: data.tool_call.arguments || {},
          status,
          result: data.tool_call.result,
          instructions: data.tool_call.instructions,
          message: data.tool_call.message,
          sequence,
        });
      }

      if (data.type === 'error' && data.error) {
        onErrorFlag();
        callbacks?.onError?.(new Error(data.error));
        shouldStop = true;
      }
    }
    return shouldStop;
  }

  private mapToolStatus(status?: string): 'pending' | 'executing' | 'executed' | 'failed' {
    if (status === 'completed' || status === 'success') return 'executed';
    if (status === 'error' || status === 'failed') return 'failed';
    if (status === 'calling' || status === 'executing') return 'executing';
    return 'executing';
  }

  /**
   * 发送工具调用结果回 Agent（由后端自动执行，这里为空实现）
   */
  async sendToolResult(_toolCallId?: string, _result?: any): Promise<void> {
    return;
  }

  /**
   * 切换 Agent
   */
  switchAgent(agentConfig: AgentConfig): void {
    this.currentAgent = agentConfig;
    this.stopCurrentRun();
    this.sessionId = null;
    this.toolCallSeq = 0;
    this.toolCallMap.clear();
    this.toolStatusMap.clear();
  }

  /**
   * 销毁服务
   */
  destroy(): void {
    this.stopCurrentRun();
    this.sessionId = null;
    this.toolCallMap.clear();
    this.toolStatusMap.clear();
  }

  stopCurrentRun(): boolean {
    if (!this.activeController) return false;
    this.activeController.abort();
    return true;
  }

  static isRunAbortedError(error: unknown): boolean {
    return error instanceof AgentRunAbortedError;
  }

  private static isAbortError(error: unknown): boolean {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return true;
    }
    if (error instanceof Error) {
      return error.name === 'AbortError';
    }
    return false;
  }

  private logToolCall(params: {
    toolId: string;
    toolName: string;
    status: string;
    sequence?: number;
    payload: StreamChunk['tool_call'];
  }): void {
    const argsPreview = this.previewValue(params.payload?.arguments);
    const resultPreview = this.previewValue(params.payload?.result);
    console.info('[工具日志] Agent 触发工具', params.toolName, params.status, argsPreview, resultPreview);
  }

  private previewValue(value: unknown, maxLength = 600): string | undefined {
    if (value === undefined || value === null) return undefined;
    if (typeof value === 'string') {
      return value.length > maxLength ? `${value.slice(0, maxLength)}...` : value;
    }
    try {
      const json = JSON.stringify(value);
      return json.length > maxLength ? `${json.slice(0, maxLength)}...` : json;
    } catch {
      const text = String(value);
      return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
    }
  }
}
