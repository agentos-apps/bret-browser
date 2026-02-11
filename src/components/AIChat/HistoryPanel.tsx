import React, { useMemo } from 'react';
import type { Message } from '@/type/ai-chat';

/**
 * 本地聊天会话类型
 */
export type LocalChatSession = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: Message[];
};

interface HistoryPanelProps {
  sessions: LocalChatSession[];
  activeSessionId: string | null;
  onSwitchSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => void;
  onNewChat: () => void;
  onRestartChat: () => void;
  deletingSessionId: string | null;
}

/**
 * 格式化会话时间
 */
const formatSessionTime = (timestamp: number): string => {
  const date = new Date(timestamp);
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  
  if (isToday) {
    return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  }
  
  return date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
};

/**
 * 会话分组
 */
const groupSessions = (sessions: LocalChatSession[]) => {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterday = today - 24 * 60 * 60 * 1000;

  return {
    today: sessions.filter(s => s.updatedAt >= today),
    yesterday: sessions.filter(s => s.updatedAt >= yesterday && s.updatedAt < today),
    earlier: sessions.filter(s => s.updatedAt < yesterday),
  };
};

/**
 * HistoryPanel 组件 - 聊天历史记录面板
 */
export const HistoryPanel: React.FC<HistoryPanelProps> = ({
  sessions,
  activeSessionId,
  onSwitchSession,
  onDeleteSession,
  onNewChat,
  onRestartChat,
  deletingSessionId,
}) => {
  const grouped = useMemo(() => groupSessions(sessions), [sessions]);

  const renderSessionItem = (session: LocalChatSession) => (
    <div
      key={session.id}
      className={`lk-session-item ${session.id === activeSessionId ? 'is-active' : ''}`}
    >
      <button
        type="button"
        className="lk-session-item-select"
        onClick={() => onSwitchSession(session.id)}
        disabled={deletingSessionId === session.id}
      >
        <div className="lk-session-item-main">
          <div className="lk-session-item-title">{session.title || '新聊天'}</div>
          <div className="lk-session-item-meta">{formatSessionTime(session.updatedAt)}</div>
        </div>
      </button>
      <div className="lk-session-item-actions">
        <button
          type="button"
          className="lk-session-item-delete-icon"
          onClick={(e) => {
            e.stopPropagation();
            onDeleteSession(session.id);
          }}
          disabled={Boolean(deletingSessionId)}
          title={deletingSessionId === session.id ? '删除中' : '删除会话'}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 6h18m-2 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
          </svg>
        </button>
      </div>
    </div>
  );

  return (
    <div className="lk-session-panel">
      <div className="lk-session-header">
        <span className="lk-session-title">历史记录</span>
        <div className="lk-session-actions">
          <button className="lk-session-btn" onClick={onNewChat} title="开启新对话">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19"></line>
              <line x1="5" y1="12" x2="19" y2="12"></line>
            </svg>
            <span>新对话</span>
          </button>
        </div>
      </div>
      
      <div className="lk-session-list">
        {sessions.length === 0 && (
          <div className="lk-session-empty">暂无聊天记录</div>
        )}
        
        {grouped.today.length > 0 && (
          <div className="lk-session-group">
            <div className="lk-session-group-label">今天</div>
            {grouped.today.map(renderSessionItem)}
          </div>
        )}

        {grouped.yesterday.length > 0 && (
          <div className="lk-session-group">
            <div className="lk-session-group-label">昨天</div>
            {grouped.yesterday.map(renderSessionItem)}
          </div>
        )}

        {grouped.earlier.length > 0 && (
          <div className="lk-session-group">
            <div className="lk-session-group-label">更早以前</div>
            {grouped.earlier.map(renderSessionItem)}
          </div>
        )}
      </div>
      
      <div className="lk-session-footer">
        <button className="lk-session-footer-btn" onClick={onRestartChat}>
          清除当前所有消息
        </button>
      </div>
    </div>
  );
};
