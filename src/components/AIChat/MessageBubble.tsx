/**
 * MessageBubble 组件 - 消息气泡
 */

import React, { useEffect, useRef, useState } from 'react';
import type { Message } from '@/type/ai-chat';
import type { EventBus } from '@/utils/EventBus';
import logoImg from '@/assets/images/logo.png';
import { renderMarkdown } from '@/utils/markdown';
import { copyToClipboard } from '@/utils/clipboard';
import { ToolCallItem } from './ToolCallItem';

interface MessageBubbleProps {
  message: Message;
  eventBus: EventBus;
}

export const MessageBubble: React.FC<MessageBubbleProps> = ({ message, eventBus }) => {
  const [copiedStates, setCopiedStates] = useState<Record<string, boolean>>({});
  const [messageCopied, setMessageCopied] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  const trimmedContent = message.content.replace(/^[\n\r\s]+/, '');
  const isUser = message.role === 'user';
  
  // 仅当状态为 sending 且没有内容且没有工具调用时显示 loading
  const hasToolCalls = message.toolCalls && message.toolCalls.length > 0;
  const isSending = message.status === 'sending' && !trimmedContent && !hasToolCalls && message.role === 'assistant';

  // 处理代码块复制
  useEffect(() => {
    const container = contentRef.current;
    if (!container) return;

    const handleClick = async (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      const copyBtn = target.closest('.lk-code-copy-btn') as HTMLButtonElement;
      
      if (copyBtn) {
        const codeId = copyBtn.getAttribute('data-code-id');
        if (!codeId) return;
        
        const codeElement = container.querySelector(`code[data-code-id="${codeId}"]`);
        if (!codeElement) return;
        
        const codeText = codeElement.textContent || '';
        const success = await copyToClipboard(codeText);
        
        if (success) {
          setCopiedStates(prev => ({ ...prev, [codeId]: true }));
          setTimeout(() => {
            setCopiedStates(prev => ({ ...prev, [codeId]: false }));
          }, 2000);
        }
      }
    };

    container.addEventListener('click', handleClick);
    return () => container.removeEventListener('click', handleClick);
  }, []);

  // 更新复制按钮状态
  useEffect(() => {
    const container = contentRef.current;
    if (!container) return;

    Object.entries(copiedStates).forEach(([codeId, copied]) => {
      const btn = container.querySelector(`button[data-code-id="${codeId}"]`);
      const textSpan = btn?.querySelector('.lk-code-copy-text');
      if (btn && textSpan) {
        if (copied) {
          btn.classList.add('lk-copied');
          textSpan.textContent = '已复制';
        } else {
          btn.classList.remove('lk-copied');
          textSpan.textContent = '复制';
        }
      }
    });
  }, [copiedStates]);

  const handleCopyMessage = async () => {
    const success = await copyToClipboard(message.content);
    if (success) {
      setMessageCopied(true);
      setTimeout(() => {
        setMessageCopied(false);
      }, 2000);
    }
  };

  if (isSending) {
    return (
      <div className={`lk-message lk-message-${message.role}`} data-message-id={message.id}>
        {/* AI 头像 */}
        <div className="lk-avatar lk-avatar-default lk-avatar-assistant">
          <img src={logoImg} alt="助手" className="lk-avatar-img" />
        </div>
        {/* Loading 指示器 */}
        <div className="lk-loading-indicator">
          <svg className="lk-spinner lk-loading-spinner" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="10" strokeOpacity="0.25"/>
            <path d="M12 2 A10 10 0 0 1 22 12" strokeLinecap="round"/>
          </svg>
          <span>正在思考...</span>
        </div>
      </div>
    );
  }

  return (
    <div className={`lk-message lk-message-${message.role}`} data-message-id={message.id}>
      {/* 头像 */}
      <div className={`lk-avatar lk-avatar-default lk-avatar-${message.role}`}>
        {isUser ? <span className="lk-avatar-label">U</span> : <img src={logoImg} alt="助手" className="lk-avatar-img" />}
      </div>

      {/* 消息内容 */}
      <div className="lk-message-content" ref={contentRef}>
        <div className={`lk-message-bubble lk-message-bubble-${message.role}`}>
          
          {/* Interleaved Rendering using parts */}
          {message.parts && message.parts.length > 0 ? (
            message.parts.map((part, idx) => {
              if (part.type === 'text') {
                if (!part.content) return null;
                return (
                  <div 
                    key={`text-${idx}`}
                    className="lk-message-text"
                    dangerouslySetInnerHTML={{ __html: renderMarkdown(part.content, message.role) }}
                  />
                );
              } else if (part.type === 'tool') {
                const toolCall = message.toolCalls?.find(t => t.id === part.toolCallId);
                if (!toolCall) return null;
                const toolIndex = message.toolCalls?.indexOf(toolCall) ?? 0;
                return (
                  <ToolCallItem 
                    key={toolCall.id}
                    toolCall={toolCall}
                    index={toolIndex}
                    messageId={message.id}
                    eventBus={eventBus}
                  />
                );
              }
              return null;
            })
          ) : (
            // Legacy Rendering
            <>
              {message.toolCalls && message.toolCalls.length > 0 && (
                <div className="lk-tool-call-list">
                  {message.toolCalls.map((toolCall, index) => (
                    <ToolCallItem 
                      key={toolCall.id}
                      toolCall={toolCall}
                      index={index}
                      messageId={message.id}
                      eventBus={eventBus}
                    />
                  ))}
                </div>
              )}
              {trimmedContent && (
                <div 
                  className="lk-message-text"
                  dangerouslySetInnerHTML={{ __html: renderMarkdown(trimmedContent, message.role) }}
                />
              )}
            </>
          )}

          {message.status === 'streaming' && (
            <span className="lk-typing-indicator">
              <span className="lk-typing-dot"></span>
              <span className="lk-typing-dot"></span>
              <span className="lk-typing-dot"></span>
            </span>
          )}
        </div>

        {/* 复制按钮 */}
        <div className="lk-message-actions">
          <button 
            className={`lk-message-action-btn ${messageCopied ? 'lk-copied' : ''}`} 
            onClick={handleCopyMessage} 
            title={messageCopied ? '已复制' : '复制'}
          >
            {messageCopied ? (
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" fill="#2e7d32"/>
              </svg>
            ) : (
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M17.5109 16.0054H15.9995C15.6421 16.0054 15.3525 15.7159 15.3525 15.3584C15.3525 15.0008 15.6423 14.7113 15.9995 14.7113H17.5109C17.656 14.7113 17.7738 14.5933 17.7738 14.4485V6.56237C17.7738 6.41764 17.6558 6.29956 17.5109 6.29956H9.62495C9.47989 6.29956 9.36214 6.41764 9.36214 6.56237V8.05671C9.36214 8.41443 9.07235 8.70372 8.71513 8.70372C8.3579 8.70372 8.06812 8.41426 8.06812 8.05671V6.56237C8.06812 5.7037 8.7666 5.00537 9.62512 5.00537H17.5111C18.3695 5.00537 19.0681 5.70353 19.0681 6.56237V14.4484C19.068 15.307 18.3693 16.0054 17.5109 16.0054Z" fill="#515151"/>
                <path d="M14.5111 19.0054H6.62512C5.76677 19.0054 5.06812 18.3072 5.06812 17.4484V9.56237C5.06812 8.7037 5.7666 8.00537 6.62512 8.00537H14.5111C15.3695 8.00537 16.0681 8.70353 16.0681 9.56237V17.4484C16.068 18.3072 15.3695 19.0054 14.5111 19.0054ZM6.62512 9.29956C6.48006 9.29956 6.3623 9.41764 6.3623 9.56237V17.4484C6.3623 17.5931 6.48022 17.7112 6.62512 17.7112H14.5111C14.6562 17.7112 14.7739 17.5931 14.7739 17.4484V9.56237C14.7739 9.41764 14.656 9.29956 14.5111 9.29956H6.62512Z" fill="#515151"/>
              </svg>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
