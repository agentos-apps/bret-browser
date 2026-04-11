/**
 * ChatUI 主组件 - AI 聊天界面
 */

import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { ChatArea } from './ChatArea';
import { InputArea } from './InputArea';
import { HistoryPanel, type LocalChatSession } from './HistoryPanel';
import { ToolTestPanel } from './ToolTestPanel';
import { EventBus } from '@/utils/EventBus';
import { MessageManager } from '@/services/MessageManager';
import {
  AgentRunAbortedError,
  AgentService,
  type BackendAgentMessage,
  type BackendAgentSession,
} from '@/services/AgentService';
import { defaultAgentConfig } from '@/config';
import type { Message, MessageAttachment, ToolCall, MessageSendPayload, AttachedTab, MessageContext } from '@/type/ai-chat';
import { EventType } from '@/type/ai-chat';
import { useTabs } from '@/hooks/useTabs';
import { filterAttachableTabs, isAttachableTab } from '@/utils/attachedTabs';

const parseTimestamp = (value: unknown): number => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return Date.now();
};

const mapToolStatus = (status: unknown): ToolCall['status'] => {
  if (status === 'success' || status === 'completed') return 'executed';
  if (status === 'error' || status === 'failed') return 'failed';
  if (status === 'calling' || status === 'executing') return 'executing';
  return 'executing';
};

const toMessageParts = (message: Message): Message['parts'] => {
  const parts: NonNullable<Message['parts']> = [];
  if (message.content && message.displayType !== 'tool_call' && message.displayType !== 'reasoning') {
    parts.push({ type: 'text', content: message.content });
  }
  if (message.attachments?.length) {
    message.attachments.forEach((attachment) => {
      if (attachment.kind !== 'image' || !attachment.url) return;
      parts.push({
        type: 'image',
        url: attachment.url,
        attachmentId: attachment.id,
        mimeType: attachment.mimeType,
        name: attachment.name,
        width: attachment.width,
        height: attachment.height,
      });
    });
  }
  if (message.toolCalls?.length) {
    message.toolCalls.forEach((tool) => {
      parts.push({ type: 'tool', toolCallId: tool.id });
    });
  }
  return parts;
};

const extractImageAttachments = (raw: BackendAgentMessage): NonNullable<Message['attachments']> => {
  const attachments: NonNullable<Message['attachments']> = [];
  const seen = new Set<string>();

  const pushAttachment = (attachment: MessageAttachment) => {
    if (attachment.kind !== 'image' || !attachment.url) return;
    const key = attachment.id || attachment.url;
    if (seen.has(key)) return;
    seen.add(key);
    attachments.push(attachment);
  };

  if (Array.isArray(raw.attachments)) {
    raw.attachments.forEach((attachment) => {
      if (attachment?.kind !== 'image' || typeof attachment.url !== 'string' || !attachment.url) return;
      pushAttachment(attachment);
    });
  }

  if (Array.isArray(raw.parts)) {
    raw.parts.forEach((part, index) => {
      if (part?.type !== 'image' || typeof part.url !== 'string' || !part.url) return;
      pushAttachment({
        id: part.attachmentId || `${raw.id || 'msg'}_part_image_${index + 1}`,
        kind: 'image',
        url: part.url,
        mimeType: part.mimeType,
        name: part.name,
        width: part.width,
        height: part.height,
      });
    });
  }

  return attachments;
};

const mapBackendMessage = (raw: BackendAgentMessage): Message => {
  const toolCalls = Array.isArray(raw.tool_calls)
    ? raw.tool_calls.map((tool, index) => {
      const base = raw.id || `msg_${Date.now()}_${index}`;
      const toolName = typeof tool.tool_name === 'string' ? tool.tool_name : 'browser_snapshot';
      const persistedToolId = typeof tool.id === 'string' && tool.id.trim() ? tool.id.trim() : '';
      return {
        id: persistedToolId || `${base}_tool_${index + 1}`,
        name: toolName as ToolCall['name'],
        status: mapToolStatus(tool.status),
        args: tool.arguments || {},
        result: tool.result,
        instructions: tool.instructions,
        message: tool.message,
      } satisfies ToolCall;
    })
    : [];

  const message: Message = {
    id: typeof raw.id === 'string' ? raw.id : `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    role: raw.role === 'assistant' || raw.role === 'system' ? raw.role : 'user',
    displayType: raw.displayType === 'reasoning' || raw.displayType === 'tool_call' || raw.displayType === 'system_hidden' || raw.displayType === 'assistant' || raw.displayType === 'user'
      ? raw.displayType
      : raw.role === 'assistant'
        ? 'assistant'
        : raw.role === 'system'
          ? 'system_hidden'
          : 'user',
    content: typeof raw.content === 'string' ? raw.content : '',
    runId: typeof raw.runId === 'string' ? raw.runId : undefined,
    taskState: raw.taskState,
    hasImageAttachment: raw.hasImageAttachment === true,
    timestamp: parseTimestamp(raw.timestamp),
    status: raw.status === 'sending' || raw.status === 'streaming' || raw.status === 'executing' || raw.status === 'sent' || raw.status === 'error'
      ? raw.status
      : 'sent',
    attachments: extractImageAttachments(raw),
    toolCalls,
    parts: Array.isArray(raw.parts) ? raw.parts : undefined,
  };
  if (!message.parts) {
    message.parts = toMessageParts(message);
  }
  return message;
};

const createSessionFromBackend = (raw: BackendAgentSession): LocalChatSession | null => {
  if (!raw || typeof raw.id !== 'string' || !raw.id) return null;
  const messages = Array.isArray(raw.messages)
    ? raw.messages.map(mapBackendMessage)
    : [];
  const title = deriveSessionTitle('新聊天', messages);
  const createdAt = parseTimestamp(raw.created_at);
  const updatedAt = parseTimestamp(raw.updated_at);
  const now = Date.now();
  return {
    id: raw.id,
    title,
    createdAt: Number.isFinite(createdAt) ? createdAt : now,
    updatedAt: Number.isFinite(updatedAt) ? updatedAt : now,
    messages,
  };
};

const createEmptySession = (id: string): LocalChatSession => {
  const now = Date.now();
  return {
    id,
    title: '新聊天',
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
};

const getMessageSignature = (messages: Message[]): string => {
  if (!messages.length) return 'empty';
  const last = messages[messages.length - 1];
  return `${messages.length}:${last.id}:${last.content.length}:${last.attachments?.length || 0}:${last.parts?.length || 0}`;
};

const deriveSessionTitle = (currentTitle: string, messages: Message[]): string => {
  if (currentTitle !== '新聊天') return currentTitle;
  const firstUser = messages.find((message) => message.role === 'user');
  if (!firstUser) return currentTitle;
  const firstLine = firstUser.content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  if (firstLine) {
    return firstLine.length > 18 ? `${firstLine.slice(0, 18)}...` : firstLine;
  }
  if (firstUser.hasImageAttachment) {
    const language = typeof navigator !== 'undefined' ? navigator.language.toLowerCase() : '';
    return language.startsWith('zh') ? '[图片]' : '[Image]';
  }
  return currentTitle;
};

const shouldRecordSession = (messages: Message[]): boolean => (
  messages.some((message) => (
    message.role === 'user'
    && (
      Boolean(message.content?.trim())
      || Boolean(message.attachments?.length)
      || message.hasImageAttachment === true
    )
  ))
);

export const ChatUI: React.FC = () => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [toolTestOpen, setToolTestOpen] = useState(false);
  const [chatSessions, setChatSessions] = useState<LocalChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [sessionPanelOpen, setSessionPanelOpen] = useState(false);
  const [sessionsLoaded, setSessionsLoaded] = useState(false);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);
  const [executingToolsCount, setExecutingToolsCount] = useState(0);
  const [isStopping, setIsStopping] = useState(false);
  const lastMessageSignatureRef = useRef<string>('empty');
  const activeAssistantMessageIdRef = useRef<string | null>(null);
  const activeReasoningMessageIdRef = useRef<string | null>(null);
  const activeRunIdRef = useRef(0);
  const sessionPanelRef = useRef<HTMLDivElement>(null);
  const sessionBtnRef = useRef<HTMLButtonElement>(null);
  const toolTestPanelRef = useRef<HTMLDivElement>(null);
  const toolTestBtnRef = useRef<HTMLButtonElement>(null);

  // 获取浏览器标签页信息
  const { tabs, activeTabId } = useTabs();

  // 计算当前活动标签页（排除系统页和空白页）
  const currentTab = useMemo<AttachedTab | undefined>(() => {
    if (!activeTabId) return undefined;
    const tab = tabs.find((t) => t.id === activeTabId);
    if (!tab) return undefined;
    const attachedTab = {
      id: tab.id,
      title: tab.title,
      url: tab.url,
      favicon: tab.favicon,
    };
    return isAttachableTab(attachedTab) ? attachedTab : undefined;
  }, [tabs, activeTabId]);

  // 使用 useState 保证在首次渲染时服务已就绪
  const [eventBus] = useState(() => new EventBus());
  const [messageManager] = useState(() => new MessageManager(eventBus));
  const [agentService] = useState(() => new AgentService(defaultAgentConfig));

  // Click outside to close floating panels
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      
      // Session Panel
      if (
        sessionPanelOpen &&
        sessionPanelRef.current &&
        !sessionPanelRef.current.contains(target) &&
        sessionBtnRef.current &&
        !sessionBtnRef.current.contains(target)
      ) {
        setSessionPanelOpen(false);
      }

      // Tool Test Panel
      if (
        toolTestOpen &&
        toolTestPanelRef.current &&
        !toolTestPanelRef.current.contains(target) &&
        toolTestBtnRef.current &&
        !toolTestBtnRef.current.contains(target)
      ) {
        setToolTestOpen(false);
      }

    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [sessionPanelOpen, toolTestOpen]);

  const upsertToolCall = useCallback((messageId: string, toolCall: ToolCall): void => {
    const message = messageManager.getMessage(messageId);
    if (!message) return;

    const toolCalls = message.toolCalls ? [...message.toolCalls] : [];
    const parts = message.parts ? [...message.parts] : [];
    
    const existingIndex = toolCalls.findIndex((item) => item.id === toolCall.id);
    if (existingIndex >= 0) {
      toolCalls[existingIndex] = { ...toolCalls[existingIndex], ...toolCall };
    } else {
      toolCalls.push(toolCall);
      // 新增工具调用时，添加到 parts 末尾
      parts.push({ type: 'tool', toolCallId: toolCall.id });
    }
    
    // 如果状态是 sending，收到工具调用时改为 executing
    const updates: Partial<Message> = { toolCalls, parts };
    if (message.status === 'sending') {
      updates.status = 'executing';
    }

    messageManager.updateMessage(messageId, updates);
    setMessages(messageManager.getMessages());
  }, [messageManager]);

  // 清理服务
  useEffect(() => {
    return () => {
      eventBus.clear();
      agentService.destroy();
    };
  }, [eventBus, agentService]);

  const createAndActivateSession = useCallback(async (): Promise<LocalChatSession | null> => {
    const created = await agentService.createAgentSession().catch(() => null);
    const createdSessionId = created?.id || await agentService.startNewSession().catch(() => null);
    if (!createdSessionId) return null;

    return createEmptySession(createdSessionId);
  }, [agentService]);

  useEffect(() => {
    let disposed = false;
    const initSessions = async () => {
      try {
        const remoteSessions = await agentService.listAgentSessions();
        const initialSessions = remoteSessions
          .map(createSessionFromBackend)
          .filter((item): item is LocalChatSession => Boolean(item))
          .filter((item) => shouldRecordSession(item.messages))
          .sort((a, b) => b.updatedAt - a.updatedAt);

        if (disposed) return;

        setChatSessions(initialSessions);
        const active = initialSessions[0] || null;
        setActiveSessionId(active?.id || null);

        const nextMessages = active?.messages || [];
        messageManager.setMessages(nextMessages);
        setMessages(nextMessages);
        lastMessageSignatureRef.current = getMessageSignature(nextMessages);
        setSessionsLoaded(true);

        if (active) {
          agentService.restoreSession(active.id);
        } else {
          await agentService.clearSession();
        }
      } catch (error) {
        console.error('初始化会话失败:', error);
        if (disposed) return;
        setChatSessions([]);
        setActiveSessionId(null);
        messageManager.clear();
        setMessages([]);
        setSessionsLoaded(true);
      }
    };

    initSessions();
    return () => {
      disposed = true;
    };
  }, [agentService, messageManager]);

  useEffect(() => {
    if (!sessionsLoaded || !activeSessionId) return;
    const signature = getMessageSignature(messages);
    if (signature === lastMessageSignatureRef.current) return;
    lastMessageSignatureRef.current = signature;
    setChatSessions((prev) => {
      const exists = prev.find((session) => session.id === activeSessionId);
      if (!shouldRecordSession(messages)) {
        if (!exists) return prev;
        return prev.filter((session) => session.id !== activeSessionId);
      }

      const base = exists || createEmptySession(activeSessionId);
      const nextTitle = deriveSessionTitle(base.title, messages);
      const nextSession: LocalChatSession = {
        ...base,
        title: nextTitle,
        messages: [...messages],
        updatedAt: Date.now(),
      };

      void agentService.upsertAgentSessionSnapshot(nextSession).catch((error) => {
        console.warn('保存会话快照失败:', error);
      });

      const rest = prev.filter((session) => session.id !== activeSessionId);
      return [nextSession, ...rest].sort((a, b) => b.updatedAt - a.updatedAt);
    });
  }, [messages, activeSessionId, sessionsLoaded, agentService]);

  const activateSession = useCallback(async (session: LocalChatSession) => {
    setActiveSessionId(session.id);
    messageManager.setMessages(session.messages || []);
    setMessages(session.messages || []);
    lastMessageSignatureRef.current = getMessageSignature(session.messages || []);
    setIsLoading(false);
    setIsStopping(false);
    activeAssistantMessageIdRef.current = null;
    activeReasoningMessageIdRef.current = null;
    activeRunIdRef.current += 1;
    agentService.stopCurrentRun();
    agentService.restoreSession(session.id);
  }, [agentService, messageManager]);

  const handleNewChat = useCallback(async () => {
    setActiveSessionId(null);
    messageManager.clear();
    setMessages([]);
    lastMessageSignatureRef.current = 'empty';
    setIsLoading(false);
    setIsStopping(false);
    activeAssistantMessageIdRef.current = null;
    activeReasoningMessageIdRef.current = null;
    activeRunIdRef.current += 1;
    agentService.stopCurrentRun();
    await agentService.clearSession();
    setSessionPanelOpen(false);
  }, [agentService, messageManager]);

  const handleSwitchSession = useCallback(async (sessionId: string) => {
    const target = chatSessions.find((session) => session.id === sessionId);
    if (!target || target.id === activeSessionId) return;
    let nextSession = target;
    try {
      const remote = await agentService.getAgentSession(sessionId);
      const latest = remote ? createSessionFromBackend(remote) : null;
      if (latest) {
        nextSession = latest;
        setChatSessions((prev) => prev.map((item) => (item.id === sessionId ? latest : item)));
      }
    } catch (error) {
      console.warn('拉取会话详情失败，使用本地缓存:', error);
    }
    await activateSession(nextSession);
    setSessionPanelOpen(false);
  }, [chatSessions, activeSessionId, activateSession, agentService]);

  const handleDeleteSession = useCallback(async (sessionId: string) => {
    if (deletingSessionId) return;
    const target = chatSessions.find((session) => session.id === sessionId);
    if (!target) return;

    const confirmed = window.confirm(`确定删除会话「${target.title || '新聊天'}」吗？`);
    if (!confirmed) return;

    setDeletingSessionId(sessionId);
    try {
      await agentService.deleteAgentSession(sessionId);

      const remainingSessions = chatSessions.filter((session) => session.id !== sessionId);
      setChatSessions(remainingSessions);

      if (activeSessionId !== sessionId) return;

      const nextSession = [...remainingSessions].sort((a, b) => b.updatedAt - a.updatedAt)[0] || null;
      if (nextSession) {
        await handleSwitchSession(nextSession.id);
        return;
      }

      setActiveSessionId(null);
      messageManager.clear();
      setMessages([]);
      lastMessageSignatureRef.current = 'empty';
      setIsStopping(false);
      activeAssistantMessageIdRef.current = null;
      activeReasoningMessageIdRef.current = null;
      activeRunIdRef.current += 1;
      agentService.stopCurrentRun();
      await agentService.clearSession();
    } catch (error) {
      console.error('删除会话失败:', error);
      window.alert('删除会话失败，请稍后重试。');
    } finally {
      setDeletingSessionId(null);
    }
  }, [
    deletingSessionId,
    chatSessions,
    activeSessionId,
    agentService,
    handleSwitchSession,
    messageManager,
  ]);

  const handleStopAgentRun = useCallback((targetRunId?: string) => {
    if (!isLoading || isStopping) return;
    const stopped = targetRunId ? agentService.stopRun(targetRunId) : agentService.stopCurrentRun();
    if (!stopped) return;

    setIsStopping(true);
    activeRunIdRef.current += 1;

    const runningUserMessage = messageManager.getMessages().find((message) => message.role === 'user' && message.taskState === 'running');
    if (runningUserMessage) {
      messageManager.updateMessage(runningUserMessage.id, { taskState: 'stopped' });
    }

    const messageId = activeAssistantMessageIdRef.current;
    if (!messageId) {
      setIsLoading(false);
      setIsStopping(false);
      return;
    }

    const currentMessage = messageManager.getMessage(messageId);
    const reasoningMessageId = activeReasoningMessageIdRef.current;
    if (reasoningMessageId) {
      messageManager.updateMessage(reasoningMessageId, { status: 'sent' });
      activeReasoningMessageIdRef.current = null;
    }
    if (!currentMessage) {
      activeAssistantMessageIdRef.current = null;
      setIsLoading(false);
      setIsStopping(false);
      return;
    }

    const hasContent = Boolean(currentMessage.content.trim());
    const hasToolCalls = Boolean(currentMessage.toolCalls?.length);
    if (!hasContent && !hasToolCalls) {
      messageManager.removeMessage(messageId);
      activeAssistantMessageIdRef.current = null;
      activeReasoningMessageIdRef.current = null;
      setMessages(messageManager.getMessages());
      setIsLoading(false);
      setIsStopping(false);
      return;
    }

    const toolCalls = currentMessage.toolCalls?.map((tool) => {
      if (tool.status !== 'executing') return tool;
      return {
        ...tool,
        status: 'failed' as const,
        result: tool.result || '任务已被用户手动停止',
      };
    }) || [];

    messageManager.updateMessage(messageId, {
      status: 'sent',
      toolCalls,
    });
    activeAssistantMessageIdRef.current = null;
    setMessages(messageManager.getMessages());
    setIsLoading(false);
    setIsStopping(false);
  }, [agentService, isLoading, isStopping, messageManager]);

  // 处理用户发送消息
  const handleUserMessage = useCallback(async (data: unknown) => {
    // 兼容旧格式（字符串）和新格式（对象）
    const payload = data as MessageSendPayload | string;
    
    const content = typeof payload === 'string' 
      ? payload 
      : payload.content;
    
    const attachedTabs = typeof payload === 'object' && payload.attachedTabs
      ? filterAttachableTabs(payload.attachedTabs)
      : undefined;
    const attachments = typeof payload === 'object' && Array.isArray(payload.attachments)
      ? payload.attachments.filter((item) => typeof item?.dataUrl === 'string')
      : undefined;
    const hasImageAttachments = Boolean(attachments?.some((item) => item.dataUrl.startsWith('data:image/')));
    
    const messageAttachments = attachments
      ?.filter((item) => item.dataUrl.startsWith('data:image/'))
      .map((item) => ({
        kind: 'image' as const,
        url: item.dataUrl,
        mimeType: item.mimeType,
        name: item.name,
      }));

    if (!content.trim() && !hasImageAttachments) return;

    if (!activeSessionId) {
      const created = await createAndActivateSession();
      if (!created) return;
      await activateSession(created);
    }

    // 添加用户消息
    const userMessage = messageManager.addMessage({
      role: 'user',
      displayType: 'user',
      content: content.trim(),
      status: 'sent',
      taskState: 'running',
      hasImageAttachment: hasImageAttachments,
      attachments: messageAttachments,
    });

    setMessages(prev => [...prev, userMessage]);

    // 创建 AI 消息占位
    const aiMessage = messageManager.addMessage({
      role: 'assistant',
      displayType: 'assistant',
      content: '',
      status: 'sending',
      agentName: defaultAgentConfig.name,
      toolCalls: [],
    });

    activeAssistantMessageIdRef.current = aiMessage.id;
    activeReasoningMessageIdRef.current = null;
    const runId = activeRunIdRef.current + 1;
    activeRunIdRef.current = runId;
    setMessages(prev => [...prev, aiMessage]);
    setIsLoading(true);
    setIsStopping(false);

    try {
      // 构建上下文
      const contexts: MessageContext[] = [];
      if (attachedTabs && attachedTabs.length > 0) {
        contexts.push({
          type: 'tab',
          title: attachedTabs.length > 1 ? '当前附加标签页信息' : '当前标签页信息',
          content: attachedTabs.map((t) => `标题: ${t.title}\nURL: ${t.url}`).join('\n\n'),
          priority: 70,
          ephemeral: true,
        });
      }

      await agentService.sendMessage(content, {
        onRunStart: (startedRunId: string) => {
          messageManager.updateMessage(userMessage.id, { runId: startedRunId, taskState: 'running' });
          setMessages(messageManager.getMessages());
        },
        onChunk: (chunk: string) => {
          activeReasoningMessageIdRef.current = null;
          messageManager.appendToMessage(aiMessage.id, chunk);
          setMessages(messageManager.getMessages());
        },
        onReasoningChunk: (chunk: string) => {
          const reasoningMessageId = activeReasoningMessageIdRef.current;
          if (!reasoningMessageId) {
            const reasoningMessage = messageManager.addMessage({
              role: 'assistant',
              displayType: 'reasoning',
              content: chunk,
              status: 'streaming',
              agentName: defaultAgentConfig.name,
              toolCalls: [],
              parts: [],
            });
            activeReasoningMessageIdRef.current = reasoningMessage.id;
            setMessages(messageManager.getMessages());
            return;
          }

          messageManager.appendToMessage(reasoningMessageId, chunk);
          setMessages(messageManager.getMessages());
        },
        onToolCall: (toolCall: any) => {
          const normalizedToolCall: ToolCall = {
            id: toolCall.id,
            name: toolCall.name,
            args: toolCall.args || {},
            status: toolCall.status || 'executing',
            sequence: toolCall.sequence,
            result: toolCall.result,
          };
          upsertToolCall(aiMessage.id, normalizedToolCall);
        },
        onToolActivity: (activity) => {
          messageManager.addMessage({
            role: 'assistant',
            displayType: 'tool_call',
            content: activity.text,
            status: activity.status === 'completed' || activity.status === 'failed' ? 'sent' : 'streaming',
            agentName: defaultAgentConfig.name,
            toolCalls: [],
            parts: [],
          });
          setMessages(messageManager.getMessages());
        },
        onComplete: () => {
          messageManager.updateMessage(userMessage.id, { taskState: 'done' });
          const currentAssistantMessage = messageManager.getMessage(aiMessage.id);
          if (currentAssistantMessage?.content.trim()) {
            messageManager.updateMessage(aiMessage.id, { status: 'sent' });
          } else {
            messageManager.removeMessage(aiMessage.id);
          }
          const reasoningMessageId = activeReasoningMessageIdRef.current;
          if (reasoningMessageId) {
            messageManager.updateMessage(reasoningMessageId, { status: 'sent' });
          }
          setMessages(messageManager.getMessages());
          if (runId !== activeRunIdRef.current) return;
          setIsLoading(false); // 在流式响应完成后才关闭 loading
          setIsStopping(false);
          activeAssistantMessageIdRef.current = null;
          activeReasoningMessageIdRef.current = null;
        },
        onError: (error: Error) => {
          if (error instanceof AgentRunAbortedError) {
            return;
          }
          messageManager.updateMessage(userMessage.id, { taskState: 'error' });
          console.error('消息发送失败:', error);
          const errorMessage = getErrorMessage(error);
          const reasoningMessageId = activeReasoningMessageIdRef.current;
          if (reasoningMessageId) {
            messageManager.updateMessage(reasoningMessageId, { status: 'sent' });
          }
          messageManager.updateMessage(aiMessage.id, {
            status: 'error',
            content: errorMessage,
          });
          setMessages(messageManager.getMessages());
          if (runId !== activeRunIdRef.current) return;
          setIsLoading(false); // 在错误回调中关闭 loading
          setIsStopping(false);
          activeAssistantMessageIdRef.current = null;
          activeReasoningMessageIdRef.current = null;
        },
      }, { contexts, attachments });
    } catch (error) {
      if (AgentService.isRunAbortedError(error)) {
        return;
      }
      messageManager.updateMessage(userMessage.id, { taskState: 'error' });
      console.error('发送消息失败:', error);
      const errorMessage = getErrorMessage(error as Error);
      const reasoningMessageId = activeReasoningMessageIdRef.current;
      if (reasoningMessageId) {
        messageManager.updateMessage(reasoningMessageId, { status: 'sent' });
      }
      messageManager.updateMessage(aiMessage.id, {
        status: 'error',
        content: errorMessage,
      });
      setMessages(messageManager.getMessages());
      if (runId !== activeRunIdRef.current) return;
      setIsLoading(false); // 在 catch 中处理同步错误
      setIsStopping(false);
      activeAssistantMessageIdRef.current = null;
      activeReasoningMessageIdRef.current = null;
    }
  }, [messageManager, agentService, upsertToolCall, activateSession, createAndActivateSession, activeSessionId]);

  // 监听消息发送事件
  useEffect(() => {
    eventBus.on(EventType.MESSAGE_SEND, handleUserMessage);
    return () => eventBus.off(EventType.MESSAGE_SEND, handleUserMessage);
  }, [eventBus, handleUserMessage]);

  useEffect(() => {
    const handleStopRequest = (payload?: unknown) => {
      const runId = typeof payload === 'string'
        ? payload
        : typeof (payload as { runId?: unknown } | undefined)?.runId === 'string'
          ? String((payload as { runId?: string }).runId)
          : undefined;
      if (!runId) return;
      handleStopAgentRun(runId);
      const runningUserMessage = messageManager.getMessages().find((message) => message.role === 'user' && message.runId === runId);
      if (runningUserMessage) {
        messageManager.updateMessage(runningUserMessage.id, { taskState: 'stopped' });
        setMessages(messageManager.getMessages());
      }
    };

    eventBus.on(EventType.MESSAGE_STOP_REQUEST, handleStopRequest);
    return () => eventBus.off(EventType.MESSAGE_STOP_REQUEST, handleStopRequest);
  }, [eventBus, handleStopAgentRun, messageManager]);

  // 计算正在执行的工具数量
  useEffect(() => {
    let count = 0;
    for (const msg of messages) {
      if (msg.toolCalls) {
        for (const tool of msg.toolCalls) {
          if (tool.status === 'executing') {
            count++;
          }
        }
      }
    }
    setExecutingToolsCount(count);
  }, [messages]);

  return (
    <div className="lk-chatkit-root">
      <div className="lk-header">
        <div className="lk-header-left">
          <div>
            <span className="lk-header-title">浏览器助手</span>
            <div className="lk-header-subtitle">读取页面、执行动作、管理脚本</div>
          </div>
        </div>
        <div className="lk-header-right">
          <button
            ref={toolTestBtnRef}
            className={`lk-header-btn lk-header-icon-btn ${toolTestOpen ? 'is-active' : ''}`}
            onClick={() => {
              setToolTestOpen((prev) => {
                const next = !prev;
                if (next) {
                  setSessionPanelOpen(false);
                }
                return next;
              });
            }}
            title="工具测试"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.77 3.77z" />
            </svg>
          </button>
          <button
            className="lk-header-btn lk-header-icon-btn"
            onClick={handleNewChat}
            title="新建聊天"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19"></line>
              <line x1="5" y1="12" x2="19" y2="12"></line>
            </svg>
          </button>
          <button
            ref={sessionBtnRef}
            className={`lk-header-btn lk-header-icon-btn ${sessionPanelOpen ? 'is-active' : ''}`}
            onClick={() => {
              setSessionPanelOpen((prev) => {
                const next = !prev;
                if (next) {
                  setToolTestOpen(false);
                }
                return next;
              });
            }}
            title="历史记录"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <polyline points="3 4 3 8 7 8" />
              <line x1="12" y1="7" x2="12" y2="12" />
              <line x1="12" y1="12" x2="16" y2="14" />
            </svg>
          </button>
        </div>
      </div>

      <div className="lk-body">
        <div className="lk-chat-pane">
          {sessionPanelOpen && (
            <div ref={sessionPanelRef}>
              <HistoryPanel 
                sessions={chatSessions}
                activeSessionId={activeSessionId}
                onSwitchSession={handleSwitchSession}
                onDeleteSession={handleDeleteSession}
                onNewChat={handleNewChat}
                deletingSessionId={deletingSessionId}
              />
            </div>
          )}
          {/* Chat Area */}
          <ChatArea 
            eventBus={eventBus} 
            messages={messages} 
          />

          {/* Agent 执行状态指示器 */}
          {(isLoading || executingToolsCount > 0) && (
            <div className="lk-run-status">
              <svg className="lk-spinner" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10" strokeOpacity="0.25"/>
                <path d="M12 2 A10 10 0 0 1 22 12" strokeLinecap="round"/>
              </svg>
              <span>
                {executingToolsCount > 0 
                  ? `正在执行 ${executingToolsCount} 个工具...` 
                  : 'Agent 正在运行...'}
              </span>
            </div>
          )}

          {/* Input Area */}
          <InputArea 
            eventBus={eventBus} 
            disabled={false}
            isRunning={isLoading}
            stopping={isStopping}
            onStop={handleStopAgentRun}
            currentTab={currentTab}
            sessionId={activeSessionId}
          />
        </div>

        {toolTestOpen && (
          <div ref={toolTestPanelRef}>
            <ToolTestPanel />
          </div>
        )}
      </div>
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
