/**
 * InputArea 组件 - 输入区域
 */

import React, { useState, useRef, useEffect, useCallback } from 'react';
import type { EventBus } from '../../utils/EventBus';
import { EventType, type AttachedTab, type MessageSendPayload } from '../../type/ai-chat';
import { TabChip } from './TabChip';
import { AttachMenu } from './AttachMenu';

interface InputAreaProps {
  eventBus: EventBus;
  disabled?: boolean;
  currentTab?: AttachedTab;
  sessionId?: string | null;
}

export const InputArea: React.FC<InputAreaProps> = ({ eventBus, disabled = false, currentTab, sessionId }) => {
  const [value, setValue] = useState('');
  const [attachedTabs, setAttachedTabs] = useState<AttachedTab[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const prevCurrentTabIdRef = useRef<number | undefined>(currentTab?.id);
  const prevSessionIdRef = useRef<string | null | undefined>(sessionId);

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

  // 添加标签页
  const addTab = useCallback((tab: AttachedTab) => {
    // 检查是否已存在
    setAttachedTabs((prev) => {
      const exists = prev.some((t) => t.id === tab.id);
      if (exists) return prev;
      return [...prev, tab];
    });
  }, []);

  // 移除标签页
  const removeTab = useCallback((tabId: number) => {
    setAttachedTabs((prev) => prev.filter((t) => t.id !== tabId));
  }, []);

  // 监听会话变化：新建或切换会话时，清空列表
  useEffect(() => {
    const prevSession = prevSessionIdRef.current;
    const sessionChanged = prevSession !== sessionId;
    
    prevSessionIdRef.current = sessionId;
    
    if (sessionChanged && prevSession !== undefined) {
      // 会话变化时，清空列表（下一个 useEffect 会自动添加 currentTab）
      setAttachedTabs([]);
    }
  }, [sessionId]);

  // 自动管理附加的标签页：在标签页切换或列表为空时更新
  useEffect(() => {
    const prevTabId = prevCurrentTabIdRef.current;
    const currentTabId = currentTab?.id;
    
    // 检查标签页是否真的切换了
    const tabChanged = prevTabId !== currentTabId;
    
    // 更新 ref
    prevCurrentTabIdRef.current = currentTabId;

    if (!currentTab) {
      // 如果当前没有有效标签页，清空列表
      if (attachedTabs.length > 0) {
        setAttachedTabs([]);
      }
      return;
    }

    // 只有在标签页真正切换时，或列表为空时，才自动添加/更新
    if (!tabChanged && attachedTabs.length > 0) {
      return;
    }

    // 检查当前标签页是否已在列表中
    const exists = attachedTabs.some((t) => t.id === currentTab.id);
    
    if (attachedTabs.length === 0) {
      // 列表为空时，自动添加当前标签页
      setAttachedTabs([currentTab]);
    } else if (attachedTabs.length === 1 && !exists) {
      // 如果列表只有一个标签页，且不是当前标签页，则替换为当前标签页
      setAttachedTabs([currentTab]);
    }
    // 如果列表有多个标签页，不自动修改，让用户手动管理
  }, [currentTab, attachedTabs]);

  // 发送消息
  const sendMessage = useCallback(() => {
    const content = value.trim();
    if (!content || disabled) return;

    // 过滤新标签页
    const validTabs = attachedTabs.filter((tab) => !tab.url.includes('new-tab.html'));

    const payload: MessageSendPayload = {
      content,
      attachedTabs: validTabs.length > 0 ? validTabs : undefined,
    };

    eventBus.emit(EventType.MESSAGE_SEND, payload);
    setValue('');
    setAttachedTabs([]); // 清空附加的标签页

    // 重置高度
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  }, [value, disabled, eventBus, attachedTabs]);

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
      {/* 附加的标签页列表 */}
      {attachedTabs.length > 0 && (
        <div className="lk-attached-tabs">
          {attachedTabs.map((tab) => (
            <TabChip 
              key={tab.id}
              tab={tab}
              onRemove={() => removeTab(tab.id)}
            />
          ))}
        </div>
      )}

      <div className="lk-input-wrapper">
        <div className="lk-input-row">
          {/* 附件菜单 */}
          <AttachMenu
            currentTab={currentTab}
            onAttachTab={addTab}
            disabled={disabled}
          />
          
          {/* 输入框 */}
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
        </div>
        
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
