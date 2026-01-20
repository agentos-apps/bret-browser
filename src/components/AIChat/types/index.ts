/**
 * AI Chat 类型定义
 */

// ============ Agent 配置 ============

export interface AgentConfig {
  /** Agent 显示名称 */
  name: string;
  /** 后端 API 地址 */
  baseUrl: string;
  /** 认证密钥 */
  apiKey: string;
  /** 模型类型 */
  modelType?: string;
  /** 图标 URL */
  iconUrl?: string;
}

// ============ 消息相关 ============

export type MessageRole = 'user' | 'assistant' | 'system';

export type MessageStatus = 'sending' | 'sent' | 'error' | 'streaming';

export interface Message {
  /** 消息唯一 ID */
  id: string;
  /** 角色 */
  role: MessageRole;
  /** 消息内容 */
  content: string;
  /** 时间戳 */
  timestamp: number;
  /** 使用的 Agent 名称 */
  agentName?: string;
  /** 消息状态 */
  status?: MessageStatus;
  /** 错误信息 */
  error?: string;
  /** Agent 工具调用请求 */
  toolCall?: {
    id: string;
    name: 'readPage' | 'clickElement' | 'inputElement';
    args: any;
    status: 'pending' | 'approved' | 'rejected' | 'executed' | 'failed';
    result?: string;
  };
}

// ============ 事件类型 ============

export enum EventType {
  MESSAGE_ADDED = 'message:added',
  MESSAGE_UPDATED = 'message:updated',
  MESSAGE_DELETED = 'message:deleted',
  MESSAGES_CLEARED = 'messages:cleared',
  MESSAGE_SEND = 'message:send',
  TYPING_START = 'typing:start',
  TYPING_STOP = 'typing:stop',
  TOOL_CONFIRM = 'tool:confirm',
  TOOL_REJECT = 'tool:reject',
}

// ============ 输入消息类型 ============

export interface InputMessage {
  type: 'text' | 'imageUrl';
  message: string;
}

// ============ 聊天回调 ============

export interface ChatCallbacks {
  onChunk?: (chunk: string) => void;
  onToolCall?: (toolCall: any) => void;
  onComplete?: (fullMessage: string) => void;
  onError?: (error: Error) => void;
}
