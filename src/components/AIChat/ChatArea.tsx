/**
 * ChatArea 组件 - 消息列表区域
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import type { Message } from '@/type/ai-chat';
import { EventType } from '@/type/ai-chat';
import type { EventBus } from '@/utils/EventBus';
import { MessageBubble } from './MessageBubble';

interface ChatAreaProps {
  eventBus: EventBus;
  messages: Message[];
}

export const ChatArea: React.FC<ChatAreaProps> = ({ eventBus, messages }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [shouldAutoScroll, setShouldAutoScroll] = useState(true);

  // 滚动到底部
  const scrollToBottom = useCallback(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, []);

  // 检测是否在底部
  const isAtBottom = useCallback(() => {
    if (!containerRef.current) return true;
    const { scrollTop, scrollHeight, clientHeight } = containerRef.current;
    return scrollHeight - scrollTop - clientHeight < 50;
  }, []);

  // 监听消息变化，自动滚动
  useEffect(() => {
    if (shouldAutoScroll) {
      requestAnimationFrame(scrollToBottom);
    }
  }, [messages, shouldAutoScroll, scrollToBottom]);

  // 监听滚动
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleScroll = () => {
      setShouldAutoScroll(isAtBottom());
    };

    container.addEventListener('scroll', handleScroll);
    return () => container.removeEventListener('scroll', handleScroll);
  }, [isAtBottom]);

  // 订阅消息事件，强制滚动
  useEffect(() => {
    const handleMessageAdded = (data?: unknown) => {
      const message = data as Message;
      if (message?.role === 'user') {
        setShouldAutoScroll(true);
        requestAnimationFrame(scrollToBottom);
      }
    };

    eventBus.on(EventType.MESSAGE_ADDED, handleMessageAdded);
    return () => eventBus.off(EventType.MESSAGE_ADDED, handleMessageAdded);
  }, [eventBus, scrollToBottom]);

  return (
    <div className="lk-chat-area" ref={containerRef}>
      <div className="lk-messages">
        {messages.map(message => (
          <MessageBubble key={message.id} message={message} eventBus={eventBus} />
        ))}
      </div>
    </div>
  );
};
