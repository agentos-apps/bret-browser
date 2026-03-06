import React, { useEffect, useRef, useState } from 'react';
import type { RecorderActionItem, RecorderModeState } from './types';

type RecorderControlPanelProps = {
  actions: RecorderActionItem[];
  modeState: RecorderModeState;
  stopping: boolean;
  position: { x: number; y: number };
  movable?: boolean;
  onMoveBy: (deltaX: number, deltaY: number) => void;
  onSelectExtractType: (type: 'text' | 'html' | 'attribute') => void;
  onToggleExtractMode: (enabled: boolean) => void;
  onToggleAIExtractMode: (enabled: boolean) => void;
  onToggleAIFormFillMode: (enabled: boolean) => void;
  onPreviewExecuteJS: (index: number) => void;
  onDeleteAction: (index: number) => void;
  onStop: () => void;
};

function getActionTitle(action: RecorderActionItem, index: number): string {
  const type = String(action.type || '');
  let label = type || 'unknown';
  if (type.startsWith('extract_')) label = `Extract ${type.replace('extract_', '')}`;
  if (type === 'upload_file') label = 'Upload File';
  if (type === 'sleep') label = 'Sleep';
  if (type === 'execute_js') label = 'Execute JS';
  return `#${index + 1} ${label.charAt(0).toUpperCase()}${label.slice(1)}`;
}

function getActionDetail(action: RecorderActionItem): string {
  const type = String(action.type || '');
  if (type === 'sleep' && typeof action.duration === 'number') {
    if (typeof action.description === 'string' && action.description) return action.description;
    return `⏱ 等待 ${(action.duration / 1000).toFixed(1)} 秒`;
  }

  if (Array.isArray(action.file_names) && action.file_names.length > 0) {
    return `Files: ${action.file_names.join(', ')}`;
  }

  let text = '';
  if (typeof action.xpath === 'string' && action.xpath) text = `XPath: ${action.xpath}`;
  else if (typeof action.selector === 'string' && action.selector) text = `CSS: ${action.selector}`;

  if (type === 'input' && typeof action.value === 'string' && action.value) {
    const value = action.value.length > 30 ? `${action.value.slice(0, 30)}...` : action.value;
    text += ` -> "${value}"`;
  }
  if (type === 'click' && typeof action.text === 'string' && action.text) {
    const v = action.text.length > 20 ? `${action.text.slice(0, 20)}...` : action.text;
    text += ` ("${v}")`;
  }
  if (typeof action.variable_name === 'string' && action.variable_name) {
    text += ` -> ${action.variable_name}`;
  }
  return text || 'No details';
}

function getExtractButtonText(modeState: RecorderModeState): string {
  if (!modeState.extractMode) return '抓取';
  if (modeState.extractType === 'html') return '退出HTML抓取';
  if (modeState.extractType === 'attribute') return '退出抓取属性';
  return '退出文本抓取';
}

export const RecorderControlPanel: React.FC<RecorderControlPanelProps> = ({
  actions,
  modeState,
  stopping,
  position,
  movable = true,
  onMoveBy,
  onSelectExtractType,
  onToggleExtractMode,
  onToggleAIExtractMode,
  onToggleAIFormFillMode,
  onPreviewExecuteJS,
  onDeleteAction,
  onStop,
}) => {
  const [extractMenuOpen, setExtractMenuOpen] = useState(false);
  const [currentActionVisible, setCurrentActionVisible] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{ active: boolean; lastScreenX: number; lastScreenY: number }>({
    active: false,
    lastScreenX: 0,
    lastScreenY: 0,
  });

  useEffect(() => {
    if (!modeState.currentActionText) {
      setCurrentActionVisible(false);
      return;
    }
    const elapsed = Date.now() - modeState.currentActionTimestamp;
    if (elapsed >= 3000) {
      setCurrentActionVisible(false);
      return;
    }
    setCurrentActionVisible(true);
    const timer = window.setTimeout(() => setCurrentActionVisible(false), 3000 - elapsed);
    return () => window.clearTimeout(timer);
  }, [modeState.currentActionText, modeState.currentActionTimestamp]);

  useEffect(() => {
    if (!extractMenuOpen) return;
    const onMouseDown = (event: MouseEvent) => {
      const panel = panelRef.current;
      if (!panel) return;
      if (!panel.contains(event.target as Node)) {
        setExtractMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown, true);
    return () => document.removeEventListener('mousedown', onMouseDown, true);
  }, [extractMenuOpen]);

  useEffect(() => {
    if (!movable) return;
    const onMouseMove = (event: MouseEvent) => {
      const dragState = dragStateRef.current;
      if (!dragState.active) return;
      event.preventDefault();

      const deltaX = event.screenX - dragState.lastScreenX;
      const deltaY = event.screenY - dragState.lastScreenY;
      dragState.lastScreenX = event.screenX;
      dragState.lastScreenY = event.screenY;

      if (deltaX !== 0 || deltaY !== 0) {
        onMoveBy(deltaX, deltaY);
      }
    };

    const stopDrag = () => {
      const dragState = dragStateRef.current;
      if (!dragState.active) return;
      dragState.active = false;
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };

    window.addEventListener('mousemove', onMouseMove, true);
    window.addEventListener('mouseup', stopDrag, true);

    return () => {
      window.removeEventListener('mousemove', onMouseMove, true);
      window.removeEventListener('mouseup', stopDrag, true);
      stopDrag();
    };
  }, [movable, onMoveBy]);

  const handleHeaderMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!movable) return;
    if (event.button !== 0) return;
    dragStateRef.current.active = true;
    dragStateRef.current.lastScreenX = event.screenX;
    dragStateRef.current.lastScreenY = event.screenY;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'move';
    event.preventDefault();
  };

  return (
    <div
      ref={panelRef}
      className="absolute z-[2147483647] w-[340px] rounded-xl border border-gray-200 bg-white shadow-[0_10px_25px_-5px_rgba(0,0,0,0.1),0_8px_10px_-6px_rgba(0,0,0,0.05)] overflow-hidden pointer-events-auto"
      style={{ left: position.x, top: position.y }}
    >
      <div
        className={`px-[18px] py-[14px] bg-gray-50 border-b border-gray-100 flex items-center justify-between select-none ${movable ? 'cursor-move' : 'cursor-default'}`}
        onMouseDown={handleHeaderMouseDown}
        title={movable ? '按住拖拽可移动录制面板' : '脚本录制中'}
      >
        <div className="flex items-center gap-[10px]">
          <div className="w-2 h-2 rounded-full bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.3)] animate-pulse" />
          <div className="text-gray-800 text-sm font-semibold">脚本录制中</div>
        </div>
        <div className="flex items-center gap-2">
          <div className="text-[11px] text-gray-400">{movable ? '拖拽移动' : '固定位置'}</div>
          <div className="text-gray-500 text-xs font-semibold bg-gray-100 px-2 py-[3px] rounded-md">{actions.length} 步骤</div>
        </div>
      </div>

      <div className="px-4 py-4 border-b border-gray-100 bg-white relative">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={`flex-1 min-w-[90px] px-3 py-[7px] rounded-md border text-xs font-semibold transition-all ${
              modeState.extractMode ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
            }`}
            onClick={() => {
              if (modeState.extractMode) {
                setExtractMenuOpen(false);
                onToggleExtractMode(false);
                return;
              }
              setExtractMenuOpen((prev) => !prev);
            }}
          >
            {getExtractButtonText(modeState)}
          </button>

          <button
            type="button"
            className="flex-1 min-w-[90px] px-3 py-[7px] rounded-md border text-xs font-semibold transition-all bg-gray-900 text-white border-gray-900"
            onClick={() => {
              setExtractMenuOpen(false);
              onToggleAIExtractMode(!modeState.aiExtractMode);
            }}
          >
            {modeState.aiExtractMode ? '退出提取' : 'AI提取'}
          </button>

          <button
            type="button"
            className={`flex-1 min-w-[90px] px-3 py-[7px] rounded-md border text-xs font-semibold transition-all ${
              modeState.aiFormFillMode ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-gray-600 text-white border-gray-600'
            }`}
            onClick={() => {
              setExtractMenuOpen(false);
              onToggleAIFormFillMode(!modeState.aiFormFillMode);
            }}
          >
            {modeState.aiFormFillMode ? '退出填充' : 'AI填表'}
          </button>
        </div>

        {extractMenuOpen && (
          <div className="absolute left-4 top-[58px] z-10 min-w-[180px] rounded-[10px] border border-gray-200 bg-white p-1 shadow-[0_10px_15px_-3px_rgba(0,0,0,0.1),0_4px_6px_-2px_rgba(0,0,0,0.05)]">
            {[
              { type: 'text' as const, label: '抓取文本' },
              { type: 'html' as const, label: '抓取HTML' },
              { type: 'attribute' as const, label: '抓取属性' },
            ].map((item) => (
              <button
                key={item.type}
                type="button"
                className="w-full text-left px-3 py-2 rounded-md text-[13px] font-medium text-gray-700 hover:bg-gray-100"
                onClick={() => {
                  setExtractMenuOpen(false);
                  onSelectExtractType(item.type);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="max-h-[280px] overflow-y-auto px-3 py-3 bg-transparent">
        {actions.length === 0 && (
          <div className="px-6 py-8 text-center text-slate-400 text-[13px] font-medium tracking-[-0.01em]">还没有录制的步骤</div>
        )}

        {actions.map((action, index) => (
          <div key={`${String(action.timestamp || 0)}-${index}`} className="px-3.5 py-2.5 my-2 bg-white border border-gray-200 rounded-[10px] text-xs shadow-[0_1px_2px_rgba(0,0,0,0.05)]">
            <div className="flex items-center justify-between mb-1.5">
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <span className="font-semibold text-gray-900 text-[13px] truncate">{getActionTitle(action, index)}</span>
                <span className="text-[11px] text-gray-400 font-medium">
                  {action.timestamp ? new Date(action.timestamp).toLocaleTimeString() : ''}
                </span>
              </div>
              <div className="flex items-center gap-1">
                {action.type === 'execute_js' && typeof action.js_code === 'string' && action.js_code && (
                  <button
                    type="button"
                    className="w-6 h-6 rounded border border-gray-200 bg-gray-100 text-gray-600 hover:bg-gray-200 flex items-center justify-center"
                    onClick={() => onPreviewExecuteJS(index)}
                    title="预览执行结果"
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  </button>
                )}
                <button
                  type="button"
                  className="w-6 h-6 rounded border border-gray-200 bg-gray-100 text-gray-400 hover:bg-red-100 hover:text-red-500 hover:border-red-200 flex items-center justify-center"
                  onClick={() => onDeleteAction(index)}
                  title="删除步骤"
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6" />
                  </svg>
                </button>
              </div>
            </div>
            <div className="text-gray-500 text-[11px] overflow-hidden text-ellipsis whitespace-nowrap font-mono">{getActionDetail(action)}</div>
          </div>
        ))}
      </div>

      {currentActionVisible && (
        <div className="px-5 py-3.5 bg-slate-50/90 border-t border-black/5 text-slate-600 text-xs font-medium leading-relaxed tracking-[-0.01em]">
          {modeState.currentActionText}
        </div>
      )}

      <div className="px-5 pt-4 pb-5 bg-transparent border-t border-black/5">
        <button
          type="button"
          disabled={stopping}
          className={`w-full px-5 py-3 rounded-lg text-sm font-semibold transition-all ${
            stopping ? 'bg-gray-400 cursor-not-allowed' : 'bg-red-500 hover:bg-red-600'
          } text-white border-0 shadow-[0_4px_6px_-1px_rgba(239,68,68,0.2)]`}
          onClick={onStop}
        >
          {stopping ? '正在停止...' : '结束录制'}
        </button>
      </div>
    </div>
  );
};
