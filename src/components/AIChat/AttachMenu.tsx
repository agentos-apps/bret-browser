/**
 * AttachMenu 组件 - 附件菜单
 */

import React, { useState, useRef, useEffect } from 'react';
import type { AttachedTab } from '../../type/ai-chat';

interface AttachMenuProps {
  currentTab?: AttachedTab;
  onAttachTab: (tab: AttachedTab) => void;
  onAttachImages?: () => void;
  disabled?: boolean;
}

export const AttachMenu: React.FC<AttachMenuProps> = ({ 
  currentTab, 
  onAttachTab, 
  onAttachImages,
  disabled = false 
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // 点击外部关闭菜单
  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (
        menuRef.current &&
        buttonRef.current &&
        !menuRef.current.contains(event.target as Node) &&
        !buttonRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  const handleAttachCurrentTab = () => {
    if (currentTab) {
      onAttachTab(currentTab);
      setIsOpen(false);
    }
  };

  const handleAttachImages = () => {
    if (!onAttachImages) return;
    onAttachImages();
    setIsOpen(false);
  };

  return (
    <div className="lk-attach-menu">
      <button
        ref={buttonRef}
        className="lk-attach-button"
        onClick={() => setIsOpen(!isOpen)}
        disabled={disabled}
        title="附加内容"
        type="button"
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M8 3V13M3 8H13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </button>

      {isOpen && (
        <div ref={menuRef} className="lk-attach-dropdown">
          <button
            className="lk-attach-menu-item"
            onClick={handleAttachCurrentTab}
            disabled={!currentTab}
            type="button"
          >
            <svg className="lk-attach-menu-icon" width="18" height="18" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M3 3H15V15H3V3Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              <path d="M6 6H12M6 9H12M6 12H9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            <span className="lk-attach-menu-text">
              {currentTab ? '添加当前标签页' : '无可用标签页'}
            </span>
          </button>

          <div className="lk-attach-menu-divider" />

          <button
            className="lk-attach-menu-item"
            onClick={handleAttachImages}
            disabled={disabled}
            type="button"
          >
            <svg className="lk-attach-menu-icon" width="18" height="18" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg">
              <rect x="3" y="3" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1.5"/>
              <circle cx="7" cy="7" r="1.5" fill="currentColor"/>
              <path d="M14 11L11 8L7 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            <span className="lk-attach-menu-text">上传图片</span>
          </button>

          <button
            className="lk-attach-menu-item"
            disabled
            type="button"
          >
            <svg className="lk-attach-menu-icon" width="18" height="18" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M10 3H5C4.44772 3 4 3.44772 4 4V14C4 14.5523 4.44772 15 5 15H13C13.5523 15 14 14.5523 14 14V7L10 3Z" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              <path d="M10 3V7H14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
            <span className="lk-attach-menu-text">上传文件</span>
            <span className="lk-attach-menu-badge">即将推出</span>
          </button>
        </div>
      )}
    </div>
  );
};
