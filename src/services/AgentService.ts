/**
 * Agent 服务 - 集成 liteagent-sdk 进行 AI 对话
 */

import { LiteAgentClient } from 'liteagent-sdk';
import type { AgentConfig, InputMessage, ChatCallbacks } from '../type/ai-chat';

interface ChatSession {
  chat: (
    messages: InputMessage[],
    stream: boolean,
    callbacks: {
      onChunk?: (chunk: { type?: string; part?: string }) => void;
      onComplete?: () => void;
      onFunctionCall?: (functionCall: any) => void;
      onError?: (error: Error) => void;
    },
  ) => Promise<void>;
  sendFunctionCallResult: (functionCallId: string, result: any) => Promise<void>;
}

export class AgentService {
  private client: LiteAgentClient | null = null;
  private session: ChatSession | null = null;
  private currentAgent: AgentConfig;
  private toolCallSeq = 0;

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
    } catch (error) {
      console.error('初始化 LiteAgent 客户端失败:', error);
      throw error;
    }
  }

  /**
   * 初始化会话
   */
  async initSession(): Promise<void> {
    // 如果客户端未初始化（可能被 destroy 后重新使用），先重新初始化
    if (!this.client) {
      this.initClient();
    }

    // 再次检查，如果仍然失败则抛出错误
    if (!this.client) {
      throw new Error('客户端初始化失败');
    }

    try {
      this.session = await this.client.initSession() as ChatSession;
    } catch (error) {
      console.error('初始化会话失败:', error);
      throw error;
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
    if (!this.session) {
      await this.initSession();
    }

    const messages: InputMessage[] = [];
    if (options?.context) {
      messages.push({ type: 'text', message: options.context });
    }
    messages.push({ type: 'text', message: content });

    let fullMessage = '';

    try {
      await this.session!.chat(
        messages,
        true, // 启用流式响应
        {
          onChunk: (chunk) => {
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
          onFunctionCall: (functionCall) => {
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
          onError: (error) => {
            // 检查是否是会话过期错误
            if (this.isSessionExpiredError(error)) {
              console.warn('会话已过期，重置会话');
              this.session = null;
            }
            callbacks?.onError?.(error);
          },
        }
      );
    } catch (error) {
      console.error('发送消息失败:', error);
      
      if (this.isSessionExpiredError(error as Error)) {
        this.session = null;
        // 尝试重试一次
        try {
          await this.initSession();
          fullMessage = '';
          await this.sendMessage(content, callbacks);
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
    if (!this.session) {
      throw new Error('Session not initialized');
    }
    await this.session.sendFunctionCallResult(toolCallId, result);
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
    this.session = null;
    this.initClient();
  }

  /**
   * 销毁服务
   */
  destroy(): void {
    this.session = null;
    this.client = null;
  }
}
