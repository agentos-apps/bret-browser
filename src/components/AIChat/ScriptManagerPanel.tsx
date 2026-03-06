/**
 * ScriptManagerPanel 组件 - 脚本管理面板
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';

type ScriptItem = {
  id: string;
  name: string;
  description?: string;
  url: string;
  actions: any[];
  tags?: string[];
  group?: string;
  created_at?: string;
  updated_at?: string;
  is_mcp_command?: boolean;
  mcp_command_name?: string;
  mcp_command_description?: string;
  mcp_input_schema?: Record<string, any>;
  variables?: Record<string, string>;
};

type ScriptManagerPanelProps = {
  baseUrl: string;
  onClose?: () => void;
};

type ScriptFormState = {
  id?: string;
  name: string;
  description: string;
  url: string;
  tagsText: string;
  actionsText: string;
  variablesText: string;
  mcpEnabled: boolean;
  mcpCommandName: string;
  mcpCommandDescription: string;
  mcpInputSchemaText: string;
};

const createEmptyForm = (): ScriptFormState => ({
  id: undefined,
  name: '',
  description: '',
  url: '',
  tagsText: '',
  actionsText: '[]',
  variablesText: '',
  mcpEnabled: false,
  mcpCommandName: '',
  mcpCommandDescription: '',
  mcpInputSchemaText: '',
});

const prettyJson = (value: unknown, fallback = ''): string => {
  if (value === undefined || value === null) return fallback;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return fallback;
  }
};

const formatTime = (value?: string): string => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const parseJson = (text: string): { ok: boolean; value?: any; error?: string } => {
  if (!text.trim()) {
    return { ok: true, value: undefined };
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, error: 'JSON 解析失败，请检查格式。' };
  }
};

export const ScriptManagerPanel: React.FC<ScriptManagerPanelProps> = ({ baseUrl, onClose }) => {
  const [scripts, setScripts] = useState<ScriptItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [noticeText, setNoticeText] = useState('');
  const [search, setSearch] = useState('');
  const [activeScriptId, setActiveScriptId] = useState<string | null>(null);
  const [formMode, setFormMode] = useState<'create' | 'edit' | null>('create');
  const [form, setForm] = useState<ScriptFormState>(() => createEmptyForm());
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState('');
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const apiBase = useMemo(() => baseUrl.replace(/\/+$/, '') + '/api/v1', [baseUrl]);

  const request = useCallback(async (path: string, options?: RequestInit) => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    const token = await window.authAPI?.getToken?.();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const response = await fetch(`${apiBase}${path}`, {
      ...options,
      headers: {
        ...headers,
        ...(options?.headers || {}),
      },
    });

    const raw = await response.text();
    let data: any = null;
    if (raw) {
      try {
        data = JSON.parse(raw);
      } catch {
        data = raw;
      }
    }

    if (!response.ok) {
      const message = typeof data === 'string'
        ? data
        : data?.error || data?.message || `请求失败 (${response.status})`;
      throw new Error(message);
    }

    return data;
  }, [apiBase]);

  const loadScripts = useCallback(async (): Promise<ScriptItem[]> => {
    setLoading(true);
    setErrorText('');
    try {
      const data = await request('/scripts');
      const nextScripts: ScriptItem[] = Array.isArray(data?.scripts) ? data.scripts : [];
      setScripts(nextScripts);
      return nextScripts;
    } catch (error: any) {
      setErrorText(error?.message || '加载脚本失败。');
      return [];
    } finally {
      setLoading(false);
    }
  }, [request]);

  useEffect(() => {
    loadScripts();
  }, [loadScripts]);

  const filteredScripts = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return scripts;
    return scripts.filter((script) => {
      return (
        script.name?.toLowerCase().includes(query) ||
        script.description?.toLowerCase().includes(query) ||
        script.url?.toLowerCase().includes(query)
      );
    });
  }, [scripts, search]);

  const activeScript = useMemo(() => {
    if (!activeScriptId) return null;
    return scripts.find((script) => script.id === activeScriptId) || null;
  }, [activeScriptId, scripts]);

  const resetForm = useCallback(() => {
    setForm(createEmptyForm());
    setFormMode('create');
    setActiveScriptId(null);
  }, []);

  const handleSelectScript = useCallback((script: ScriptItem) => {
    setActiveScriptId(script.id);
    setFormMode('edit');
    setErrorText('');
    setNoticeText('');
    setForm({
      id: script.id,
      name: script.name || '',
      description: script.description || '',
      url: script.url || '',
      tagsText: (script.tags || []).join(', '),
      actionsText: prettyJson(script.actions || [], '[]'),
      variablesText: prettyJson(script.variables || undefined, ''),
      mcpEnabled: Boolean(script.is_mcp_command),
      mcpCommandName: script.mcp_command_name || '',
      mcpCommandDescription: script.mcp_command_description || '',
      mcpInputSchemaText: prettyJson(script.mcp_input_schema || undefined, ''),
    });
  }, []);

  const handleCreate = useCallback(() => {
    setForm(createEmptyForm());
    setFormMode('create');
    setActiveScriptId(null);
    setErrorText('');
    setNoticeText('');
  }, []);

  const handleDelete = useCallback(async (scriptId: string) => {
    const confirmed = window.confirm('确定要删除该脚本吗？');
    if (!confirmed) return;
    setErrorText('');
    setNoticeText('');
    try {
      await request(`/scripts/${scriptId}`, { method: 'DELETE' });
      setNoticeText('脚本已删除。');
      if (activeScriptId === scriptId) {
        resetForm();
      }
      await loadScripts();
    } catch (error: any) {
      setErrorText(error?.message || '删除脚本失败。');
    }
  }, [request, activeScriptId, resetForm, loadScripts]);

  const normalizeImportScripts = useCallback((data: any): any[] => {
    if (!data) return [];
    if (Array.isArray(data)) return data;
    if (Array.isArray(data.scripts)) return data.scripts;
    if (data.script) return Array.isArray(data.script) ? data.script : [data.script];
    if (typeof data === 'object' && data.name && data.url && data.actions) return [data];
    return [];
  }, []);

  const performImport = useCallback(async (rawScripts: any[], overwrite: boolean) => {
    if (!rawScripts.length) {
      setImportError('导入内容为空或格式不正确。');
      return;
    }

    setImporting(true);
    setImportError('');
    setNoticeText('');

    let successCount = 0;
    let failCount = 0;
    const existingIds = new Set(scripts.map((item) => item.id));
    const existingNames = new Set(scripts.map((item) => item.name));

    for (const raw of rawScripts) {
      try {
        if (!raw || !raw.name || !raw.url || !Array.isArray(raw.actions) || raw.actions.length === 0) {
          failCount += 1;
          continue;
        }

        if (overwrite && raw.id && existingIds.has(raw.id)) {
          const updatePayload: Record<string, any> = {
            name: String(raw.name || ''),
            description: String(raw.description || ''),
            url: String(raw.url || ''),
            actions: raw.actions,
          };

          if (raw.tags !== undefined) updatePayload.tags = raw.tags;
          if (raw.variables !== undefined) updatePayload.variables = raw.variables;
          if (raw.is_mcp_command !== undefined) updatePayload.is_mcp_command = Boolean(raw.is_mcp_command);
          if (raw.mcp_command_name !== undefined) updatePayload.mcp_command_name = raw.mcp_command_name;
          if (raw.mcp_command_description !== undefined) updatePayload.mcp_command_description = raw.mcp_command_description;
          if (raw.mcp_input_schema !== undefined) updatePayload.mcp_input_schema = raw.mcp_input_schema;

          await request(`/scripts/${raw.id}`, {
            method: 'PUT',
            body: JSON.stringify(updatePayload),
          });
          successCount += 1;
          existingIds.add(raw.id);
          existingNames.add(raw.name);
          continue;
        }

        const name = existingNames.has(raw.name) ? `${raw.name}（导入）` : raw.name;
        const id = raw.id && !existingIds.has(raw.id) ? raw.id : undefined;
        const createPayload: Record<string, any> = {
          id,
          name: String(name || ''),
          description: String(raw.description || ''),
          url: String(raw.url || ''),
          actions: raw.actions,
          tags: Array.isArray(raw.tags) ? raw.tags : [],
        };

        if (raw.variables !== undefined) createPayload.variables = raw.variables;
        if (raw.is_mcp_command !== undefined) createPayload.is_mcp_command = Boolean(raw.is_mcp_command);
        if (raw.mcp_command_name !== undefined) createPayload.mcp_command_name = raw.mcp_command_name;
        if (raw.mcp_command_description !== undefined) createPayload.mcp_command_description = raw.mcp_command_description;
        if (raw.mcp_input_schema !== undefined) createPayload.mcp_input_schema = raw.mcp_input_schema;

        await request('/scripts', {
          method: 'POST',
          body: JSON.stringify(createPayload),
        });
        successCount += 1;
        existingNames.add(name);
        if (id) existingIds.add(id);
      } catch (error) {
        console.error('导入脚本失败:', raw?.name, error);
        failCount += 1;
      }
    }

    await loadScripts();
    if (failCount === 0) {
      setNoticeText(`导入成功，共 ${successCount} 条。`);
    } else {
      setNoticeText(`导入完成，成功 ${successCount} 条，失败 ${failCount} 条。`);
    }
    setImporting(false);
  }, [loadScripts, request, scripts]);

  const handleImportPayload = useCallback(async (data: any) => {
    setImportError('');
    const list = normalizeImportScripts(data);
    if (!list.length) {
      setImportError('导入格式不正确，需要 scripts 数组或脚本数组。');
      return;
    }

    const existingIds = new Set(scripts.map((item) => item.id));
    const duplicates = list.filter((item) => item?.id && existingIds.has(item.id));
    let overwrite = false;
    if (duplicates.length > 0) {
      overwrite = window.confirm(`检测到 ${duplicates.length} 条脚本 ID 重复，是否覆盖？取消则创建副本。`);
    }

    await performImport(list, overwrite);
  }, [normalizeImportScripts, performImport, scripts]);

  const handleImportFile = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setErrorText('');
    setNoticeText('');
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      await handleImportPayload(data);
    } catch (error) {
      console.error('导入文件失败:', error);
      setErrorText('解析文件失败，请确认是有效的 JSON。');
    } finally {
      event.target.value = '';
    }
  }, [handleImportPayload]);

  const handlePasteImport = useCallback(async () => {
    setImportError('');
    setErrorText('');
    setNoticeText('');
    if (!importText.trim()) {
      setImportError('请输入需要导入的脚本 JSON。');
      return;
    }
    try {
      const data = JSON.parse(importText);
      await handleImportPayload(data);
      setImportText('');
      setImportOpen(false);
    } catch (error) {
      console.error('解析粘贴内容失败:', error);
      setImportError('JSON 解析失败，请检查格式。');
    }
  }, [handleImportPayload, importText]);

  const syncMcpConfig = useCallback(async (scriptId: string, scriptWasMcp?: boolean) => {
    const shouldSync = form.mcpEnabled || Boolean(scriptWasMcp) || form.mcpCommandName.trim() || form.mcpCommandDescription.trim() || form.mcpInputSchemaText.trim();
    if (!shouldSync) return;

    if (form.mcpEnabled && !form.mcpCommandName.trim()) {
      throw new Error('请填写工具命令名称。');
    }

    const schemaParsed = parseJson(form.mcpInputSchemaText);
    if (!schemaParsed.ok) {
      throw new Error(schemaParsed.error || '输入参数 JSON 解析失败。');
    }
    if (schemaParsed.value && typeof schemaParsed.value !== 'object') {
      throw new Error('输入参数必须是 JSON 对象。');
    }

    await request(`/scripts/${scriptId}/mcp`, {
      method: 'POST',
      body: JSON.stringify({
        is_mcp_command: form.mcpEnabled,
        mcp_command_name: form.mcpEnabled ? form.mcpCommandName.trim() : '',
        mcp_command_description: form.mcpEnabled ? form.mcpCommandDescription.trim() : '',
        mcp_input_schema: form.mcpEnabled ? schemaParsed.value || {} : {},
      }),
    });
  }, [request, form]);

  const handleSave = useCallback(async () => {
    setErrorText('');
    setNoticeText('');

    debugger

    if (!formMode) {
      setErrorText('请先选择脚本或点击新建脚本。');
      return;
    }
    if (formMode === 'edit' && !form.id) {
      setErrorText('当前脚本信息不完整，请重新选择脚本。');
      return;
    }

    if (!form.name.trim()) {
      setErrorText('脚本名称不能为空。');
      return;
    }

    if (!form.url.trim()) {
      setErrorText('起始 URL 不能为空。');
      return;
    }

    const actionsParsed = parseJson(form.actionsText);
    if (!actionsParsed.ok) {
      setErrorText(actionsParsed.error || '脚本步骤 JSON 解析失败。');
      return;
    }
    if (!Array.isArray(actionsParsed.value) || actionsParsed.value.length === 0) {
      setErrorText('请至少提供 1 条脚本步骤。');
      return;
    }

    const variablesParsed = parseJson(form.variablesText);
    if (!variablesParsed.ok) {
      setErrorText(variablesParsed.error || '变量 JSON 解析失败。');
      return;
    }
    if (variablesParsed.value && typeof variablesParsed.value !== 'object') {
      setErrorText('变量必须是 JSON 对象。');
      return;
    }

    const tags = form.tagsText
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);

    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim(),
        url: form.url.trim(),
        actions: actionsParsed.value,
        tags,
        variables: variablesParsed.value,
      };

      let scriptId = form.id;
      let wasMcp = activeScript?.is_mcp_command || false;

      if (formMode === 'create') {
        const data = await request('/scripts', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        scriptId = data?.script?.id || scriptId;
      } else if (formMode === 'edit' && form.id) {
        await request(`/scripts/${form.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      }

      if (scriptId) {
        await syncMcpConfig(scriptId, wasMcp);
      }

      setNoticeText('脚本保存成功。');
      const nextScripts = await loadScripts();
      if (scriptId) {
        const refreshed = nextScripts.find((item) => item.id === scriptId);
        if (refreshed) {
          handleSelectScript(refreshed);
        } else {
          setActiveScriptId(scriptId);
        }
      }
    } catch (error: any) {
      setErrorText(error?.message || '保存脚本失败。');
    } finally {
      setSaving(false);
    }
  }, [form, formMode, request, syncMcpConfig, loadScripts, handleSelectScript, activeScript]);

  return (
    <div className="lk-script-pane">
      <div className="lk-script-header">
        <div className="lk-script-title">脚本管理</div>
        <div className="lk-script-actions">
          <button className="lk-script-btn" onClick={loadScripts} disabled={loading}>
            {loading ? '刷新中...' : '刷新'}
          </button>
          <button
            className="lk-script-btn"
            onClick={() => fileInputRef.current?.click()}
            disabled={importing}
          >
            导入文件
          </button>
          <button
            className="lk-script-btn"
            onClick={() => {
              setImportOpen((prev) => !prev);
              setImportError('');
            }}
            disabled={importing}
          >
            粘贴导入
          </button>
          <button className="lk-script-btn lk-script-btn-primary" onClick={handleCreate}>
            新建脚本
          </button>
          {onClose && (
            <button className="lk-script-btn" onClick={onClose}>
              关闭
            </button>
          )}
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          style={{ display: 'none' }}
          onChange={handleImportFile}
        />
      </div>

      <div className="lk-script-body">
        <div className="lk-script-toolbar">
          <input
            className="lk-script-input"
            placeholder="搜索脚本名称 / 描述 / URL"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <span className="lk-script-count">共 {filteredScripts.length} 条</span>
        </div>

        {errorText && <div className="lk-script-alert lk-script-alert-error">{errorText}</div>}
        {noticeText && <div className="lk-script-alert lk-script-alert-success">{noticeText}</div>}

        {importOpen && (
          <div className="lk-script-import">
            <div className="lk-script-section-title">粘贴导入</div>
            <textarea
              className="lk-script-textarea"
              value={importText}
              onChange={(event) => setImportText(event.target.value)}
              rows={6}
              spellCheck={false}
              placeholder="支持 scripts 数组或脚本数组 JSON"
            />
            {importError && <div className="lk-script-alert lk-script-alert-error">{importError}</div>}
            <div className="lk-script-form-actions">
              <button className="lk-script-btn" onClick={() => setImportOpen(false)} disabled={importing}>
                取消
              </button>
              <button className="lk-script-btn lk-script-btn-primary" onClick={handlePasteImport} disabled={importing}>
                {importing ? '导入中...' : '确认导入'}
              </button>
            </div>
          </div>
        )}

        <div className="lk-script-section">
          <div className="lk-script-section-title">脚本列表</div>
          {filteredScripts.length === 0 ? (
            <div className="lk-script-empty">暂无脚本，请先创建或从后端导入。</div>
          ) : (
            <div className="lk-script-list">
              {filteredScripts.map((script) => (
                <div
                  key={script.id}
                  className={`lk-script-item ${script.id === activeScriptId ? 'is-active' : ''}`}
                  onClick={() => handleSelectScript(script)}
                  role="button"
                  tabIndex={0}
                >
                  <div className="lk-script-item-main">
                    <div className="lk-script-item-title">{script.name}</div>
                    <div className="lk-script-item-desc">{script.description || '暂无描述'}</div>
                    <div className="lk-script-meta">
                      {script.url ? `URL: ${script.url}` : '未设置 URL'}
                    </div>
                    <div className="lk-script-meta">
                      {`步骤: ${script.actions?.length || 0}`} {script.updated_at ? `· 更新: ${formatTime(script.updated_at)}` : ''}
                    </div>
                    {script.tags && script.tags.length > 0 && (
                      <div className="lk-script-tags">
                        {script.tags.map((tag) => (
                          <span key={tag} className="lk-script-tag">{tag}</span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="lk-script-item-actions">
                    {script.is_mcp_command && <span className="lk-script-badge">工具已启用</span>}
                    <button
                      className="lk-script-mini-btn"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleSelectScript(script);
                      }}
                    >
                      编辑
                    </button>
                    <button
                      className="lk-script-mini-btn lk-script-mini-danger"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleDelete(script.id);
                      }}
                    >
                      删除
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lk-script-section">
          <div className="lk-script-section-title">{formMode === 'create' ? '创建脚本' : '编辑脚本'}</div>
          <div className="lk-script-form">
            <div className="lk-script-form-row">
              <label className="lk-script-form-label">脚本名称 *</label>
              <input
                className="lk-script-input"
                value={form.name}
                onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
              />
            </div>
            <div className="lk-script-form-row">
              <label className="lk-script-form-label">脚本描述</label>
              <input
                className="lk-script-input"
                value={form.description}
                onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))}
                placeholder="简单描述脚本用途"
              />
            </div>
            <div className="lk-script-form-row">
              <label className="lk-script-form-label">起始 URL *</label>
              <input
                className="lk-script-input"
                value={form.url}
                onChange={(event) => setForm((prev) => ({ ...prev, url: event.target.value }))}
                placeholder="https://example.com"
              />
            </div>
            <div className="lk-script-form-row">
              <label className="lk-script-form-label">标签（逗号分隔）</label>
              <input
                className="lk-script-input"
                value={form.tagsText}
                onChange={(event) => setForm((prev) => ({ ...prev, tagsText: event.target.value }))}
                placeholder="登录, 数据抓取"
              />
            </div>
            <div className="lk-script-form-row">
              <label className="lk-script-form-label">脚本步骤（JSON 数组）*</label>
              <textarea
                className="lk-script-textarea"
                value={form.actionsText}
                onChange={(event) => setForm((prev) => ({ ...prev, actionsText: event.target.value }))}
                rows={8}
                spellCheck={false}
              />
              <div className="lk-script-hint">步骤结构请参考录制脚本格式，至少包含 1 条动作。</div>
            </div>
            <div className="lk-script-form-row">
              <label className="lk-script-form-label">预设变量（JSON 对象）</label>
              <textarea
                className="lk-script-textarea"
                value={form.variablesText}
                onChange={(event) => setForm((prev) => ({ ...prev, variablesText: event.target.value }))}
                rows={4}
                spellCheck={false}
                placeholder='{"username":"demo"}'
              />
            </div>

            <div className="lk-script-divider" />

            <div className="lk-script-form-row">
              <label className="lk-script-form-label">作为工具供 LLM 调用</label>
              <div className="lk-script-toggle-row">
                <button
                  className={`lk-script-toggle ${form.mcpEnabled ? 'is-active' : ''}`}
                  onClick={() => setForm((prev) => ({ ...prev, mcpEnabled: !prev.mcpEnabled }))}
                  type="button"
                >
                  {form.mcpEnabled ? '已启用' : '未启用'}
                </button>
                <span className="lk-script-hint">启用后，LLM 可将该脚本作为额外工具调用。</span>
              </div>
            </div>
            {form.mcpEnabled && (
              <>
                <div className="lk-script-form-row">
                  <label className="lk-script-form-label">工具命令名称 *</label>
                  <input
                    className="lk-script-input"
                    value={form.mcpCommandName}
                    onChange={(event) => setForm((prev) => ({ ...prev, mcpCommandName: event.target.value }))}
                    placeholder="如: run_login_flow"
                  />
                </div>
                <div className="lk-script-form-row">
                  <label className="lk-script-form-label">工具命令描述</label>
                  <input
                    className="lk-script-input"
                    value={form.mcpCommandDescription}
                    onChange={(event) => setForm((prev) => ({ ...prev, mcpCommandDescription: event.target.value }))}
                    placeholder="描述该工具能完成的任务"
                  />
                </div>
                <div className="lk-script-form-row">
                  <label className="lk-script-form-label">输入参数（JSON Schema，可选）</label>
                  <textarea
                    className="lk-script-textarea"
                    value={form.mcpInputSchemaText}
                    onChange={(event) => setForm((prev) => ({ ...prev, mcpInputSchemaText: event.target.value }))}
                    rows={6}
                    spellCheck={false}
                    placeholder='{"type":"object","properties":{"keyword":{"type":"string"}}}'
                  />
                </div>
              </>
            )}

            <div className="lk-script-form-actions">
              <button className="lk-script-btn" onClick={resetForm} disabled={saving}>
                取消
              </button>
              <button className="lk-script-btn lk-script-btn-primary" onClick={handleSave} disabled={saving}>
                {saving ? '保存中...' : '保存脚本'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ScriptManagerPanel;
