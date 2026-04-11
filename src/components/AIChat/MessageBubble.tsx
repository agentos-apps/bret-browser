/**
 * MessageBubble 组件 - 消息气泡
 */

import React, { useEffect, useRef, useState } from 'react';
import { EventType, type Message } from '@/type/ai-chat';
import type { EventBus } from '@/utils/EventBus';
import { renderMarkdown } from '@/utils/markdown';
import { copyToClipboard } from '@/utils/clipboard';

interface MessageBubbleProps {
  message: Message;
  eventBus: EventBus;
}

const getNormalizedContent = (content: string, displayType: Message['displayType']): string => {
  if (displayType === 'reasoning' || displayType === 'tool_call') {
    return content.replace(/\s+/g, ' ').trim();
  }
  return content.trim();
};

const CopyIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M17.5109 16.0054H15.9995C15.6421 16.0054 15.3525 15.7159 15.3525 15.3584C15.3525 15.0008 15.6423 14.7113 15.9995 14.7113H17.5109C17.656 14.7113 17.7738 14.5933 17.7738 14.4485V6.56237C17.7738 6.41764 17.6558 6.29956 17.5109 6.29956H9.62495C9.47989 6.29956 9.36214 6.41764 9.36214 6.56237V8.05671C9.36214 8.41443 9.07235 8.70372 8.71513 8.70372C8.3579 8.70372 8.06812 8.41426 8.06812 8.05671V6.56237C8.06812 5.7037 8.7666 5.00537 9.62512 5.00537H17.5111C18.3695 5.70353 19.0681 5.70353 19.0681 6.56237V14.4484C19.068 15.307 18.3693 16.0054 17.5109 16.0054Z" fill="currentColor"/>
    <path d="M14.5111 19.0054H6.62512C5.76677 19.0054 5.06812 18.3072 5.06812 17.4484V9.56237C5.06812 8.7037 5.7666 8.00537 6.62512 8.00537H14.5111C15.3695 8.00537 16.0681 8.70353 16.0681 9.56237V17.4484C16.068 18.3072 15.3695 19.0054 14.5111 19.0054ZM6.62512 9.29956C6.48006 9.29956 6.3623 9.41764 6.3623 9.56237V17.4484C6.3623 17.5931 6.48022 17.7112 6.62512 17.7112H14.5111C14.6562 17.7112 14.7739 17.5931 14.7739 17.4484V9.56237C14.7739 9.41764 14.656 9.29956 14.5111 9.29956H6.62512Z" fill="currentColor"/>
  </svg>
);

const CheckIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" fill="currentColor"/>
  </svg>
);

const EditIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M4 20H8L18.5 9.5C19.3 8.7 19.3 7.3 18.5 6.5L17.5 5.5C16.7 4.7 15.3 4.7 14.5 5.5L4 16V20Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/>
    <path d="M13.5 6.5L17.5 10.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/>
  </svg>
);

const ActivityLine: React.FC<{ content: string; displayType: Message['displayType'] }> = ({ content, displayType }) => {
  const [showTooltip, setShowTooltip] = useState(false);
  const timerRef = useRef<number | null>(null);

  const handleMouseEnter = () => {
    timerRef.current = window.setTimeout(() => {
      setShowTooltip(true);
    }, 2000);
  };

  const handleMouseLeave = () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setShowTooltip(false);
  };

  useEffect(() => () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
    }
  }, []);

  return (
    <div
      className={`lk-activity-line lk-activity-line-${displayType}`}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <div className="lk-activity-line-text">{content}</div>
      {showTooltip && (
        <div className="lk-activity-tooltip">
          {content}
        </div>
      )}
    </div>
  );
};

export const MessageBubble: React.FC<MessageBubbleProps> = ({ message, eventBus }) => {
  const [copiedStates, setCopiedStates] = useState<Record<string, boolean>>({});
  const [messageCopied, setMessageCopied] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [previewImage, setPreviewImage] = useState<{ url: string; alt: string } | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const displayType = message.displayType || (message.role === 'assistant' ? 'assistant' : message.role === 'system' ? 'system_hidden' : 'user');
  const normalizedContent = getNormalizedContent(message.content, displayType);
  const isUser = displayType === 'user';
  const isActivity = displayType === 'reasoning' || displayType === 'tool_call';
  const isAssistantText = displayType === 'assistant';
  const isSending = message.status === 'sending' && !normalizedContent && displayType === 'assistant';
  const canStopTask = isUser && message.taskState === 'running' && typeof message.runId === 'string' && Boolean(message.runId);
  const imageAttachments = (() => {
    const items: NonNullable<Message['attachments']> = [];
    const seen = new Set<string>();

    const pushImage = (image: NonNullable<Message['attachments']>[number]) => {
      if (image.kind !== 'image' || !image.url) return;
      const key = image.id || image.url;
      if (seen.has(key)) return;
      seen.add(key);
      items.push(image);
    };

    (message.attachments || []).forEach(pushImage);
    (message.parts || []).forEach((part, index) => {
      if (part.type !== 'image' || !part.url) return;
      pushImage({
        id: part.attachmentId || `${message.id}_image_part_${index + 1}`,
        kind: 'image',
        url: part.url,
        mimeType: part.mimeType,
        name: part.name,
        width: part.width,
        height: part.height,
      });
    });

    return items;
  })();
  const stopTaskLabel = typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('zh')
    ? '停止任务'
    : 'Stop Task';

  useEffect(() => {
    if (isActivity) return undefined;
    const container = contentRef.current;
    if (!container) return undefined;

    const handleClick = async (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      const copyBtn = target.closest('.lk-code-copy-btn') as HTMLButtonElement | null;
      if (!copyBtn) return;

      const codeId = copyBtn.getAttribute('data-code-id');
      if (!codeId) return;

      const codeElement = container.querySelector(`code[data-code-id="${codeId}"]`);
      if (!codeElement) return;

      const codeText = codeElement.textContent || '';
      const success = await copyToClipboard(codeText);
      if (!success) return;

      setCopiedStates((prev) => ({ ...prev, [codeId]: true }));
      setTimeout(() => {
        setCopiedStates((prev) => ({ ...prev, [codeId]: false }));
      }, 2000);
    };

    container.addEventListener('click', handleClick);
    return () => container.removeEventListener('click', handleClick);
  }, [isActivity]);

  useEffect(() => {
    if (isActivity) return;
    const container = contentRef.current;
    if (!container) return;

    Object.entries(copiedStates).forEach(([codeId, copied]) => {
      const btn = container.querySelector(`button[data-code-id="${codeId}"]`);
      const textSpan = btn?.querySelector('.lk-code-copy-text');
      if (!btn || !textSpan) return;

      if (copied) {
        btn.classList.add('lk-copied');
        textSpan.textContent = '已复制';
      } else {
        btn.classList.remove('lk-copied');
        textSpan.textContent = '复制';
      }
    });
  }, [copiedStates, isActivity]);

  useEffect(() => {
    if (!contextMenu) return undefined;

    const handleClose = () => setContextMenu(null);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setContextMenu(null);
      }
    };

    window.addEventListener('mousedown', handleClose);
    window.addEventListener('scroll', handleClose, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleClose);
      window.removeEventListener('scroll', handleClose, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [contextMenu]);

  useEffect(() => {
    if (!previewImage) return undefined;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPreviewImage(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [previewImage]);

  const handleCopyMessage = async () => {
    const success = await copyToClipboard(normalizedContent || message.content);
    if (!success) return;

    setMessageCopied(true);
    setTimeout(() => {
      setMessageCopied(false);
    }, 2000);
  };

  const handleEditMessage = () => {
    eventBus.emit(EventType.MESSAGE_EDIT_REQUEST, { content: normalizedContent });
  };

  const handleContextMenu = (event: React.MouseEvent) => {
    if (!canStopTask) return;
    event.preventDefault();
    setContextMenu({ x: event.clientX, y: event.clientY });
  };

  const handleStopTask = () => {
    if (!message.runId) return;
    eventBus.emit(EventType.MESSAGE_STOP_REQUEST, { runId: message.runId });
    setContextMenu(null);
  };

  const handlePreviewOpen = (url: string, alt: string) => {
    setPreviewImage({ url, alt });
  };

  const handlePreviewClose = () => {
    setPreviewImage(null);
  };

  if (displayType === 'system_hidden') {
    return null;
  }

  if (isSending) {
    return (
      <div className="lk-message lk-message-assistant" data-message-id={message.id}>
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

  if (isActivity) {
    return (
      <div className={`lk-message lk-message-assistant lk-message-${displayType}`} data-message-id={message.id}>
        <div className="lk-message-content lk-message-content-activity">
          <ActivityLine content={normalizedContent} displayType={displayType} />
        </div>
      </div>
    );
  }

  return (
    <div className={`lk-message lk-message-${message.role}`} data-message-id={message.id} onContextMenu={handleContextMenu}>
      <div className="lk-message-content" ref={contentRef}>
        <div className={`lk-message-shell lk-message-shell-${message.role}`}>
          <div className={`lk-message-bubble lk-message-bubble-${message.role}`}>
            {normalizedContent && (
              <div
                className="lk-message-text"
                dangerouslySetInnerHTML={{ __html: renderMarkdown(normalizedContent, isAssistantText ? 'assistant' : 'user') }}
              />
            )}

            {imageAttachments.length > 0 && (
              <div className="lk-message-images">
                {imageAttachments.map((attachment, index) => (
                  <div key={attachment.id || `${message.id}_image_${index}`} className="lk-message-image-wrap">
                    <button
                      type="button"
                      className="lk-message-image-button"
                      onClick={() => handlePreviewOpen(attachment.url, attachment.name || 'attachment')}
                      aria-label="预览图片"
                    >
                      <img
                        src={attachment.url}
                        alt={attachment.name || 'attachment'}
                        className="lk-message-image"
                        loading="lazy"
                      />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {message.status === 'streaming' && isAssistantText && (
              <span className="lk-typing-indicator">
                <span className="lk-typing-dot"></span>
                <span className="lk-typing-dot"></span>
                <span className="lk-typing-dot"></span>
              </span>
            )}
          </div>

          {normalizedContent && (
            <div className={`lk-message-actions lk-message-actions-${message.role}`}>
              <button
                className={`lk-message-action-btn ${messageCopied ? 'lk-copied' : ''}`}
                onClick={handleCopyMessage}
                title={messageCopied ? '已复制' : '复制'}
                aria-label={messageCopied ? '已复制' : '复制'}
              >
                {messageCopied ? <CheckIcon /> : <CopyIcon />}
                <span className="lk-message-action-label">{messageCopied ? '已复制' : 'Copy'}</span>
              </button>

              {isUser && (
                <button
                  className="lk-message-action-btn"
                  onClick={handleEditMessage}
                  title="编辑"
                  aria-label="编辑"
                >
                  <EditIcon />
                  <span className="lk-message-action-label">Edit</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      {contextMenu && (
        <div
          className="lk-message-context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
        >
          <button className="lk-message-context-menu-item" onClick={handleStopTask}>
            {stopTaskLabel}
          </button>
        </div>
      )}
      {previewImage && (
        <div
          className="lk-image-preview-backdrop"
          onClick={handlePreviewClose}
          role="presentation"
        >
          <div
            className="lk-image-preview-dialog"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="图片预览"
          >
            <button
              type="button"
              className="lk-image-preview-close"
              onClick={handlePreviewClose}
              aria-label="关闭预览"
            >
              ×
            </button>
            <img
              src={previewImage.url}
              alt={previewImage.alt}
              className="lk-image-preview-content"
            />
          </div>
        </div>
      )}
    </div>
  );
};
