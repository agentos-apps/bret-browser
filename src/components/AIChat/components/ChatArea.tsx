/**
 * ChatArea 组件 - 消息列表区域
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { marked } from 'marked';
import type { Message, ToolCall } from '../types';
import { EventType } from '../types';
import type { EventBus } from '../utils/EventBus';
import logoImg from '../../../assets/images/logo.png';

interface ChatAreaProps {
  eventBus: EventBus;
  messages: Message[];
}

// 复制到剪贴板
async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// 语言标签映射
const languageMap: Record<string, string> = {
  'javascript': 'JavaScript',
  'js': 'JavaScript',
  'typescript': 'TypeScript',
  'ts': 'TypeScript',
  'python': 'Python',
  'py': 'Python',
  'java': 'Java',
  'cpp': 'C++',
  'c': 'C',
  'go': 'Go',
  'rust': 'Rust',
  'html': 'HTML',
  'css': 'CSS',
  'json': 'JSON',
  'bash': 'Bash',
  'shell': 'Shell',
  'sql': 'SQL',
};

function getLanguageLabel(language: string): string {
  return languageMap[language.toLowerCase()] || language.toUpperCase();
}

// 增强代码块
function enhanceCodeBlocks(html: string): string {
  return html.replace(
    /<pre><code(?:\s+class="language-(\w+)")?>([\s\S]*?)<\/code><\/pre>/g,
    (_match, language, code) => {
      const codeId = `code-${Math.random().toString(36).substr(2, 9)}`;
      const langLabel = language ? getLanguageLabel(language) : '';
      
      return `
        <div class="lk-code-block-wrapper">
          ${langLabel ? `<div class="lk-code-lang">${langLabel}</div>` : ''}
          <div class="lk-code-actions">
            <button class="lk-code-copy-btn" data-code-id="${codeId}" aria-label="复制代码" title="复制代码">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M17.5109 16.0054H15.9995C15.6421 16.0054 15.3525 15.7159 15.3525 15.3584C15.3525 15.0008 15.6423 14.7113 15.9995 14.7113H17.5109C17.656 14.7113 17.7738 14.5933 17.7738 14.4485V6.56237C17.7738 6.41764 17.6558 6.29956 17.5109 6.29956H9.62495C9.47989 6.29956 9.36214 6.41764 9.36214 6.56237V8.05671C9.36214 8.41443 9.07235 8.70372 8.71513 8.70372C8.3579 8.70372 8.06812 8.41426 8.06812 8.05671V6.56237C8.06812 5.7037 8.7666 5.00537 9.62512 5.00537H17.5111C18.3695 5.00537 19.0681 5.70353 19.0681 6.56237V14.4484C19.068 15.307 18.3693 16.0054 17.5109 16.0054Z" fill="currentColor"/>
                <path d="M14.5111 19.0054H6.62512C5.76677 19.0054 5.06812 18.3072 5.06812 17.4484V9.56237C5.06812 8.7037 5.7666 8.00537 6.62512 8.00537H14.5111C15.3695 8.00537 16.0681 8.70353 16.0681 9.56237V17.4484C16.068 18.3072 15.3695 19.0054 14.5111 19.0054ZM6.62512 9.29956C6.48006 9.29956 6.3623 9.41764 6.3623 9.56237V17.4484C6.3623 17.5931 6.48022 17.7112 6.62512 17.7112H14.5111C14.6562 17.7112 14.7739 17.5931 14.7739 17.4484V9.56237C14.7739 9.41764 14.656 9.29956 14.5111 9.29956H6.62512Z" fill="currentColor"/>
              </svg>
              <span class="lk-code-copy-text">复制</span>
            </button>
          </div>
          <pre><code class="${language ? `language-${language}` : ''}" data-code-id="${codeId}">${code}</code></pre>
        </div>
      `;
    }
  );
}

// 渲染 Markdown
function renderMarkdown(content: string, role: string): string {
  if (role === 'assistant') {
    try {
      const cleanedContent = content.replace(/\n{3,}/g, '\n\n');
      let html = marked.parse(cleanedContent, {
        breaks: true,
        gfm: true,
      }) as string;
      
      html = html.replace(/<a\s+href=/gi, '<a target="_blank" rel="noopener noreferrer" href=');
      html = enhanceCodeBlocks(html);
      
      return html
        .replace(/<p>\s*<\/p>/g, '')
        .replace(/<p><\/p>/g, '')
        .trim();
    } catch (error) {
      console.error('Markdown 渲染错误:', error);
      return content.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
  }
  return content.replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function formatToolCallLabel(toolCall: ToolCall): string {
  const name = toolCall.name || 'tool';
  const args = toolCall.args || {};
  if (name === 'clickElement') {
    const id = args.id ?? '?';
    return `${name} id=${id}`;
  }
  if (name === 'inputElement') {
    const id = args.id ?? '?';
    const value = args.value;
    const length = value === undefined || value === null ? 0 : String(value).length;
    const valueInfo = length ? ` value(${length} chars)` : '';
    return `${name} id=${id}${valueInfo}`;
  }
  if (name === 'elementAction') {
    const action = args.action ?? '?';
    const id = args.id ?? '?';
    if (action === 'input') {
      const length = args.value === undefined || args.value === null ? 0 : String(args.value).length;
      const valueInfo = length ? ` value(${length} chars)` : '';
      return `${name} ${action} id=${id}${valueInfo}`;
    }
    if (action === 'select') {
      const label = args.label ? ` label=${args.label}` : '';
      const value = args.value ? ` value=${args.value}` : '';
      return `${name} ${action} id=${id}${label || value ? `${label}${value}` : ''}`;
    }
    return `${name} ${action} id=${id}`;
  }
  if (name === 'navigate') {
    const action = args.action ?? 'to';
    if (action === 'to') {
      return `${name} to ${args.url ?? '?'}`;
    }
    return `${name} ${action}`;
  }
  if (name === 'tabsManage') {
    const action = args.action ?? '?';
    if (action === 'list') return `${name} list`;
    if (action === 'new') return `${name} new ${args.url ?? ''}`.trim();
    if (action === 'close') return `${name} close id=${args.id ?? '?'}`;
    if (action === 'switch') return `${name} switch id=${args.id ?? '?'}`;
    return `${name} ${action}`;
  }
  if (name === 'keyboard') {
    const action = args.action ?? '?';
    if (action === 'type') {
      const length = args.text === undefined || args.text === null ? 0 : String(args.text).length;
      return `${name} type (${length} chars)`;
    }
    const key = args.key ?? '?';
    return `${name} ${action} key=${key}`;
  }
  if (name === 'pageAction') {
    const action = args.action ?? '?';
    if (action === 'wait') return `${name} wait ${args.ms ?? '?'}ms`;
    if (action === 'scroll') {
      const direction = args.direction ? ` ${args.direction}` : '';
      const amount = args.amount ? ` ${args.amount}` : '';
      return `${name} scroll${direction}${amount}`.trim();
    }
    return `${name} ${action}`;
  }
  return name;
}

function getStatusLabel(status: ToolCall['status']): string {
  if (status === 'executed') return 'Done';
  if (status === 'failed') return 'Error';
  if (status === 'rejected') return 'Rejected';
  if (status === 'executing') return 'Running';
  if (status === 'approved') return 'Approved';
  return 'Pending';
}

function getStatusColor(status: ToolCall['status']): string {
  if (status === 'executed') return '#2e7d32';
  if (status === 'failed') return '#d32f2f';
  if (status === 'rejected') return '#6d4c41';
  if (status === 'executing') return '#666';
  return '#666';
}

// Tool Call List Component
const ToolCallList: React.FC<{ message: Message; eventBus: EventBus }> = ({ message, eventBus }) => {
  const toolCalls = message.toolCalls || [];
  if (!toolCalls.length) return null;

  return (
    <div className="lk-tool-call-list" style={{ marginTop: '8px', fontSize: '12px', color: '#333' }}>
      {toolCalls.map((toolCall, index) => {
        const isPending = toolCall.status === 'pending';
        const isExecuting = toolCall.status === 'executing';
        const labelIndex = toolCall.sequence ?? index + 1;

        const handleConfirm = () => {
          eventBus.emit(EventType.TOOL_CONFIRM, { messageId: message.id, toolCallIndex: index });
        };

        const handleReject = () => {
          eventBus.emit(EventType.TOOL_REJECT, { messageId: message.id, toolCallIndex: index });
        };

        return (
          <div key={`${toolCall.id || 'tool'}-${index}`} style={{ borderTop: index ? '1px solid #eee' : 'none', padding: '6px 0' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <span style={{ color: '#999', marginRight: '6px' }}>{labelIndex}.</span>
                <span>{formatToolCallLabel(toolCall)}</span>
              </div>
              {isPending && (
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    onClick={handleConfirm}
                    style={{ border: '1px solid #d0d0d0', background: '#fff', borderRadius: '4px', padding: '2px 8px', cursor: 'pointer' }}
                  >
                    Allow
                  </button>
                  <button
                    onClick={handleReject}
                    style={{ border: '1px solid #d0d0d0', background: '#fff', borderRadius: '4px', padding: '2px 8px', cursor: 'pointer' }}
                  >
                    Deny
                  </button>
                </div>
              )}
              {!isPending && (
                <span style={{ color: getStatusColor(toolCall.status), fontSize: '12px' }}>
                  {isExecuting ? 'Running' : getStatusLabel(toolCall.status)}
                </span>
              )}
            </div>
            {toolCall.result && !isPending && !isExecuting && (
              <div style={{ marginTop: '4px', color: '#666' }}>{toolCall.result}</div>
            )}
          </div>
        );
      })}
    </div>
  );
};

// 消息气泡组件
const MessageBubble: React.FC<{ message: Message; eventBus: EventBus }> = ({ message, eventBus }) => {
  const [copiedStates, setCopiedStates] = useState<Record<string, boolean>>({});
  const contentRef = useRef<HTMLDivElement>(null);

  const trimmedContent = message.content.replace(/^[\n\r\s]+/, '');
  const isUser = message.role === 'user';
  const isSending = message.status === 'sending' && !trimmedContent && message.role === 'assistant';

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
    await copyToClipboard(message.content);
  };

  if (isSending) {
    return (
      <div className={`lk-message lk-message-${message.role}`} data-message-id={message.id}>
        {/* AI 头像 */}
        <div className="lk-avatar lk-avatar-default lk-avatar-assistant">
          <img src={logoImg} alt="AI" className="lk-avatar-img" />
        </div>
        {/* Loading 指示器 */}
        <div className="lk-loading-indicator">
          <svg className="lk-spinner" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="10" strokeOpacity="0.25"/>
            <path d="M12 2 A10 10 0 0 1 22 12" strokeLinecap="round"/>
          </svg>
        </div>
      </div>
    );
  }

  return (
    <div className={`lk-message lk-message-${message.role}`} data-message-id={message.id}>
      {/* 头像 */}
      <div className={`lk-avatar lk-avatar-default lk-avatar-${message.role}`}>
        {isUser ? null : <img src={logoImg} alt="AI" className="lk-avatar-img" />}
      </div>

      {/* 消息内容 */}
      <div className="lk-message-content" ref={contentRef}>
        <div className={`lk-message-bubble lk-message-bubble-${message.role}`}>
          {message.toolCalls && message.toolCalls.length > 0 && (
            <ToolCallList message={message} eventBus={eventBus} />
          )}
          {trimmedContent && (
            <div 
              className="lk-message-text"
              dangerouslySetInnerHTML={{ __html: renderMarkdown(trimmedContent, message.role) }}
            />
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
          <button className="lk-message-action-btn" onClick={handleCopyMessage} title="复制">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M17.5109 16.0054H15.9995C15.6421 16.0054 15.3525 15.7159 15.3525 15.3584C15.3525 15.0008 15.6423 14.7113 15.9995 14.7113H17.5109C17.656 14.7113 17.7738 14.5933 17.7738 14.4485V6.56237C17.7738 6.41764 17.6558 6.29956 17.5109 6.29956H9.62495C9.47989 6.29956 9.36214 6.41764 9.36214 6.56237V8.05671C9.36214 8.41443 9.07235 8.70372 8.71513 8.70372C8.3579 8.70372 8.06812 8.41426 8.06812 8.05671V6.56237C8.06812 5.7037 8.7666 5.00537 9.62512 5.00537H17.5111C18.3695 5.00537 19.0681 5.70353 19.0681 6.56237V14.4484C19.068 15.307 18.3693 16.0054 17.5109 16.0054Z" fill="#515151"/>
              <path d="M14.5111 19.0054H6.62512C5.76677 19.0054 5.06812 18.3072 5.06812 17.4484V9.56237C5.06812 8.7037 5.7666 8.00537 6.62512 8.00537H14.5111C15.3695 8.00537 16.0681 8.70353 16.0681 9.56237V17.4484C16.068 18.3072 15.3695 19.0054 14.5111 19.0054ZM6.62512 9.29956C6.48006 9.29956 6.3623 9.41764 6.3623 9.56237V17.4484C6.3623 17.5931 6.48022 17.7112 6.62512 17.7112H14.5111C14.6562 17.7112 14.7739 17.5931 14.7739 17.4484V9.56237C14.7739 9.41764 14.656 9.29956 14.5111 9.29956H6.62512Z" fill="#515151"/>
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
};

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
