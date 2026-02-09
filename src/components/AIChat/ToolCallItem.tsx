/**
 * ToolCallItem 组件 - 工具调用项
 */

import React, { useState } from 'react';
import type { ToolCall } from '@/type/ai-chat';
import { EventType } from '@/type/ai-chat';
import type { EventBus } from '@/utils/EventBus';
import { formatToolCallLabel, getStatusLabel } from '@/utils/formatters';

interface ToolCallItemProps {
  toolCall: ToolCall;
  index: number;
  messageId: string;
  eventBus: EventBus;
}

export const ToolCallItem: React.FC<ToolCallItemProps> = ({ 
  toolCall, 
  index, 
  messageId, 
  eventBus 
}) => {
  const [resultExpanded, setResultExpanded] = useState(false);
  const isPending = toolCall.status === 'pending';
  const isExecuting = toolCall.status === 'executing';
  const isExecuted = toolCall.status === 'executed';
  const isFailed = toolCall.status === 'failed';
  const labelIndex = toolCall.sequence ?? index + 1;

  const handleConfirm = () => {
    eventBus.emit(EventType.TOOL_CONFIRM, { messageId, toolCallIndex: index });
  };

  const handleReject = () => {
    eventBus.emit(EventType.TOOL_REJECT, { messageId, toolCallIndex: index });
  };

  // 判断 className
  let itemClassName = 'lk-tool-item';
  if (isExecuting) itemClassName += ' lk-tool-executing';
  if (isExecuted) itemClassName += ' lk-tool-executed';
  if (isFailed) itemClassName += ' lk-tool-failed';

  // 判断是否需要显示结果
  const resultText = (toolCall.result || '').toString();
  const hasResult = resultText.trim().length > 0 && !isPending && !isExecuting;
  const resultTooLong = resultText.length > 200;

  return (
    <div className={itemClassName} style={{ marginBottom: '12px' }}>
      <div className="lk-tool-header">
        <div className="lk-tool-info">
          <span className="lk-tool-index">{labelIndex}.</span>
          <span className="lk-tool-name">{formatToolCallLabel(toolCall)}</span>
        </div>
        {isPending && (
          <div className="lk-tool-actions">
            <button
              onClick={handleConfirm}
              className="lk-tool-btn lk-tool-btn-confirm"
            >
              允许
            </button>
            <button
              onClick={handleReject}
              className="lk-tool-btn lk-tool-btn-reject"
            >
              拒绝
            </button>
          </div>
        )}
        {!isPending && (
          <span className={`lk-tool-status lk-tool-status-${toolCall.status}`}>
            {getStatusLabel(toolCall.status)}
          </span>
        )}
      </div>
      {hasResult && (
        <div 
          className="lk-tool-result" 
          style={{ 
            maxHeight: !resultExpanded ? '35px' : '400px',
            overflowX: 'auto'
          }}
        >
          {resultText}
        </div>
      )}
      {hasResult && resultTooLong && (
        <button
          onClick={() => setResultExpanded(!resultExpanded)}
          className="lk-tool-result-expand-btn"
        >
          {resultExpanded ? '收起 ↑' : '展开更多 ↓'}
        </button>
      )}
    </div>
  );
};
