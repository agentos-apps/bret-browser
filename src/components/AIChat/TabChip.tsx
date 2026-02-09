/**
 * TabChip 组件 - 标签页芯片
 */

import React from 'react';
import type { AttachedTab } from '../../type/ai-chat';

interface TabChipProps {
  tab: AttachedTab;
  onRemove: () => void;
}

export const TabChip: React.FC<TabChipProps> = ({ tab, onRemove }) => {
  return (
    <div className="lk-tab-chip" title={tab.url}>
      {tab.favicon && (
        <img 
          src={tab.favicon} 
          alt="" 
          className="lk-tab-chip-favicon"
          onError={(e) => {
            // 如果 favicon 加载失败，隐藏图标
            e.currentTarget.style.display = 'none';
          }}
        />
      )}
      <span className="lk-tab-chip-title">{tab.title}</span>
      <button
        className="lk-tab-chip-remove"
        onClick={onRemove}
        title="移除"
        type="button"
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M9 3L3 9M3 3L9 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </button>
    </div>
  );
};
