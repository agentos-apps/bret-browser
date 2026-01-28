/**
 * Agent 服务 - 集成 liteagent-sdk 进行 AI 对话
 */

import { LiteAgentClient } from 'liteagent-sdk';
import type { AgentConfig, InputMessage, ChatCallbacks } from '../type/ai-chat';

export class AgentService {
  private client: LiteAgentClient | null = null;
  private currentAgent: AgentConfig;
  private toolCallSeq = 0;
  private sessionInitialized = false;

  constructor(agentConfig: AgentConfig) {
    this.currentAgent = agentConfig;
    this.initClient();
  }

  /**
   * 初始化客户端
   */
  private initClient(): void {
    try {
      this.client = new LiteAgentClient({
        apiKey: this.currentAgent.apiKey,
        baseUrl: this.currentAgent.baseUrl,
        enableDebugLogs: false,
      });
      this.sessionInitialized = false;
    } catch (error) {
      console.error('初始化 LiteAgent 客户端失败:', error);
      throw error;
    }
  }

  /**
   * 确保客户端可用
   */
  private ensureClient(): LiteAgentClient {
    if (!this.client) {
      this.initClient();
    }
    if (!this.client) {
      throw new Error('客户端初始化失败');
    }
    return this.client;
  }

  /**
   * 初始化会话
   */
  async initSession(): Promise<void> {
    const client = this.ensureClient();
    try {
      await client.initSession();
      this.sessionInitialized = true;
    } catch (error) {
      console.error('初始化会话失败:', error);
      throw error;
    }
  }

  /**
   * 启动新会话并返回会话 ID
   */
  async startNewSession(): Promise<string | null> {
    await this.initSession();
    return this.getSessionId();
  }

  /**
   * 获取当前会话 ID
   */
  getSessionId(): string | null {
    return this.client?.getSessionId() ?? null;
  }

  /**
   * 恢复已有会话
   */
  restoreSession(sessionId: string): void {
    const client = this.ensureClient();
    client.restoreSession(sessionId);
    this.sessionInitialized = true;
  }

  /**
   * 获取会话历史
   */
  async getHistory(): Promise<any[]> {
    const client = this.ensureClient();
    return await client.getHistory();
  }

  /**
   * 清除当前会话
   */
  async clearSession(): Promise<void> {
    if (this.client) {
      await this.client.clear();
      this.sessionInitialized = false;
    }
  }

  /**
   * 发送消息（流式响应）
   */
  async sendMessage(
    content: string,
    callbacks?: ChatCallbacks,
    options?: { context?: string }
  ): Promise<void> {
    this.toolCallSeq = 0;
    const client = this.ensureClient();

    if (!this.sessionInitialized) {
      await this.initSession();
    }

    const messages: InputMessage[] = [];
    if (options?.context) {
      messages.push({ type: 'text', message: options.context });
    }
    messages.push({ type: 'text', message: content });

    let fullMessage = '';

    try {
      await client.chat(
        messages,
        true, // 启用流式响应
        {
          onChunk: (chunk: { type?: string; part?: string }) => {
            // 过滤掉思考过程，只显示最终回答
            if (chunk.type === 'reasoningContent') {
              return;
            }
            
            const text = chunk.part || '';
            fullMessage += text;
            callbacks?.onChunk?.(text);
          },
          onComplete: () => {
            callbacks?.onComplete?.(fullMessage);
          },
          onFunctionCall: (functionCall: any) => {
            // Normalize the function call structure for the UI
            // SDK might return { content: { id, name, arguments: string } }
            const raw = functionCall.content || functionCall;
            
            let parsedArgs = {};
            try {
              parsedArgs = typeof raw.arguments === 'string' 
                ? JSON.parse(raw.arguments) 
                : (raw.arguments || raw.args || {});
            } catch (e) {
              console.error('Failed to parse function arguments', e);
              parsedArgs = { raw: raw.arguments };
            }

            const sequence = this.toolCallSeq + 1;
            this.toolCallSeq = sequence;

            callbacks?.onToolCall?.({
              id: raw.id,
              name: raw.name,
              args: parsedArgs,
              status: 'pending',
              sequence
            });
          },
          onError: (error: Error) => {
            // 检查是否是会话过期错误
            if (this.isSessionExpiredError(error)) {
              console.warn('会话已过期，重置会话');
              this.sessionInitialized = false;
            }
            callbacks?.onError?.(error);
          },
        }
      );
    } catch (error) {
      console.error('发送消息失败:', error);
      
      if (this.isSessionExpiredError(error as Error)) {
        this.sessionInitialized = false;
        // 尝试重试一次
        try {
          await this.initSession();
          fullMessage = '';
          await this.sendMessage(content, callbacks, options);
          return;
        } catch (retryError) {
          callbacks?.onError?.(retryError as Error);
          throw retryError;
        }
      }
      
      callbacks?.onError?.(error as Error);
      throw error;
    }
  }

  /**
   * 发送工具调用结果回 Agent
   */
  async sendToolResult(toolCallId: string, result: any): Promise<void> {
    const client = this.ensureClient();
    if (!this.sessionInitialized) {
      throw new Error('Session not initialized');
    }
    await client.sendFunctionCallResult(toolCallId, result);
  }

  /**
   * 检查是否是会话过期错误
   */
  private isSessionExpiredError(error: Error): boolean {
    if (!error) return false;
    
    const errorMessage = error.message || error.toString() || '';
    if (errorMessage.includes('500') || errorMessage.includes('Server responded with 500')) {
      return true;
    }
    
    return false;
  }

  /**
   * 切换 Agent
   */
  switchAgent(agentConfig: AgentConfig): void {
    this.currentAgent = agentConfig;
    this.initClient();
  }

  /**
   * 销毁服务
   */
  destroy(): void {
    this.client = null;
    this.sessionInitialized = false;
  }
}
