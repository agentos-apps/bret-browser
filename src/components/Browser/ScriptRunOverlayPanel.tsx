import React, { useEffect, useMemo, useRef } from 'react';

export type ScriptRunOverlayStepStatus = 'pending' | 'running' | 'success' | 'failed' | 'skipped';

export type ScriptRunOverlayStep = {
  index: number;
  type: string;
  label: string;
  status: ScriptRunOverlayStepStatus;
  retryCount: number;
  matchStrategy: string;
  pageRevision: number;
  error?: string;
  startedAt?: number;
  finishedAt?: number;
};

export type ScriptRunOverlaySnapshot = {
  visible: boolean;
  runId: string;
  scriptId: string;
  scriptName: string;
  status: 'running' | 'completed' | 'failed';
  total: number;
  currentStep: number;
  successCount: number;
  failedCount: number;
  message: string;
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
  steps: ScriptRunOverlayStep[];
};

type ScriptRunOverlayPanelProps = {
  state: ScriptRunOverlaySnapshot;
  viewport: { width: number; height: number };
  position: { x: number; y: number };
  onPositionChange: (position: { x: number; y: number }) => void;
  onClose: () => void;
  contained?: boolean;
};

function formatTime(timestamp?: number): string {
  if (!timestamp || !Number.isFinite(timestamp)) return '-';
  try {
    return new Date(timestamp).toLocaleTimeString('zh-CN', { hour12: false });
  } catch {
    return '-';
  }
}

function getPanelStatusStyle(status: ScriptRunOverlaySnapshot['status']): string {
  if (status === 'running') return 'bg-blue-50 text-blue-700 border-blue-200';
  if (status === 'completed') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  return 'bg-rose-50 text-rose-700 border-rose-200';
}

function getPanelStatusText(status: ScriptRunOverlaySnapshot['status']): string {
  if (status === 'running') return '执行中';
  if (status === 'completed') return '已完成';
  return '失败';
}

function getStepStyle(status: ScriptRunOverlayStepStatus): { row: string; badge: string; icon: string } {
  if (status === 'running') {
    return {
      row: 'border-blue-200 bg-blue-50',
      badge: 'bg-blue-600 text-white',
      icon: 'text-blue-600 animate-pulse',
    };
  }
  if (status === 'success') {
    return {
      row: 'border-emerald-200 bg-emerald-50',
      badge: 'bg-emerald-600 text-white',
      icon: 'text-emerald-600',
    };
  }
  if (status === 'failed') {
    return {
      row: 'border-rose-200 bg-rose-50',
      badge: 'bg-rose-600 text-white',
      icon: 'text-rose-600',
    };
  }
  if (status === 'skipped') {
    return {
      row: 'border-slate-200 bg-slate-50',
      badge: 'bg-slate-500 text-white',
      icon: 'text-slate-500',
    };
  }
  return {
    row: 'border-slate-200 bg-white',
    badge: 'bg-slate-200 text-slate-600',
    icon: 'text-slate-400',
  };
}

function getStepIcon(status: ScriptRunOverlayStepStatus): string {
  if (status === 'running') return '▶';
  if (status === 'success') return '✓';
  if (status === 'failed') return '✕';
  if (status === 'skipped') return '⤼';
  return '○';
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(value, min), max);
}

export function getScriptRunPanelWidth(viewportWidth: number): number {
  const vw = Math.max(Math.round(viewportWidth || 0), Math.round(window.innerWidth || 0), 1);
  return Math.min(440, Math.max(360, Math.round(vw * 0.28)));
}

export function getScriptRunPanelMaxHeight(viewportHeight: number): number {
  const vh = Math.max(Math.round(viewportHeight || 0), Math.round(window.innerHeight || 0), 1);
  return Math.min(760, Math.max(420, vh - 120));
}

export function getDefaultScriptRunPosition(viewport: { width: number; height: number }) {
  const panelWidth = getScriptRunPanelWidth(viewport.width);
  const rightGap = 12;
  const topGap = 105;
  const vw = Math.max(Math.round(viewport.width || 0), Math.round(window.innerWidth || 0), 1);

  return {
    x: Math.max(vw - panelWidth - rightGap, 0),
    y: topGap,
  };
}

export function resolveScriptRunOverlayBounds(
  position: { x: number; y: number },
  viewport: { width: number; height: number },
) {
  const panelWidth = getScriptRunPanelWidth(viewport.width);
  const panelHeight = getScriptRunPanelMaxHeight(viewport.height);
  const vw = Math.max(Math.round(viewport.width || 0), Math.round(window.innerWidth || 0), 1);
  const vh = Math.max(Math.round(viewport.height || 0), Math.round(window.innerHeight || 0), 1);

  return {
    x: clamp(position.x, 0, Math.max(vw - panelWidth, 0)),
    y: clamp(position.y, 0, Math.max(vh - panelHeight, 0)),
    width: panelWidth,
    height: panelHeight,
  };
}

function isSamePosition(
  left: { x: number; y: number },
  right: { x: number; y: number },
): boolean {
  return left.x === right.x && left.y === right.y;
}

export const ScriptRunOverlayPanel: React.FC<ScriptRunOverlayPanelProps> = ({
  state,
  viewport,
  position,
  onPositionChange,
  onClose,
  contained = false,
}) => {
  const panelWidth = useMemo(() => getScriptRunPanelWidth(viewport.width), [viewport.width]);

  const panelMaxHeight = useMemo(() => getScriptRunPanelMaxHeight(viewport.height), [viewport.height]);
  const dragRef = useRef<{
    dragging: boolean;
    startMouseX: number;
    startMouseY: number;
    startX: number;
    startY: number;
  }>({
    dragging: false,
    startMouseX: 0,
    startMouseY: 0,
    startX: 0,
    startY: 0,
  });

  useEffect(() => {
    const nextPosition = getDefaultScriptRunPosition(viewport);
    if (!isSamePosition(position, nextPosition)) {
      onPositionChange(nextPosition);
    }
  }, [onPositionChange, position, state.runId, viewport.height, viewport.width]);

  useEffect(() => {
    const vw = Math.max(Math.round(viewport.width || 0), Math.round(window.innerWidth || 0), 1);
    const vh = Math.max(Math.round(viewport.height || 0), Math.round(window.innerHeight || 0), 1);
    const nextPosition = {
      x: clamp(position.x, 0, Math.max(vw - panelWidth, 0)),
      y: clamp(position.y, 0, Math.max(vh - panelMaxHeight, 0)),
    };
    if (!isSamePosition(position, nextPosition)) {
      onPositionChange(nextPosition);
    }
  }, [onPositionChange, panelMaxHeight, panelWidth, position.x, position.y, viewport.height, viewport.width]);

  useEffect(() => {
    const handleMouseMove = (event: MouseEvent) => {
      const drag = dragRef.current;
      if (!drag.dragging) return;
      const vw = Math.max(Math.round(viewport.width || 0), Math.round(window.innerWidth || 0), 1);
      const vh = Math.max(Math.round(viewport.height || 0), Math.round(window.innerHeight || 0), 1);
      const nextX = drag.startX + (event.clientX - drag.startMouseX);
      const nextY = drag.startY + (event.clientY - drag.startMouseY);
      onPositionChange({
        x: clamp(nextX, 0, Math.max(vw - panelWidth, 0)),
        y: clamp(nextY, 0, Math.max(vh - panelMaxHeight, 0)),
      });
    };

    const handleMouseUp = () => {
      dragRef.current.dragging = false;
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [onPositionChange, panelMaxHeight, panelWidth, viewport.height, viewport.width]);

  const handleDragStart = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragRef.current.dragging = true;
    dragRef.current.startMouseX = event.clientX;
    dragRef.current.startMouseY = event.clientY;
    dragRef.current.startX = position.x;
    dragRef.current.startY = position.y;
  };

  const statusStyle = getPanelStatusStyle(state.status);
  const statusText = getPanelStatusText(state.status);
  const listMaxHeight = Math.max(panelMaxHeight - 220, 160);
  const bounds = resolveScriptRunOverlayBounds(position, viewport);

  return (
    <div
      className="absolute z-40 rounded-[24px] border border-white/80 shadow-[var(--shadow-lg)] pointer-events-auto overflow-hidden backdrop-blur-xl bg-[linear-gradient(135deg,rgba(255,255,255,0.97),rgba(247,250,255,0.98))]"
      style={{
        left: contained ? 0 : bounds.x,
        top: contained ? 0 : bounds.y,
        width: bounds.width,
        maxHeight: bounds.height,
      }}
    >
      <div
        className="px-5 py-4 border-b border-[var(--line)] flex items-center justify-between gap-3 select-none cursor-move bg-[rgba(239,243,250,0.86)]"
        onMouseDown={handleDragStart}
      >
        <div className="min-w-0">
          <p className="text-[14px] font-semibold text-[var(--text)] truncate">Bret 回放控制面板</p>
          <p className="text-[12px] text-[var(--text-soft)] truncate">脚本：{state.scriptName || '未命名脚本'}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-medium ${statusStyle}`}>
            {statusText}
          </span>
          <button
            type="button"
            className="h-7 w-7 rounded-[10px] border border-[var(--line)] text-[var(--text-soft)] hover:bg-white"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onClose();
            }}
            title="关闭面板"
            aria-label="关闭面板"
          >
            ×
          </button>
        </div>
      </div>

      <div className="px-5 py-4 border-b border-[var(--line)]">
        <div className="grid grid-cols-4 gap-2 text-center">
          <div className="rounded-[14px] bg-[rgba(239,243,250,0.86)] py-2">
            <p className="text-[10px] text-slate-500">总步骤</p>
            <p className="text-[13px] font-semibold text-slate-700">{state.total}</p>
          </div>
          <div className="rounded bg-emerald-50 py-1.5">
            <p className="text-[10px] text-emerald-600">成功</p>
            <p className="text-[13px] font-semibold text-emerald-700">{state.successCount}</p>
          </div>
          <div className="rounded bg-rose-50 py-1.5">
            <p className="text-[10px] text-rose-600">失败</p>
            <p className="text-[13px] font-semibold text-rose-700">{state.failedCount}</p>
          </div>
          <div className="rounded bg-blue-50 py-1.5">
            <p className="text-[10px] text-blue-600">当前</p>
            <p className="text-[13px] font-semibold text-blue-700">{state.currentStep || '-'}</p>
          </div>
        </div>
        <p className="mt-2 text-[12px] text-[var(--text-soft)]">{state.message || '-'}</p>
        <p className="mt-1 text-[11px] text-[var(--text-faint)]">
          开始：{formatTime(state.startedAt)} | 更新：{formatTime(state.updatedAt)}
        </p>
      </div>

      <div className="overflow-y-auto px-4 py-4 space-y-2" style={{ maxHeight: listMaxHeight }}>
        {state.steps.map((step) => {
          const style = getStepStyle(step.status);
          return (
            <div
              key={`${state.runId}-${step.index}`}
              className={`rounded-lg border px-3 py-2 transition-colors ${style.row}`}
            >
              <div className="flex items-center gap-2">
                <span className={`inline-flex h-5 w-5 items-center justify-center rounded text-[11px] font-semibold ${style.badge}`}>
                  {step.index}
                </span>
                <p className="flex-1 min-w-0 text-[12px] font-medium text-slate-800 truncate">{step.label}</p>
              </div>
            
              {step.error && (
                <p className="mt-1 text-[11px] text-rose-600 break-words">{step.error}</p>
              )}
            </div>
          );
        })}
        {state.steps.length === 0 && (
          <div className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-[12px] text-slate-400">
            暂无步骤
          </div>
        )}
      </div>
    </div>
  );
};
