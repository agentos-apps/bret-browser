/**
 * ChatUI 主组件 - AI 聊天界面
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { ChatArea } from './ChatArea';
import { InputArea } from './InputArea';
import { EventBus } from '../utils/EventBus';
import { MessageManager } from '../services/MessageManager';
import { AgentService } from '../services/AgentService';
import { defaultAgentConfig } from '../config';
import type { Message } from '../types';
import { EventType } from '../types';

interface ChatUIProps {
  /** 当前激活的标签页 ID，用于多会话管理 */
  activeTabId?: number | null;
}

// 会话状态存储（按 tabId 存储消息历史）
const sessionStore = new Map<number, Message[]>();

export const ChatUI: React.FC<ChatUIProps> = ({ activeTabId }) => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  
  // 使用 useState 保证在首次渲染时服务已就绪
  const [eventBus] = useState(() => new EventBus());
  const [messageManager] = useState(() => new MessageManager(eventBus));
  const [agentService] = useState(() => new AgentService(defaultAgentConfig));
  
  const currentTabIdRef = useRef<number | null>(null);

  // 清理服务
  useEffect(() => {
    return () => {
      eventBus.clear();
      agentService.destroy();
    };
  }, [eventBus, agentService]);

  // 处理标签页切换 - 保存/恢复会话状态
  useEffect(() => {
    const prevTabId = currentTabIdRef.current;
    
    // 如果是同一个 tab，不做任何处理
    if (prevTabId === activeTabId) {
      return;
    }

    // 保存当前会话（使用 ref 获取最新的 messages，避免依赖 messages）
    if (prevTabId !== null) {
      sessionStore.set(prevTabId, messageManager.getMessages());
    }

    // 恢复新会话
    if (activeTabId !== null && activeTabId !== undefined) {
      const savedMessages = sessionStore.get(activeTabId) || [];
      
      // 重新初始化 MessageManager 的消息
      messageManager.clear();
      savedMessages.forEach(msg => {
        messageManager.addMessage(msg);
      });
      
      setMessages(savedMessages);
    }

    currentTabIdRef.current = activeTabId ?? null;
  }, [activeTabId, messageManager]); // 移除 messages 依赖，避免循环触发

  // 处理用户发送消息
  const handleUserMessage = useCallback(async (data: unknown) => {
    const content = data as string;
    
    if (!content.trim()) return;

    // 添加用户消息
    const userMessage = messageManager.addMessage({
      role: 'user',
      content: content.trim(),
      status: 'sent',
    });

    setMessages(prev => [...prev, userMessage]);

    // 创建 AI 消息占位
    const aiMessage = messageManager.addMessage({
      role: 'assistant',
      content: '',
      status: 'sending',
      agentName: defaultAgentConfig.name,
    });

    setMessages(prev => [...prev, aiMessage]);
    setIsLoading(true);

    try {
      await agentService.sendMessage(content, {
        onChunk: (chunk: string) => {
          messageManager.appendToMessage(aiMessage.id, chunk);
          setMessages(messageManager.getMessages());
        },
        onToolCall: (toolCall: any) => {
          // Auto-allow readPage and clickElement
          const shouldAutoRun = ['readPage', 'clickElement'].includes(toolCall.name);
          const initialStatus = shouldAutoRun ? 'executing' : 'pending';

          messageManager.updateMessage(aiMessage.id, { 
            toolCall: { ...toolCall, status: initialStatus } 
          });
          setMessages(messageManager.getMessages());

          if (shouldAutoRun) {
            // Trigger execution immediately
            eventBus.emit(EventType.TOOL_CONFIRM, { 
              messageId: aiMessage.id, 
              toolCall: { ...toolCall, status: initialStatus } 
            });
          }
        },
        onComplete: () => {
          console.log('onComplete - streaming finished');
          messageManager.updateMessage(aiMessage.id, { status: 'sent' });
          setMessages(messageManager.getMessages());
          setIsLoading(false); // 在流式响应完成后才关闭 loading
        },
        onError: (error: Error) => {
          console.error('消息发送失败:', error);
          const errorMessage = getErrorMessage(error);
          messageManager.updateMessage(aiMessage.id, {
            status: 'error',
            content: errorMessage,
          });
          setMessages(messageManager.getMessages());
          setIsLoading(false); // 在错误回调中关闭 loading
        },
      });
      // 注意：不要在这里设置 setIsLoading(false)
      // 因为 session.chat() 的 Promise 可能在流式响应开始时就 resolve 了
      // 实际的完成状态由 onComplete 回调处理
    } catch (error) {
      console.error('发送消息失败:', error);
      const errorMessage = getErrorMessage(error as Error);
      messageManager.updateMessage(aiMessage.id, {
        status: 'error',
        content: errorMessage,
      });
      setMessages(messageManager.getMessages());
      setIsLoading(false); // 在 catch 中处理同步错误
    }
  }, [messageManager, agentService]);

  // Handle Tool Confirmation
  const handleToolConfirm = useCallback(async (data: unknown) => {
    const { messageId, toolCall } = data as { messageId: string, toolCall: any };
    const message = messageManager.getMessage(messageId);
    if (!message || !toolCall) return;

    const { id, name, args } = toolCall;

    try {
      let resultStr = '';
      let resultData: any = null;

      if (name === 'readPage') {
        const result = await window.agentAPI.readPage();
        if (result) {
          resultData = result;
          resultStr = `Read ${result.content.length} chars. Title: ${result.title}`;
        } else {
          resultData = { error: 'Failed to read page' };
          resultStr = 'Failed to read page (no content)';
        }
      } else if (name === 'clickElement' || name === 'inputElement') {
        const actionType = name === 'clickElement' ? 'click' : 'input';
        const actionArgs = { 
          type: actionType, 
          id: args.id,
          selector: args.selector, 
          value: args.value 
        } as any;
        
        const result = await window.agentAPI.executeAction(actionArgs);
        if (result.success) {
          resultData = { success: true };
          resultStr = 'Success';
        } else {
          resultData = { success: false, error: result.error };
          resultStr = `Error: ${result.error}`;
        }
      }

      // Send result back to Agent
      if (id) {
         await agentService.sendToolResult(id, resultData);
      }

      messageManager.updateMessage(messageId, {
        toolCall: {
          ...toolCall,
          status: 'executed',
          result: resultStr
        }
      });
    } catch (error: any) {
      // Report error to Agent if possible, or just log
      if (id) {
         try {
            await agentService.sendToolResult(id, { error: error.message });
         } catch (e) { console.error('Failed to send error result', e); }
      }

      messageManager.updateMessage(messageId, {
        toolCall: {
          ...toolCall,
          status: 'failed',
          result: error.message
        }
      });
    }
    setMessages(messageManager.getMessages());
  }, [messageManager, agentService]);

  // Handle Tool Rejection
  const handleToolReject = useCallback(async (data: unknown) => {
    const { messageId, toolCall } = data as { messageId: string, toolCall: any };
    const message = messageManager.getMessage(messageId);
    if (!message || !toolCall) return;

    // Notify Agent of rejection
    if (toolCall.id) {
       try {
          await agentService.sendToolResult(toolCall.id, { error: 'User rejected the action' });
       } catch (e) { console.error('Failed to send rejection', e); }
    }

    messageManager.updateMessage(messageId, {
      toolCall: {
        ...toolCall,
        status: 'rejected'
      }
    });
    setMessages(messageManager.getMessages());
  }, [messageManager, agentService]);

  // Register Tool Events
  useEffect(() => {
    eventBus.on(EventType.TOOL_CONFIRM, handleToolConfirm);
    eventBus.on(EventType.TOOL_REJECT, handleToolReject);
    return () => {
      eventBus.off(EventType.TOOL_CONFIRM, handleToolConfirm);
      eventBus.off(EventType.TOOL_REJECT, handleToolReject);
    };
  }, [eventBus, handleToolConfirm, handleToolReject]);

  // 监听消息发送事件
  useEffect(() => {
    eventBus.on(EventType.MESSAGE_SEND, handleUserMessage);
    return () => eventBus.off(EventType.MESSAGE_SEND, handleUserMessage);
  }, [eventBus, handleUserMessage]);

  return (
    <div className="lk-chatkit-root">
      {/* Header */}
      <div className="lk-header">
        <div className="lk-header-left">
          <span className="lk-header-title">LiteAgent</span>
        </div>
      </div>

      {/* Chat Area */}
      <ChatArea 
        eventBus={eventBus} 
        messages={messages} 
      />

      {/* Input Area */}
      <InputArea 
        eventBus={eventBus} 
        disabled={isLoading}
      />
    </div>
  );
};

// 获取错误消息
function getErrorMessage(error: Error): string {
  const errorMessage = error.message || error.toString() || '';
  
  if (errorMessage.includes('500') || errorMessage.includes('Server responded with 500')) {
    return '连接已断开，请稍后重试。';
  }
  
  if (errorMessage.includes('network') || errorMessage.includes('Network')) {
    return '网络连接失败，请检查网络后重试。';
  }
  
  return '抱歉，消息发送失败，请稍后重试。';
}

export default ChatUI;
