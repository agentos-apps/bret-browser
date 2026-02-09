/**
 * ChatUI 主组件 - AI 聊天界面
 */

import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import { ChatArea } from './ChatArea';
import { InputArea } from './InputArea';
import { WorkspacePanel } from './WorkspacePanel';
import { ToolTestPanel } from './ToolTestPanel';
import { ScriptManagerPanel } from './ScriptManagerPanel';
import { EventBus } from '@/utils/EventBus';
import { MessageManager } from '@/services/MessageManager';
import { AgentService } from '@/services/AgentService';
import { WorkspaceManager } from '@/services/WorkspaceManager';
import { defaultAgentConfig } from '@/config';
import type { Message, ToolCall, WorkspaceItem, MessageSendPayload, AttachedTab } from '@/type/ai-chat';
import { EventType } from '@/type/ai-chat';
import { useTabs } from '@/hooks/useTabs';

type LocalChatSession = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: Message[];
  sessionId?: string | null;
};

const CHAT_SESSIONS_KEY = 'bret:ai-chat:sessions';
const CHAT_ACTIVE_KEY = 'bret:ai-chat:active';

const generateSessionId = (): string => `chat_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

const createSession = (): LocalChatSession => {
  const now = Date.now();
  return {
    id: generateSessionId(),
    title: '新聊天',
    createdAt: now,
    updatedAt: now,
    messages: [],
    sessionId: null,
  };
};

const sanitizeSession = (raw: any): LocalChatSession | null => {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.id !== 'string') return null;
  const now = Date.now();
  return {
    id: raw.id,
    title: typeof raw.title === 'string' ? raw.title : '新聊天',
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : now,
    messages: Array.isArray(raw.messages) ? raw.messages : [],
    sessionId: typeof raw.sessionId === 'string' ? raw.sessionId : null,
  };
};

const hasSessionContent = (session: LocalChatSession): boolean =>
  session.messages.some((message) => typeof message.content === 'string' && message.content.trim().length > 0);

const loadSessions = (): { sessions: LocalChatSession[]; activeId: string | null } => {
  if (typeof window === 'undefined') {
    return { sessions: [], activeId: null };
  }
  try {
    const raw = window.localStorage.getItem(CHAT_SESSIONS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    const sessions = Array.isArray(parsed)
      ? (parsed.map(sanitizeSession).filter(Boolean) as LocalChatSession[])
      : [];
    const filteredSessions = sessions.filter(hasSessionContent);
    const activeId = window.localStorage.getItem(CHAT_ACTIVE_KEY);
    const nextActiveId = activeId && filteredSessions.some((session) => session.id === activeId)
      ? activeId
      : null;
    return { sessions: filteredSessions, activeId: nextActiveId };
  } catch {
    return { sessions: [], activeId: null };
  }
};

const saveSessions = (sessions: LocalChatSession[], activeId: string | null): void => {
  if (typeof window === 'undefined') return;
  try {
    const filteredSessions = sessions.filter(hasSessionContent);
    window.localStorage.setItem(CHAT_SESSIONS_KEY, JSON.stringify(filteredSessions));
    const nextActiveId = activeId && filteredSessions.some((session) => session.id === activeId)
      ? activeId
      : null;
    if (nextActiveId) {
      window.localStorage.setItem(CHAT_ACTIVE_KEY, nextActiveId);
    } else {
      window.localStorage.removeItem(CHAT_ACTIVE_KEY);
    }
  } catch {
    // ignore storage failure
  }
};

const getMessageSignature = (messages: Message[]): string => {
  if (!messages.length) return 'empty';
  const last = messages[messages.length - 1];
  return `${messages.length}:${last.id}:${last.content.length}`;
};

const deriveSessionTitle = (currentTitle: string, messages: Message[]): string => {
  if (currentTitle !== '新聊天') return currentTitle;
  const firstUser = messages.find((message) => message.role === 'user');
  if (!firstUser?.content) return currentTitle;
  const trimmed = firstUser.content.replace(/\s+/g, ' ').trim();
  if (!trimmed) return currentTitle;
  return trimmed.length > 18 ? `${trimmed.slice(0, 18)}...` : trimmed;
};

const formatSessionTime = (timestamp: number): string => {
  try {
    return new Date(timestamp).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
};

export const ChatUI: React.FC = () => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [workspaceItems, setWorkspaceItems] = useState<WorkspaceItem[]>([]);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [toolTestOpen, setToolTestOpen] = useState(false);
  const [scriptPanelOpen, setScriptPanelOpen] = useState(false);
  const [chatSessions, setChatSessions] = useState<LocalChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [sessionPanelOpen, setSessionPanelOpen] = useState(false);
  const [sessionsLoaded, setSessionsLoaded] = useState(false);
  const [executingToolsCount, setExecutingToolsCount] = useState(0);
  const lastMessageSignatureRef = useRef<string>('empty');
  const sessionPanelRef = useRef<HTMLDivElement>(null);
  const sessionBtnRef = useRef<HTMLButtonElement>(null);
  const toolTestPanelRef = useRef<HTMLDivElement>(null);
  const toolTestBtnRef = useRef<HTMLButtonElement>(null);
  const scriptPanelRef = useRef<HTMLDivElement>(null);

  // 获取浏览器标签页信息
  const { tabs, activeTabId } = useTabs();

  // 计算当前活动标签页（排除新标签页）
  const currentTab = useMemo<AttachedTab | undefined>(() => {
    if (!activeTabId) return undefined;
    const tab = tabs.find((t) => t.id === activeTabId);
    if (!tab || tab.url.includes('new-tab.html')) return undefined;
    return {
      id: tab.id,
      title: tab.title,
      url: tab.url,
      favicon: tab.favicon,
    };
  }, [tabs, activeTabId]);
  const scriptPanelBtnRef = useRef<HTMLButtonElement>(null);
  
  // 使用 useState 保证在首次渲染时服务已就绪
  const [eventBus] = useState(() => new EventBus());
  const [messageManager] = useState(() => new MessageManager(eventBus));
  const [agentService] = useState(() => new AgentService(defaultAgentConfig));
  const [workspaceManager] = useState(() => new WorkspaceManager(eventBus));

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

      // Script Panel
      if (
        scriptPanelOpen &&
        scriptPanelRef.current &&
        !scriptPanelRef.current.contains(target) &&
        scriptPanelBtnRef.current &&
        !scriptPanelBtnRef.current.contains(target)
      ) {
        setScriptPanelOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [sessionPanelOpen, toolTestOpen, scriptPanelOpen]);

  const getActiveSession = useCallback((): LocalChatSession | null => {
    if (!activeSessionId) return null;
    return chatSessions.find((session) => session.id === activeSessionId) || null;
  }, [chatSessions, activeSessionId]);
  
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

  useEffect(() => {
    const { sessions, activeId } = loadSessions();
    let initialSessions = sessions;
    if (!initialSessions.length) {
      initialSessions = [createSession()];
    }
    const nextActiveId = activeId && initialSessions.some((session) => session.id === activeId)
      ? activeId
      : initialSessions[0].id;

    setChatSessions(initialSessions);
    setActiveSessionId(nextActiveId);
    const activeSession = initialSessions.find((session) => session.id === nextActiveId);
    const nextMessages = activeSession?.messages || [];
    messageManager.setMessages(nextMessages);
    setMessages(nextMessages);
    lastMessageSignatureRef.current = getMessageSignature(nextMessages);
    setSessionsLoaded(true);

    const initSession = async () => {
      if (activeSession?.sessionId) {
        agentService.restoreSession(activeSession.sessionId);
      } else {
        await agentService.clearSession();
      }
    };
    initSession();
  }, [agentService, messageManager]);

  useEffect(() => {
    if (!sessionsLoaded) return;
    saveSessions(chatSessions, activeSessionId);
  }, [chatSessions, activeSessionId, sessionsLoaded]);

  useEffect(() => {
    if (!sessionsLoaded || !activeSessionId) return;
    const signature = getMessageSignature(messages);
    if (signature === lastMessageSignatureRef.current) return;
    lastMessageSignatureRef.current = signature;
    setChatSessions((prev) => {
      const next = prev.map((session) => {
        if (session.id !== activeSessionId) return session;
        const nextTitle = deriveSessionTitle(session.title, messages);
        return {
          ...session,
          title: nextTitle,
          messages: [...messages],
          updatedAt: Date.now(),
        };
      });
      return next.sort((a, b) => b.updatedAt - a.updatedAt);
    });
  }, [messages, activeSessionId, sessionsLoaded]);

  const activateSession = useCallback(async (session: LocalChatSession) => {
    setActiveSessionId(session.id);
    messageManager.setMessages(session.messages || []);
    setMessages(session.messages || []);
    lastMessageSignatureRef.current = getMessageSignature(session.messages || []);
    setIsLoading(false);
    workspaceManager.clear();
    syncWorkspace();
    if (session.sessionId) {
      agentService.restoreSession(session.sessionId);
    } else {
      await agentService.clearSession();
    }
  }, [agentService, messageManager, workspaceManager, syncWorkspace]);

  const handleNewChat = useCallback(async () => {
    const newSession = createSession();
    setChatSessions((prev) => [newSession, ...prev]);
    await activateSession(newSession);
    setSessionPanelOpen(false);
  }, [activateSession]);

  const handleRestartChat = useCallback(async () => {
    const activeSession = getActiveSession();
    if (!activeSession) return;
    const now = Date.now();
    const nextSession: LocalChatSession = {
      ...activeSession,
      title: '新聊天',
      messages: [],
      updatedAt: now,
      sessionId: null,
    };
    setChatSessions((prev) => prev.map((session) => (session.id === activeSession.id ? nextSession : session)));
    await activateSession(nextSession);
  }, [activateSession, getActiveSession]);

  const handleSwitchSession = useCallback(async (sessionId: string) => {
    const target = chatSessions.find((session) => session.id === sessionId);
    if (!target || target.id === activeSessionId) return;
    await activateSession(target);
    setSessionPanelOpen(false);
  }, [chatSessions, activeSessionId, activateSession]);

  // 处理用户发送消息
  const handleUserMessage = useCallback(async (data: unknown) => {
    // 兼容旧格式（字符串）和新格式（对象）
    const payload = data as MessageSendPayload | string;
    
    const content = typeof payload === 'string' 
      ? payload 
      : payload.content;
    
    const attachedTabs = typeof payload === 'object' && payload.attachedTabs
      ? payload.attachedTabs
      : undefined;
    
    if (!content.trim()) return;

    let activeSession = getActiveSession();
    if (!activeSession) {
      const created = createSession();
      setChatSessions((prev) => [created, ...prev]);
      await activateSession(created);
      activeSession = created;
    }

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
      const session = activeSession || getActiveSession();
      if (session && !session.sessionId) {
        const sessionId = await agentService.startNewSession();
        if (sessionId) {
          setChatSessions((prev) => prev.map((item) => (
            item.id === session.id ? { ...item, sessionId } : item
          )));
        }
      }
      // 构建上下文
      let context: string | undefined;
      if (attachedTabs && attachedTabs.length > 0) {
        context = `当前浏览器标签页：\n${attachedTabs.map((t) => 
          `- [${t.title}](${t.url})`
        ).join('\n')}`;
      }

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
            status: toolCall.status || 'executing',
            sequence: toolCall.sequence,
            result: toolCall.result,
          };
          upsertToolCall(aiMessage.id, normalizedToolCall);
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
      }, { context });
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
  }, [messageManager, agentService, upsertToolCall, activateSession, getActiveSession]);

  // 监听消息发送事件
  useEffect(() => {
    eventBus.on(EventType.MESSAGE_SEND, handleUserMessage);
    return () => eventBus.off(EventType.MESSAGE_SEND, handleUserMessage);
  }, [eventBus, handleUserMessage]);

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
      {/* Header */}
      <div className="lk-header">
        <div className="lk-header-left">
          <span className="lk-header-title">浏览器助手</span>
        </div>
        <div className="lk-header-right">
          <button
            ref={toolTestBtnRef}
            className={`lk-header-btn lk-header-icon-btn ${toolTestOpen ? 'is-active' : ''}`}
            onClick={() => {
              setToolTestOpen((prev) => {
                const next = !prev;
                if (next) {
                  setScriptPanelOpen(false);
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
            ref={scriptPanelBtnRef}
            className={`lk-header-btn lk-header-icon-btn ${scriptPanelOpen ? 'is-active' : ''}`}
            onClick={() => {
              setScriptPanelOpen((prev) => {
                const next = !prev;
                if (next) {
                  setToolTestOpen(false);
                  setSessionPanelOpen(false);
                }
                return next;
              });
            }}
            title="脚本管理"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 4h16v16H4z" />
              <path d="M8 8h8" />
              <path d="M8 12h8" />
              <path d="M8 16h4" />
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
                  setScriptPanelOpen(false);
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
            <div className="lk-session-panel" ref={sessionPanelRef}>
              <div className="lk-session-header">
                <span className="lk-session-title">历史记录</span>
                <div className="lk-session-actions">
                  <button className="lk-session-btn" onClick={handleRestartChat}>
                    重置
                  </button>
                </div>
              </div>
              <div className="lk-session-list">
                {chatSessions.length === 0 && (
                  <div className="lk-session-empty">暂无聊天记录</div>
                )}
                {chatSessions.map((session) => (
                  <button
                    key={session.id}
                    className={`lk-session-item ${session.id === activeSessionId ? 'is-active' : ''}`}
                    onClick={() => handleSwitchSession(session.id)}
                  >
                    <div className="lk-session-item-main">
                      <div className="lk-session-item-title">{session.title || '新聊天'}</div>
                      <div className="lk-session-item-meta">{formatSessionTime(session.updatedAt)}</div>
                    </div>
                    {session.id === activeSessionId && (
                      <span className="lk-session-badge">当前</span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}
          {/* Chat Area */}
          <ChatArea 
            eventBus={eventBus} 
            messages={messages} 
          />

          {/* Agent 执行状态指示器 */}
          {(isLoading || executingToolsCount > 0) && (
            <div style={{
              padding: '8px 20px',
              background: '#f0f9ff',
              borderTop: '1px solid #bae6fd',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              fontSize: '12px',
              color: '#0369a1',
              fontWeight: 500
            }}>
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
            disabled={isLoading}
            currentTab={currentTab}
            sessionId={activeSessionId}
          />
        </div>

        {toolTestOpen && (
          <div ref={toolTestPanelRef}>
            <ToolTestPanel />
          </div>
        )}

        {scriptPanelOpen && (
          <div ref={scriptPanelRef}>
            <ScriptManagerPanel
              baseUrl={defaultAgentConfig.baseUrl}
              onClose={() => setScriptPanelOpen(false)}
            />
          </div>
        )}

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
