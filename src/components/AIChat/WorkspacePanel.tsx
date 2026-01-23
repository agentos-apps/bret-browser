/**
 * WorkspacePanel 组件 - 知识工作区
 */

import React from 'react';
import type { WorkspaceItem } from '../../type/ai-chat';

interface WorkspacePanelProps {
  items: WorkspaceItem[];
  onClear?: () => void;
}

const formatTime = (timestamp: number): string => {
  const date = new Date(timestamp);
  const hours = date.getHours().toString().padStart(2, '0');
  const minutes = date.getMinutes().toString().padStart(2, '0');
  return `${hours}:${minutes}`;
};

const typeLabels: Record<WorkspaceItem['type'], string> = {
  note: '笔记',
  snippet: '片段',
  link: '链接',
  image: '图片',
};

export const WorkspacePanel: React.FC<WorkspacePanelProps> = ({ items, onClear }) => {
  return (
    <div className="lk-workspace-pane">
      <div className="lk-workspace-header">
        <div className="lk-workspace-title">工作区</div>
        <div className="lk-workspace-actions">
          <span className="lk-workspace-count">{items.length}</span>
          {items.length > 0 && onClear && (
            <button className="lk-workspace-clear" onClick={onClear}>
              清空
            </button>
          )}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="lk-workspace-empty">暂无内容</div>
      ) : (
        <div className="lk-workspace-list">
          {items.map((item) => (
            <div key={item.id} className="lk-workspace-item">
              <div className="lk-workspace-meta">
                <span className="lk-workspace-type">{typeLabels[item.type] || item.type}</span>
                <span className="lk-workspace-time">{formatTime(item.timestamp)}</span>
              </div>
              <div className="lk-workspace-content">{item.content}</div>
              {item.source?.url && (
                <a className="lk-workspace-source" href={item.source.url} target="_blank" rel="noopener noreferrer">
                  {item.source.url}
                </a>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
