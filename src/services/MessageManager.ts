/**
 * 消息管理器 - 管理聊天消息的增删改查
 */

import type { Message, MessageDisplayType, MessageRole, MessageStatus } from '../type/ai-chat';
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
    const content = messageData.content || '';
    const message: Message = {
      id: this.generateId(),
      timestamp: Date.now(),
      role: messageData.role || 'user',
      displayType: messageData.displayType || this.inferDisplayType(messageData.role || 'user'),
      content,
      agentName: messageData.agentName,
      status: messageData.status || 'sent',
      runId: messageData.runId,
      taskState: messageData.taskState,
      hasImageAttachment: messageData.hasImageAttachment,
      attachments: messageData.attachments || [],
      toolCalls: messageData.toolCalls || [],
      parts: messageData.parts || this.buildDefaultParts(content, messageData.attachments),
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

    // 更新 parts
    if (!message.parts) {
      message.parts = [{ type: 'text', content: message.content }];
    } else {
      const lastPart = message.parts[message.parts.length - 1];
      if (lastPart && lastPart.type === 'text') {
        lastPart.content += chunk;
      } else {
        message.parts.push({ type: 'text', content: chunk });
      }
    }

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
   * 删除单条消息
   */
  removeMessage(messageId: string): boolean {
    const index = this.messages.findIndex((m) => m.id === messageId);
    if (index < 0) return false;
    const [removed] = this.messages.splice(index, 1);
    this.eventBus.emit(EventType.MESSAGE_DELETED, removed);
    return true;
  }

  /**
   * 生成唯一 ID
   */
  private generateId(): string {
    return `msg_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
  }

  private inferDisplayType(role: MessageRole): MessageDisplayType {
    if (role === 'assistant') return 'assistant';
    if (role === 'system') return 'system_hidden';
    return 'user';
  }

  private buildDefaultParts(content: string, attachments?: Message['attachments']): Message['parts'] {
    const parts: NonNullable<Message['parts']> = [];
    if (content) {
      parts.push({ type: 'text', content });
    }
    for (const attachment of attachments || []) {
      if (attachment.kind !== 'image' || !attachment.url) continue;
      parts.push({
        type: 'image',
        url: attachment.url,
        attachmentId: attachment.id,
        mimeType: attachment.mimeType,
        name: attachment.name,
        width: attachment.width,
        height: attachment.height,
      });
    }
    return parts;
  }
}
