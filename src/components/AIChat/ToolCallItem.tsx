/**
 * ToolCallItem 组件 - 工具调用项
 */

import React, { useState, useMemo } from 'react';
import type { ToolCall } from '@/type/ai-chat';
import { EventType } from '@/type/ai-chat';
import type { EventBus } from '@/utils/EventBus';
import { formatToolCallLabel } from '@/utils/formatters';

interface ToolCallItemProps {
  toolCall: ToolCall;
  index: number;
  messageId: string;
  eventBus: EventBus;
}

// SVG Icons components
const Icons = {
  FileOps: () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/>
      <polyline points="14 2 14 8 20 8"/>
    </svg>
  ),
  Git: () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="18" r="3"/>
      <circle cx="6" cy="6" r="3"/>
      <circle cx="18" cy="6" r="3"/>
      <path d="M18 9v1a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V9"/>
      <path d="M12 12v3"/>
    </svg>
  ),
  PyExec: () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="4 17 10 11 4 5"/>
      <line x1="12" y1="19" x2="20" y2="19"/>
    </svg>
  ),
  WebFetch: () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8"/>
      <line x1="21" y1="21" x2="16.65" y2="16.65"/>
    </svg>
  ),
  Bark: () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
      <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
    </svg>
  ),
  Default: () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
    </svg>
  ),
  ChevronDown: () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="6 9 12 15 18 9"/>
    </svg>
  ),
  ChevronUp: () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="18 15 12 9 6 15"/>
    </svg>
  ),
  Clock: () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10"/>
      <polyline points="12 6 12 12 16 14"/>
    </svg>
  ),
  Loader: () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="animate-spin">
      <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
    </svg>
  ),
  CheckCircle: () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
      <polyline points="22 4 12 14.01 9 11.01"/>
    </svg>
  ),
  AlertCircle: () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10"/>
      <line x1="12" y1="8" x2="12" y2="12"/>
      <line x1="12" y1="16" x2="12.01" y2="16"/>
    </svg>
  ),
  Check: () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="20 6 9 17 4 12"/>
    </svg>
  ),
  X: () => (
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="6" x2="6" y2="18"/>
      <line x1="6" y1="6" x2="18" y2="18"/>
    </svg>
  )
};

const getToolIcon = (toolName: string) => {
  switch (toolName) {
    case 'fileops': return <Icons.FileOps />;
    case 'git': return <Icons.Git />;
    case 'pyexec': return <Icons.PyExec />;
    case 'webfetch': return <Icons.WebFetch />;
    case 'bark': return <Icons.Bark />;
    default: return <Icons.Default />;
  }
};

const getStatusColor = (status: ToolCall['status']) => {
  switch (status) {
    case 'executed': return { 
      text: 'text-green-600', 
      bg: 'bg-green-50', 
      border: 'border-green-200' 
    };
    case 'failed': return { 
      text: 'text-red-600', 
      bg: 'bg-red-50', 
      border: 'border-red-200' 
    };
    case 'executing': return { 
      text: 'text-blue-600', 
      bg: 'bg-blue-50', 
      border: 'border-blue-200' 
    };
    default: return { 
      text: 'text-gray-500', 
      bg: 'bg-gray-50', 
      border: 'border-gray-200' 
    };
  }
};

const getStatusIcon = (status: ToolCall['status']) => {
  switch (status) {
    case 'executed': return <Icons.CheckCircle />;
    case 'failed': return <Icons.AlertCircle />;
    case 'executing': return <Icons.Loader />;
    case 'pending': return <Icons.Clock />;
    default: return <Icons.Clock />;
  }
};

export const ToolCallItem: React.FC<ToolCallItemProps> = ({ 
  toolCall, 
  index, 
  messageId, 
  eventBus 
}) => {
  const [isCollapsed, setIsCollapsed] = useState(true);
  const isPending = toolCall.status === 'pending';
  const isExecuting = toolCall.status === 'executing';

  const handleConfirm = (e: React.MouseEvent) => {
    e.stopPropagation();
    eventBus.emit(EventType.TOOL_CONFIRM, { messageId, toolCallIndex: index });
  };

  const handleReject = (e: React.MouseEvent) => {
    e.stopPropagation();
    eventBus.emit(EventType.TOOL_REJECT, { messageId, toolCallIndex: index });
  };

  const toggleCollapse = () => {
    setIsCollapsed(!isCollapsed);
  };

  const argsText = toolCall.args ? JSON.stringify(toolCall.args, null, 2) : '';
  const resultText = typeof toolCall.result === 'string' ? toolCall.result : JSON.stringify(toolCall.result, null, 2);
  const hasArgs = argsText.trim().length > 0;
  const hasResult = resultText && resultText.trim().length > 0 && !isPending && !isExecuting;

  // 从 result 中解析 success 字段判断工具调用是否成功
  const isCallSuccess = useMemo(() => {
    if (!toolCall.result) return false;
    
    // 如果 result 是对象，直接检查 success 字段
    if (typeof toolCall.result === 'object' && 'success' in toolCall.result) {
      return toolCall.result.success === true;
    }
    
    // 如果 result 是字符串，尝试解析或字符串匹配
    if (typeof toolCall.result === 'string') {
      try {
        const parsed = JSON.parse(toolCall.result);
        if (parsed && typeof parsed === 'object' && 'success' in parsed) {
          return parsed.success === true;
        }
      } catch {
        // JSON 解析失败，直接检查字符串内容
        return toolCall.result.includes('"success":true') || toolCall.result.includes('"success": true');
      }
    }
    
    return false;
  }, [toolCall.result]);

  const statusColors = getStatusColor(toolCall.status);
  const containerBorderClass = isExecuting ? 'border-blue-300 ring-1 ring-blue-100' : 'border-gray-200';

  return (
    <div className={`mb-1.5 rounded-lg border bg-white overflow-hidden transition-all duration-200 ${containerBorderClass}`}>
      {/* Header */}
      <div 
        className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer bg-gray-50 hover:bg-gray-100 transition-colors ${!isCollapsed ? 'bg-gray-50/50' : ''}`}
        onClick={toggleCollapse}
      >
        <div className={`flex items-center justify-center w-5 h-5 ${statusColors.text}`}>
          {getToolIcon(toolCall.name)}
        </div>
        
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-gray-700 truncate font-mono">
              {formatToolCallLabel(toolCall)}
            </span>
          </div>
        </div>

        <div className={`p-1 rounded-full border ${statusColors.text} ${statusColors.bg} ${statusColors.border}`} title={toolCall.status}>
          {getStatusIcon(toolCall.status)}
        </div>

        <div className="text-gray-400">
          {isCollapsed ? <Icons.ChevronDown /> : <Icons.ChevronUp />}
        </div>
      </div>

      {/* Body */}
      {!isCollapsed && (
        <div className="bg-gray-50/30 px-3 pb-3 text-xs">
          <div className="pt-3 border-t border-gray-200/60 space-y-4">
            
            {/* Pending Actions */}
            {isPending && (
              <div className="flex gap-2 pb-1">
                <button
                  onClick={handleConfirm}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-green-600 hover:bg-green-700 text-white rounded text-xs font-medium transition-colors shadow-sm"
                >
                  <Icons.Check />
                  允许
                </button>
                <button
                  onClick={handleReject}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-red-500 hover:bg-red-600 text-white rounded text-xs font-medium transition-colors shadow-sm"
                >
                  <Icons.X />
                  拒绝
                </button>
              </div>
            )}

            {/* Arguments */}
            {hasArgs && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-gray-500 font-semibold text-[10px] uppercase tracking-wider">
                  <span className="w-1 h-3 bg-gray-300 rounded-full"></span>
                  输入参数
                </div>
                <div className="relative group">
                  <pre className="p-2.5 bg-white border border-gray-200 rounded-md text-gray-600 font-mono text-[11px] whitespace-pre-wrap break-all overflow-x-auto max-h-48 custom-scrollbar shadow-sm">
                    {argsText}
                  </pre>
                </div>
              </div>
            )}

            {/* Result */}
            {hasResult && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-gray-500 font-semibold text-[10px] uppercase tracking-wider">
                  <span className={`w-1 h-3 rounded-full ${isCallSuccess ? 'bg-green-300' : 'bg-red-300'}`}></span>
                  执行结果
                </div>
                <div className="relative group">
                  <pre className={`p-2.5 border rounded-md font-mono text-[11px] whitespace-pre-wrap break-all overflow-x-auto max-h-64 custom-scrollbar shadow-sm ${
                    isCallSuccess
                      ? 'bg-white border-gray-200 text-gray-600'
                      : 'bg-red-50/50 border-red-100 text-red-700'
                  }`}>
                    {resultText}
                  </pre>
                </div>
              </div>
            )}
            
            {!hasArgs && !hasResult && !isPending && (
               <div className="text-gray-400 italic py-2 text-center bg-white/50 rounded-md border border-dashed border-gray-200">
                 暂无调用详情
               </div>
            )}

            {/* Status Footer Indicator */}
            {hasResult && (
              <div className={`mt-2 flex items-center justify-end gap-1.5 py-1 text-[10px] font-bold uppercase tracking-wider ${
                isCallSuccess ? 'text-green-600' : 'text-red-600'
              }`}>
                <span>{isCallSuccess ? '调用成功' : '调用失败'}</span>
                <div className={`p-0.5 rounded-full ${isCallSuccess ? 'bg-green-100' : 'bg-red-100'}`}>
                  {isCallSuccess ? <Icons.CheckCircle /> : <Icons.AlertCircle />}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};