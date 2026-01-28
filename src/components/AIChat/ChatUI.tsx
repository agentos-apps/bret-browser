/**
 * ChatUI 主组件 - AI 聊天界面
 */

import React, { useEffect, useState, useCallback } from 'react';
import { ChatArea } from './ChatArea';
import { InputArea } from './InputArea';
import { WorkspacePanel } from './WorkspacePanel';
import { ToolTestPanel } from './ToolTestPanel';
import { EventBus } from '@/utils/EventBus';
import { MessageManager } from '@/services/MessageManager';
import { AgentService } from '@/services/AgentService';
import { Orchestrator } from '@/services/Orchestrator';
import { WorkspaceManager } from '@/services/WorkspaceManager';
import { defaultAgentConfig } from '@/config';
import type { Message, ToolCall, WorkspaceItem } from '@/type/ai-chat';
import { EventType } from '@/type/ai-chat';

export const ChatUI: React.FC = () => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [workspaceItems, setWorkspaceItems] = useState<WorkspaceItem[]>([]);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [toolTestOpen, setToolTestOpen] = useState(false);
  
  // 使用 useState 保证在首次渲染时服务已就绪
  const [eventBus] = useState(() => new EventBus());
  const [messageManager] = useState(() => new MessageManager(eventBus));
  const [agentService] = useState(() => new AgentService(defaultAgentConfig));
  const [orchestrator] = useState(() => new Orchestrator(window.agentAPI));
  const [workspaceManager] = useState(() => new WorkspaceManager(eventBus));
  
  const appendToolCall = useCallback((messageId: string, toolCall: ToolCall): number => {
    const message = messageManager.getMessage(messageId);
    const toolCalls = message?.toolCalls ? [...message.toolCalls] : [];
    toolCalls.push(toolCall);
    messageManager.updateMessage(messageId, { toolCalls });
    setMessages(messageManager.getMessages());
    return toolCalls.length - 1;
  }, [messageManager]);

  const updateToolCallAt = useCallback((messageId: string, index: number, updates: Partial<ToolCall>): void => {
    const message = messageManager.getMessage(messageId);
    if (!message?.toolCalls || !message.toolCalls[index]) return;
    const toolCalls = [...message.toolCalls];
    toolCalls[index] = { ...toolCalls[index], ...updates };
    messageManager.updateMessage(messageId, { toolCalls });
    setMessages(messageManager.getMessages());
  }, [messageManager]);

  const getToolCallAt = useCallback((messageId: string, index: number): ToolCall | null => {
    const message = messageManager.getMessage(messageId);
    return message?.toolCalls?.[index] || null;
  }, [messageManager]);

  // 清理服务
  useEffect(() => {
    return () => {
      eventBus.clear();
      agentService.destroy();
    };
  }, [eventBus, agentService]);

  const syncWorkspace = useCallback(() => {
    setWorkspaceItems(workspaceManager.getItems());
  }, [workspaceManager]);

  useEffect(() => {
    eventBus.on(EventType.WORKSPACE_ADD, syncWorkspace);
    eventBus.on(EventType.WORKSPACE_REMOVE, syncWorkspace);
    eventBus.on(EventType.WORKSPACE_CLEAR, syncWorkspace);
    syncWorkspace();
    return () => {
      eventBus.off(EventType.WORKSPACE_ADD, syncWorkspace);
      eventBus.off(EventType.WORKSPACE_REMOVE, syncWorkspace);
      eventBus.off(EventType.WORKSPACE_CLEAR, syncWorkspace);
    };
  }, [eventBus, syncWorkspace]);

  const handleWorkspaceClear = useCallback(() => {
    workspaceManager.clear();
    syncWorkspace();
  }, [workspaceManager, syncWorkspace]);

  // 处理用户发送消息
  const handleUserMessage = useCallback(async (data: unknown) => {
    const content = data as string;
    
    if (!content.trim()) return;

    orchestrator.reset();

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
      toolCalls: [],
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
          const normalizedToolCall: ToolCall = {
            id: toolCall.id,
            name: toolCall.name,
            args: toolCall.args || {},
            status: 'pending',
            sequence: toolCall.sequence,
          };

          const shouldAutoRun = orchestrator.shouldAutoRun(normalizedToolCall);
          const initialStatus = shouldAutoRun ? 'executing' : 'pending';
          normalizedToolCall.status = initialStatus;
          const toolCallIndex = appendToolCall(aiMessage.id, normalizedToolCall);

          if (shouldAutoRun) {
            // Trigger execution immediately
            eventBus.emit(EventType.TOOL_CONFIRM, { 
              messageId: aiMessage.id,
              toolCallIndex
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
  }, [messageManager, agentService, orchestrator, eventBus, appendToolCall]);

  // Handle Tool Confirmation
  const handleToolConfirm = useCallback(async (data: unknown) => {
    const { messageId, toolCallIndex } = data as { messageId: string, toolCallIndex: number };
    const toolCall = getToolCallAt(messageId, toolCallIndex);
    if (!toolCall) return;

    try {
      if (toolCall.status === 'pending') {
        updateToolCallAt(messageId, toolCallIndex, { status: 'executing' });
      }

      const { actionResult, summary } = await orchestrator.executeTool(toolCall);

      // Send result back to Agent
      if (toolCall.id) {
        await agentService.sendToolResult(toolCall.id, actionResult);
      }

      updateToolCallAt(messageId, toolCallIndex, {
        status: actionResult.success ? 'executed' : 'failed',
        result: summary,
      });
    } catch (error: any) {
      // Report error to Agent if possible, or just log
      if (toolCall.id) {
        try {
          await agentService.sendToolResult(toolCall.id, { success: false, error: { type: 'execution', message: error.message } });
        } catch (e) { console.error('Failed to send error result', e); }
      }

      updateToolCallAt(messageId, toolCallIndex, {
        status: 'failed',
        result: error.message,
      });
    }
  }, [getToolCallAt, updateToolCallAt, agentService, orchestrator]);

  // Handle Tool Rejection
  const handleToolReject = useCallback(async (data: unknown) => {
    const { messageId, toolCallIndex } = data as { messageId: string, toolCallIndex: number };
    const toolCall = getToolCallAt(messageId, toolCallIndex);
    if (!toolCall) return;

    // Notify Agent of rejection
    if (toolCall.id) {
      try {
        await agentService.sendToolResult(toolCall.id, { success: false, error: { type: 'policy', message: '用户拒绝执行该操作' } });
      } catch (e) { console.error('Failed to send rejection', e); }
    }

    updateToolCallAt(messageId, toolCallIndex, { status: 'rejected' });
  }, [getToolCallAt, updateToolCallAt, agentService]);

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
        <div className="lk-header-right">
          {/* <button
            className={`lk-header-btn ${workspaceOpen ? 'is-active' : ''}`}
            onClick={() => setWorkspaceOpen((prev) => !prev)}
            aria-pressed={workspaceOpen}
          >
            工作区
          </button> */}
          {/* <button
            className={`lk-header-btn ${toolTestOpen ? 'is-active' : ''}`}
            onClick={() => setToolTestOpen((prev) => !prev)}
            aria-pressed={toolTestOpen}
          >
            工具测试
          </button> */}
          {/* todo add new chat button and chat history button */}
        </div>
      </div>

      <div className="lk-body">
        <div className="lk-chat-pane">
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

        {toolTestOpen && <ToolTestPanel />}

        {workspaceOpen && (
          <WorkspacePanel
            items={workspaceItems}
            onClear={handleWorkspaceClear}
          />
        )}
      </div>
    </div>
  );
};

// 获取错误消息
function getErrorMessage(error: Error): string {
  const errorMessage = error.message || error.toString() || '';
  
  console.log('errorMessage', errorMessage);
  if (errorMessage.includes('500') || errorMessage.includes('Server responded with 500')) {
    return '连接已断开，请稍后重试。';
  }
  
  if (errorMessage.includes('network') || errorMessage.includes('Network')) {
    return '网络连接失败，请检查网络后重试。';
  }
  
  return '抱歉，消息发送失败，请稍后重试。';
}

export default ChatUI;
