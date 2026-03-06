import React from 'react';

type RecorderFloatPanelProps = {
  loading: boolean;
  blockedReason?: string | null;
  position: { x: number; y: number };
  onStart: () => void;
  onClose: () => void;
};

export const RecorderFloatPanel: React.FC<RecorderFloatPanelProps> = ({ loading, blockedReason, position, onStart, onClose }) => {
  const startDisabled = loading || Boolean(blockedReason);

  return (
    <div
      className="absolute z-[2147483647] w-[320px] rounded-xl border border-gray-200 bg-white shadow-[0_10px_25px_-5px_rgba(0,0,0,0.1),0_8px_10px_-6px_rgba(0,0,0,0.05)] overflow-hidden pointer-events-auto"
      style={{ left: position.x, top: position.y }}
    >
      <div className="px-5 pt-4 pb-3.5 bg-gray-50 border-b border-gray-100 flex items-center justify-between">
        <div className="text-gray-700 text-sm font-semibold tracking-[-0.01em]">Bret</div>
        <button
          type="button"
          aria-label="关闭录制面板"
          onClick={onClose}
          className="w-7 h-7 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4 mx-auto" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M18 6L6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
      <div className="px-6 pt-5 pb-6 bg-white">
        <button
          type="button"
          disabled={startDisabled}
          onClick={onStart}
          className="w-full px-5 py-3 rounded-lg border-0 bg-red-500 text-white text-sm font-semibold flex items-center justify-center gap-2.5 shadow-[0_4px_6px_-1px_rgba(239,68,68,0.2),0_2px_4px_-1px_rgba(239,68,68,0.1)] hover:bg-red-600 disabled:opacity-60 disabled:cursor-not-allowed transition-all"
        >
          <span className="w-2 h-2 rounded-full bg-white/95 shrink-0" />
          <span>{loading ? '启动中...' : blockedReason ? '当前页面不可录制' : '开始录制页面'}</span>
        </button>
        {blockedReason && <div className="mt-3 text-[12px] leading-5 text-amber-600">{blockedReason}</div>}
      </div>
    </div>
  );
};
