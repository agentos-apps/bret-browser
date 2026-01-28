/**
 * 消息管理器 - 管理聊天消息的增删改查
 */

import type { Message, MessageRole, MessageStatus } from '../type/ai-chat';
import { EventType } from '../type/ai-chat';
import { EventBus } from '../utils/EventBus';

export class MessageManager {
  private messages: Message[] = [];
  private eventBus: EventBus;

  constructor(eventBus: EventBus) {
    this.eventBus = eventBus;
  }

  /**
   * 添加消息
   */
  addMessage(messageData: Partial<Message>): Message {
    const message: Message = {
      id: this.generateId(),
      timestamp: Date.now(),
      role: messageData.role || 'user',
      content: messageData.content || '',
      agentName: messageData.agentName,
      status: messageData.status || 'sent',
      toolCalls: messageData.toolCalls || [],
    };

    this.messages.push(message);
    this.eventBus.emit(EventType.MESSAGE_ADDED, message);
    
    return message;
  }

  /**
   * 更新消息
   */
  updateMessage(
    messageId: string,
    updates: Partial<Omit<Message, 'id' | 'timestamp'>>
  ): Message | null {
    const message = this.messages.find(m => m.id === messageId);
    if (!message) {
      return null;
    }

    Object.assign(message, updates);
    this.eventBus.emit(EventType.MESSAGE_UPDATED, message);
    
    return message;
  }

  /**
   * 追加内容到消息（用于流式响应）
   */
  appendToMessage(messageId: string, chunk: string): Message | null {
    const message = this.messages.find(m => m.id === messageId);
    if (!message) {
      return null;
    }

    // 如果状态是 sending，开始接收数据时改为 streaming
    if (message.status === 'sending') {
      message.status = 'streaming';
    }

    message.content += chunk;
    this.eventBus.emit(EventType.MESSAGE_UPDATED, message);
    
    return message;
  }

  /**
   * 获取所有消息
   */
  getMessages(): Message[] {
    return [...this.messages];
  }

  /**
   * 覆盖当前消息（用于会话切换）
   */
  setMessages(messages: Message[]): void {
    this.messages = [...messages];
    this.eventBus.emit(EventType.MESSAGES_CLEARED);
  }

  /**
   * 获取单条消息
   */
  getMessage(messageId: string): Message | null {
    return this.messages.find(m => m.id === messageId) || null;
  }

  /**
   * 清空所有消息
   */
  clear(): void {
    this.messages = [];
    this.eventBus.emit(EventType.MESSAGES_CLEARED);
  }

  /**
   * 生成唯一 ID
   */
  private generateId(): string {
    return `msg_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
  }
}
