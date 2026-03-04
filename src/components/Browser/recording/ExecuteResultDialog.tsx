import React, { useEffect, useMemo, useState } from 'react';
import type { ExecutePreviewState } from './types';

type ExecuteResultDialogProps = {
  state: ExecutePreviewState;
  onClose: () => void;
};

function stringifyResult(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export const ExecuteResultDialog: React.FC<ExecuteResultDialogProps> = ({ state, onClose }) => {
  const [copied, setCopied] = useState(false);
  const jsonText = useMemo(() => stringifyResult(state.result), [state.result]);
  const hasValidResult = !(state.result === null || state.result === undefined);

  useEffect(() => {
    setCopied(false);
  }, [state.visible, state.actionIndex, state.loading, state.error, state.result]);

  if (!state.visible) return null;

  return (
    <div className="absolute inset-0 z-[2147483647] flex items-center justify-center bg-black/40 backdrop-blur-[6px] pointer-events-auto" onClick={onClose}>
      <div
        className="bg-white rounded-xl border border-gray-200 shadow-[0_20px_25px_-5px_rgba(0,0,0,0.1),0_10px_10px_-5px_rgba(0,0,0,0.04)] w-[90%] max-w-[760px] max-h-[85vh] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 bg-gray-50 border-b border-gray-100 flex items-center justify-between">
          <div className="text-base font-semibold text-gray-900">数据预览</div>
          <button type="button" className="w-8 h-8 rounded-md text-2xl text-gray-400 hover:bg-gray-100 hover:text-gray-900" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1 bg-white">
          {state.loading && <div className="text-sm text-gray-500">执行中...</div>}
          {!state.loading && state.error && (
            <div className="px-4 py-4 rounded-lg border border-red-200 bg-red-50 text-red-800 text-sm">{state.error}</div>
          )}
          {!state.loading && !state.error && (
            <>
              {typeof state.action?.variable_name === 'string' && state.action.variable_name && (
                <div className="mb-4 px-4 py-3 rounded-lg border border-gray-200 bg-gray-50 text-sm text-gray-700">
                  <span className="text-xs text-gray-500 mr-2">变量名:</span>
                  <code className="font-mono font-semibold text-gray-900">{state.action.variable_name}</code>
                </div>
              )}

              {!hasValidResult ? (
                <div className="px-4 py-4 rounded-lg border border-red-200 bg-red-50 text-red-800 text-sm">
                  <div className="font-semibold">代码未返回任何数据</div>
                  <div className="mt-1 text-xs text-red-700">请检查代码是否正确执行并返回了结果</div>
                </div>
              ) : (
                <>
                  <div className="mb-2 text-xs font-semibold tracking-wide text-gray-500">执行结果</div>
                  <div className="relative">
                    <button
                      type="button"
                      className="absolute top-2 right-2 px-3 py-1.5 rounded-md text-xs font-semibold text-white/90 bg-white/15 hover:bg-white/25 backdrop-blur-md"
                      onClick={async () => {
                        try {
                          if (navigator.clipboard && navigator.clipboard.writeText) {
                            await navigator.clipboard.writeText(jsonText);
                          } else {
                            const textarea = document.createElement('textarea');
                            textarea.value = jsonText;
                            textarea.style.position = 'fixed';
                            textarea.style.opacity = '0';
                            document.body.appendChild(textarea);
                            textarea.select();
                            const copiedByExec = document.execCommand('copy');
                            document.body.removeChild(textarea);
                            if (!copiedByExec) {
                              throw new Error('copy_failed');
                            }
                          }
                          setCopied(true);
                          window.setTimeout(() => setCopied(false), 1500);
                        } catch {
                          window.alert('复制失败');
                        }
                      }}
                    >
                      {copied ? '已复制' : '复制'}
                    </button>
                    <pre className="m-0 rounded-[10px] bg-gray-900 text-gray-200 p-4 pt-10 text-[13px] leading-[1.6] overflow-x-auto">{jsonText}</pre>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
