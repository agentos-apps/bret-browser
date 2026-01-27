/**
 * ChatArea 组件 - 消息列表区域
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { marked } from 'marked';
import type { Message, ToolCall } from '@/type/ai-chat';
import { EventType } from '@/type/ai-chat';
import type { EventBus } from '@/utils/EventBus';
import logoImg from '@/assets/images/logo.png';

interface ChatAreaProps {
  eventBus: EventBus;
  messages: Message[];
}

// 复制到剪贴板
async function copyToClipboard(text: string): Promise<boolean> {
  // 优先使用 Clipboard API
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 继续尝试回退方案
    }
  }
  
  // 回退方案：使用 execCommand
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.top = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const success = document.execCommand('copy');
    document.body.removeChild(textarea);
    return success;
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

const toolNameLabels: Record<string, string> = {
  clickElement: '点击元素',
  inputElement: '输入元素',
  elementAction: '元素操作',
  navigate: '导航',
  tabsManage: '标签页',
  keyboard: '键盘',
  pageAction: '页面操作',
  visualAction: '视觉操作',
  capturePage: '截取页面',
  readPage: '读取页面',
  pageInfo: '页面信息',
  evaluate: '脚本执行',
  browser_navigate: '脚本导航',
  browser_navigate_back: '脚本后退',
  browser_navigate_forward: '脚本前进',
  browser_scroll: '脚本滚动',
  browser_click: '脚本点击',
  browser_type: '脚本输入',
  browser_select: '脚本选择',
  browser_select_option: '脚本选择',
  browser_press_key: '脚本按键',
  browser_drag: '脚本拖拽',
  browser_file_upload: '脚本上传文件',
  browser_fill_form: '脚本填写表单',
  browser_extract: '脚本提取',
  browser_snapshot: '脚本快照',
  browser_get_page_info: '脚本页面信息',
  browser_wait_for: '脚本等待',
  browser_take_screenshot: '脚本截图',
  browser_evaluate: '脚本执行',
  browser_resize: '脚本调整窗口',
  browser_close: '脚本关闭页面',
  browser_tabs: '脚本标签页',
  browser_handle_dialog: '脚本对话框',
  browser_console_messages: '脚本控制台',
  browser_network_requests: '脚本网络请求',
  fileops: '文件操作',
  bark: 'Bark 推送',
  git: 'Git 执行',
  pyexec: 'Python 执行',
  webfetch: '网页抓取',
  scriptList: '脚本列表',
  scriptGet: '脚本详情',
  scriptUpsert: '脚本保存',
  scriptDelete: '脚本删除',
  scriptImport: '脚本导入',
};

const actionLabels: Record<string, string> = {
  click: '点击',
  input: '输入',
  select: '选择',
  focus: '聚焦',
  blur: '失焦',
  hover: '悬停',
  scrollIntoView: '滚动到可见',
  to: '前往',
  list: '列表',
  new: '新建',
  close: '关闭',
  switch: '切换',
  type: '输入',
  wait: '等待',
  scroll: '滚动',
  highlight: '高亮',
  back: '后退',
  forward: '前进',
  reload: '刷新',
  press: '按下',
  down: '按下',
  up: '抬起',
  shortcut: '快捷键',
};

const directionLabels: Record<string, string> = {
  up: '向上',
  down: '向下',
  left: '向左',
  right: '向右',
};

function getLanguageLabel(language: string): string {
  return languageMap[language.toLowerCase()] || language.toUpperCase();
}

function getToolLabel(name: string): string {
  return toolNameLabels[name] || name;
}

function getActionLabel(action?: string): string {
  if (!action) return '?';
  return actionLabels[action] || action;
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
  const name = toolCall.name || '工具';
  const nameLabel = getToolLabel(name);
  const args = toolCall.args || {};
  if (name === 'clickElement') {
    const id = args.id ?? '?';
    return `${nameLabel} id=${id}`;
  }
  if (name === 'inputElement') {
    const id = args.id ?? '?';
    const value = args.value;
    const length = value === undefined || value === null ? 0 : String(value).length;
    const valueInfo = length ? `，内容长度 ${length} 字符` : '';
    return `${nameLabel} id=${id}${valueInfo}`;
  }
  if (name === 'elementAction') {
    const action = args.action ?? '?';
    const actionLabel = getActionLabel(action);
    const id = args.id ?? '?';
    if (action === 'input') {
      const length = args.value === undefined || args.value === null ? 0 : String(args.value).length;
      const valueInfo = length ? `，内容长度 ${length} 字符` : '';
      return `${nameLabel} ${actionLabel} id=${id}${valueInfo}`;
    }
    if (action === 'select') {
      const label = args.label ? ` 文本=${args.label}` : '';
      const value = args.value ? ` 值=${args.value}` : '';
      return `${nameLabel} ${actionLabel} id=${id}${label || value ? `${label}${value}` : ''}`;
    }
    return `${nameLabel} ${actionLabel} id=${id}`;
  }
  if (name === 'navigate') {
    const action = args.action ?? 'to';
    const actionLabel = getActionLabel(action);
    if (action === 'to') {
      return `${nameLabel} ${actionLabel} ${args.url ?? '?'}`;
    }
    return `${nameLabel} ${actionLabel}`;
  }
  if (name === 'browser_navigate' || name === 'browser_navigate_back' || name === 'browser_navigate_forward') {
    if (name === 'browser_navigate') {
      return `${nameLabel} ${args.url ?? '?'}`;
    }
    return nameLabel;
  }
  if (name === 'browser_scroll') {
    const direction = args.direction ? ` ${directionLabels[args.direction] || args.direction}` : '';
    const amount = args.amount ? ` ${args.amount}` : '';
    return `${nameLabel}${direction}${amount}`.trim();
  }
  if (name === 'browser_click') {
    const id = args.id ?? args.identifier ?? '?';
    return `${nameLabel} id=${id}`;
  }
  if (name === 'browser_type') {
    const id = args.id ?? args.identifier ?? '?';
    const value = args.text ?? args.value;
    const length = value === undefined || value === null ? 0 : String(value).length;
    const valueInfo = length ? `，内容长度 ${length} 字符` : '';
    return `${nameLabel} id=${id}${valueInfo}`;
  }
  if (name === 'browser_select' || name === 'browser_select_option') {
    const id = args.id ?? args.identifier ?? '?';
    const label = args.label ? ` 文本=${args.label}` : '';
    const value = args.value ? ` 值=${args.value}` : '';
    return `${nameLabel} id=${id}${label || value ? `${label}${value}` : ''}`;
  }
  if (name === 'browser_press_key') {
    return `${nameLabel} 键=${args.key ?? '?'}`;
  }
  if (name === 'browser_drag') {
    const fromId = args.fromId ?? args.from_id ?? '?';
    const toId = args.toId ?? args.to_id ?? '?';
    return `${nameLabel} ${fromId}→${toId}`;
  }
  if (name === 'browser_file_upload') {
    const id = args.id ?? args.identifier ?? '?';
    const count = Array.isArray(args.file_paths) ? args.file_paths.length : 0;
    return `${nameLabel} id=${id}（${count} 个文件）`;
  }
  if (name === 'browser_fill_form') {
    const count = Array.isArray(args.fields) ? args.fields.length : 0;
    return `${nameLabel}（${count} 项）`;
  }
  if (name === 'browser_extract') {
    const id = args.id ?? args.identifier;
    return id ? `${nameLabel} id=${id}` : nameLabel;
  }
  if (name === 'browser_snapshot' || name === 'browser_get_page_info') {
    return nameLabel;
  }
  if (name === 'browser_wait_for') {
    const id = args.id ?? args.identifier;
    const text = args.text ? ` 文本=${args.text}` : '';
    const target = id ? `id=${id}` : text || '?';
    return `${nameLabel} ${target}`.trim();
  }
  if (name === 'browser_take_screenshot') {
    return nameLabel;
  }
  if (name === 'browser_evaluate') {
    return nameLabel;
  }
  if (name === 'browser_resize') {
    if (args.width && args.height) {
      return `${nameLabel} ${args.width}x${args.height}`;
    }
    return nameLabel;
  }
  if (name === 'browser_close') {
    return nameLabel;
  }
  if (name === 'browser_tabs') {
    const action = args.action ?? '?';
    const actionLabel = getActionLabel(action);
    if (action === 'list') return `${nameLabel} ${actionLabel}`;
    if (action === 'new') return `${nameLabel} ${actionLabel} ${args.url ?? ''}`.trim();
    if (action === 'close') return `${nameLabel} ${actionLabel} id=${args.id ?? '?'}`;
    if (action === 'switch') return `${nameLabel} ${actionLabel} id=${args.id ?? '?'}`;
    return `${nameLabel} ${actionLabel}`;
  }
  if (name === 'browser_handle_dialog') {
    return `${nameLabel} ${args.action ?? ''}`.trim();
  }
  if (name === 'browser_console_messages' || name === 'browser_network_requests') {
    const limit = args.limit ? ` ${args.limit}` : '';
    return `${nameLabel}${limit}`;
  }
  if (name === 'fileops') {
    return `${nameLabel} ${args.action ?? ''}`.trim();
  }
  if (name === 'git') {
    return `${nameLabel} ${args.command ?? ''}`.trim();
  }
  if (name === 'pyexec') {
    return nameLabel;
  }
  if (name === 'webfetch') {
    return `${nameLabel} ${args.url ?? ''}`.trim();
  }
  if (name === 'scriptList' || name === 'scriptImport') {
    return nameLabel;
  }
  if (name === 'scriptGet' || name === 'scriptDelete') {
    return `${nameLabel} ${args.id ?? ''}`.trim();
  }
  if (name === 'scriptUpsert') {
    return `${nameLabel} ${args.name ?? ''}`.trim();
  }
  if (name === 'tabsManage') {
    const action = args.action ?? '?';
    const actionLabel = getActionLabel(action);
    if (action === 'list') return `${nameLabel} ${actionLabel}`;
    if (action === 'new') return `${nameLabel} ${actionLabel} ${args.url ?? ''}`.trim();
    if (action === 'close') return `${nameLabel} ${actionLabel} id=${args.id ?? '?'}`;
    if (action === 'switch') return `${nameLabel} ${actionLabel} id=${args.id ?? '?'}`;
    return `${nameLabel} ${actionLabel}`;
  }
  if (name === 'keyboard') {
    const action = args.action ?? '?';
    const actionLabel = getActionLabel(action);
    if (action === 'type') {
      const length = args.text === undefined || args.text === null ? 0 : String(args.text).length;
      return `${nameLabel} ${actionLabel}（${length} 字符）`;
    }
    const key = args.key ?? '?';
    return `${nameLabel} ${actionLabel} 键=${key}`;
  }
  if (name === 'pageAction') {
    const action = args.action ?? '?';
    const actionLabel = getActionLabel(action);
    if (action === 'wait') return `${nameLabel} ${actionLabel} ${args.ms ?? '?'}ms`;
    if (action === 'scroll') {
      const direction = args.direction ? ` ${directionLabels[args.direction] || args.direction}` : '';
      const amount = args.amount ? ` ${args.amount}` : '';
      return `${nameLabel} ${actionLabel}${direction}${amount}`.trim();
    }
    return `${nameLabel} ${actionLabel}`;
  }
  if (name === 'visualAction') {
    const action = args.action ?? '?';
    const actionLabel = getActionLabel(action);
    if (action === 'highlight') {
      const count = Array.isArray(args.targets) ? args.targets.length : 0;
      return `${nameLabel} ${actionLabel}（${count}）`;
    }
    return `${nameLabel} ${actionLabel}`;
  }
  if (name === 'capturePage' || name === 'readPage') {
    return nameLabel;
  }
  return nameLabel;
}

function getStatusLabel(status: ToolCall['status']): string {
  if (status === 'executed') return '已完成';
  if (status === 'failed') return '失败';
  if (status === 'rejected') return '已拒绝';
  if (status === 'executing') return '执行中';
  if (status === 'approved') return '已批准';
  return '待确认';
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
                    允许
                  </button>
                  <button
                    onClick={handleReject}
                    style={{ border: '1px solid #d0d0d0', background: '#fff', borderRadius: '4px', padding: '2px 8px', cursor: 'pointer' }}
                  >
                    拒绝
                  </button>
                </div>
              )}
              {!isPending && (
                <span style={{ color: getStatusColor(toolCall.status), fontSize: '12px' }}>
                  {isExecuting ? '执行中' : getStatusLabel(toolCall.status)}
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
          <img src={logoImg} alt="助手" className="lk-avatar-img" />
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
        {isUser ? null : <img src={logoImg} alt="助手" className="lk-avatar-img" />}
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
