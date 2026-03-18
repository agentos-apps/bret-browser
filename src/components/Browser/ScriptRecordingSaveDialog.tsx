import React from 'react';

export type RecordingDraft = {
  actions: Array<Record<string, unknown>>;
  downloadedFiles: Array<Record<string, unknown>>;
  startUrl: string;
};

type ScriptRecordingSaveDialogProps = {
  draft: RecordingDraft;
  scriptName: string;
  scriptDescription: string;
  scriptTags: string;
  saveLoading: boolean;
  saveError: string;
  onScriptNameChange: (value: string) => void;
  onScriptDescriptionChange: (value: string) => void;
  onScriptTagsChange: (value: string) => void;
  onDiscard: () => void;
  onSave: () => void;
};

export const ScriptRecordingSaveDialog: React.FC<ScriptRecordingSaveDialogProps> = ({
  draft,
  scriptName,
  scriptDescription,
  scriptTags,
  saveLoading,
  saveError,
  onScriptNameChange,
  onScriptDescriptionChange,
  onScriptTagsChange,
  onDiscard,
  onSave,
}) => {
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/25 px-4 pointer-events-auto">
      <div
        className="w-full max-w-[560px] rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="text-[18px] font-semibold text-slate-900">保存录制脚本</div>
        <div className="mt-1 text-[13px] text-slate-500">
          录制已结束，请补充脚本信息并保存。保存时会自动整理输入参数、默认值和 MCP 配置，保存后可立即调用。
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-slate-600">脚本名称 *</span>
            <input
              className="h-10 rounded-lg border border-slate-300 px-3 text-[14px] outline-none focus:border-blue-500"
              value={scriptName}
              onChange={(event) => onScriptNameChange(event.target.value)}
              placeholder="例如：登录并抓取订单列表"
              disabled={saveLoading}
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-slate-600">脚本描述</span>
            <textarea
              className="min-h-[80px] rounded-lg border border-slate-300 px-3 py-2 text-[14px] outline-none focus:border-blue-500"
              value={scriptDescription}
              onChange={(event) => onScriptDescriptionChange(event.target.value)}
              placeholder="可选，描述脚本用途。"
              disabled={saveLoading}
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[12px] font-medium text-slate-600">标签（逗号分隔）</span>
            <input
              className="h-10 rounded-lg border border-slate-300 px-3 text-[14px] outline-none focus:border-blue-500"
              value={scriptTags}
              onChange={(event) => onScriptTagsChange(event.target.value)}
              placeholder="例如：登录,抓取"
              disabled={saveLoading}
            />
          </label>
        </div>

        <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-[12px] text-slate-600">
          <div>起始地址：{draft.startUrl || '未识别'}</div>
          <div>录制步骤：{draft.actions.length}</div>
          <div>下载文件：{draft.downloadedFiles.length}</div>
        </div>

        {saveError && (
          <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-600">
            {saveError}
          </div>
        )}

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            className="h-10 rounded-lg border border-slate-300 px-4 text-[13px] text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            onClick={onDiscard}
            disabled={saveLoading}
          >
            放弃录制
          </button>
          <button
            className="h-10 rounded-lg bg-blue-600 px-4 text-[13px] font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-blue-300"
            onClick={onSave}
            disabled={saveLoading}
          >
            {saveLoading ? '保存中...' : '保存脚本'}
          </button>
        </div>
      </div>
    </div>
  );
};
