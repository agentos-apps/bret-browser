/**
 * InputArea 组件 - 输入区域
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import type { EventBus } from '../../utils/EventBus';
import { EventType } from '../../type/ai-chat';

interface InputAreaProps {
  eventBus: EventBus;
  disabled?: boolean;
}

export const InputArea: React.FC<InputAreaProps> = ({ eventBus, disabled = false }) => {
  const [value, setValue] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const hasContent = value.trim().length > 0;

  // 自动调整高度
  const adjustHeight = useCallback(() => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = 'auto';
      textarea.style.height = `${textarea.scrollHeight}px`;
    }
  }, []);

  useEffect(() => {
    adjustHeight();
  }, [value, adjustHeight]);

  // 发送消息
  const sendMessage = useCallback(() => {
    const content = value.trim();
    if (!content || disabled) return;

    eventBus.emit(EventType.MESSAGE_SEND, content);
    setValue('');
    
    // 重置高度
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  }, [value, disabled, eventBus]);

  // 处理键盘事件
  const handleKeyDown = (e: React.KeyboardEvent) => {
    // 如果正在使用输入法输入（composing 状态），不处理 Enter 键
    if (e.nativeEvent.isComposing) {
      return;
    }
    
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  return (
    <div className="lk-input-area">
      <div className="lk-input-wrapper">
        <textarea
          ref={textareaRef}
          className="lk-input"
          placeholder="输入问题或指令…"
          rows={2}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={disabled}
        />
        
        <div className="lk-input-button-group">
          {/* 发送按钮 */}
          <button 
            className={`lk-send-button ${hasContent ? 'lk-send-button-active' : ''}`}
            onClick={sendMessage}
            disabled={!hasContent || disabled}
            title="发送"
          >
            <svg width="14" height="16" viewBox="0 0 14 16" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M7 0L7 16M7 0L0 7M7 0L14 7" stroke="#F2F2F2" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
};
