import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getBackendBaseUrl, getFallbackBackendBaseUrl } from '@/services/backendConfig';
import { RecordingDraft, ScriptRecordingSaveDialog } from './ScriptRecordingSaveDialog';
import { RecorderFloatPanel } from './recording/RecorderFloatPanel';
import { RecorderControlPanel } from './recording/RecorderControlPanel';
import { ExecuteResultDialog } from './recording/ExecuteResultDialog';
import type { ExecutePreviewState, RecorderActionItem, RecorderModeState } from './recording/types';

type TabSyncPayload = {
  tabs?: Array<{ id?: number; title?: string; url?: string }>;
  activeTabId?: number | null;
};

type BrowserStatusResponse = {
  is_running?: boolean;
  engine?: string;
};

type RecordingStatusResponse = {
  is_recording?: boolean;
  in_page_stopped?: boolean;
  actions?: Array<Record<string, unknown>>;
  downloaded_files?: Array<Record<string, unknown>>;
  start_url?: string;
};

type RecordingRuntimeSnapshot = {
  activeTabUrl?: string;
  browserStatus?: BrowserStatusResponse;
  recordingStatus?: RecordingStatusResponse;
  modeState?: Partial<RecorderModeState>;
};

type ScriptRecordingOverlayProps = {
  windowMetrics: { width: number; height: number };
  hasOmniboxOverlay: boolean;
  entryRequestNonce?: number;
  suspended?: boolean;
  onOverlayVisibleChange?: (visible: boolean) => void;
  onPanelBoundsChange?: (bounds: { x: number; y: number; width: number; height: number } | null) => void;
};

type RecordingOverlayPanelKind = 'none' | 'float' | 'control' | 'save-dialog' | 'preview-dialog';

type ScriptConflictCheckItem = {
  id?: string;
  is_mcp_command?: boolean;
  mcp_command_name?: string;
};

type ScriptListResponse = {
  scripts?: ScriptConflictCheckItem[];
  total?: number;
  page?: number;
  page_size?: number;
};

const NEW_TAB_PAGE_REGEX = /\/new-tab\.html(?:$|[?#])/i;
const BRET_NEW_TAB_REGEX = /^bret:\/\/newtab(?:$|[/?#])/i;

const DEFAULT_MODE_STATE: RecorderModeState = {
  extractMode: false,
  extractType: 'text',
  aiExtractMode: false,
  aiFormFillMode: false,
  currentActionText: '',
  currentActionTimestamp: 0,
};

const DEFAULT_PREVIEW_STATE: ExecutePreviewState = {
  visible: false,
  loading: false,
  error: '',
  actionIndex: -1,
  action: null,
  result: null,
};

function getRecordingBlockedMessage(rawUrl: string): string | null {
  const url = rawUrl.trim();
  if (!url) return '未检测到当前标签页地址，无法开始录制。';
  const lower = url.toLowerCase();
  if (lower.startsWith('bret://')) return '浏览器内置网页不支持脚本录制';
  if (lower === 'about:blank' || NEW_TAB_PAGE_REGEX.test(lower) || BRET_NEW_TAB_REGEX.test(lower)) {
    return '空白网页不支持脚本录制';
  }
  if (!/^https?:\/\//i.test(url)) return '仅支持 http/https 的普通网页录制';
  return null;
}

function buildDefaultScriptName(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  return `网页录制-${stamp}`;
}

function hasTemplateToken(value: string): boolean {
  return /\$\{[^}]+\}/.test(value) || /\{\{[^}]+\}\}/.test(value);
}

function slugifyParameterName(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\u4e00-\u9fa5]+/g, '_')
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function buildDefaultMcpCommandName(scriptName: string): string {
  const normalized = slugifyParameterName(scriptName);
  return normalized || `script_${Date.now()}`;
}

function inferParameterNameFromAction(action: Record<string, unknown>, index: number): string {
  const selector = String(action.selector || '');
  const description = String(action.description || '');
  const text = String(action.text || '');
  const candidates = [
    selector.match(/\[name=["']?([^"'\\\]]+)/i)?.[1],
    selector.match(/\[id=["']?([^"'\\\]]+)/i)?.[1],
    selector.match(/#([a-zA-Z][\w-]*)/)?.[1],
    selector.match(/\[placeholder=["']?([^"'\\\]]+)/i)?.[1],
    description,
    text,
  ];

  for (const candidate of candidates) {
    const normalized = slugifyParameterName(String(candidate || ''));
    if (normalized && !['input', 'select', 'button'].includes(normalized)) {
      return normalized;
    }
  }

  return `${String(action.type || 'input')}_${index + 1}`;
}

function buildSuggestedSchemaFromVariables(variables: Record<string, string>) {
  const properties: Record<string, { type: string; description: string }> = {};

  Object.entries(variables).forEach(([name, defaultValue]) => {
    if (!name) return;
    properties[name] = {
      type: 'string',
      description: defaultValue
        ? `脚本变量 ${name}，默认值：${defaultValue}`
        : `脚本变量 ${name}`,
    };
  });

  return {
    type: 'object',
    properties,
  };
}

function getDuplicateMcpCommandNameMessage(commandName: string): string {
  return `检测到同名 MCP 工具命令「${commandName}」，本次仅保存脚本，不自动启用 MCP。你可以稍后在工具管理页修改命令名后再启用。`;
}

function prepareRecordingScriptPayload(input: {
  name: string;
  description: string;
  url: string;
  actions: Array<Record<string, unknown>>;
  downloadedFiles: Array<Record<string, unknown>>;
  tags: string[];
  enableMcp: boolean;
}) {
  const actions = input.actions.map((action) => ({ ...action }));
  const variables: Record<string, string> = {};
  const usedNames = new Set<string>();
  let autoCreatedCount = 0;

  actions.forEach((action, index) => {
    const type = String(action.type || '');
    const value = String(action.value || '').trim();
    if (!['input', 'select'].includes(type) || !value || hasTemplateToken(value)) {
      return;
    }

    const baseName = inferParameterNameFromAction(action, index);
    let candidate = slugifyParameterName(baseName) || `${type}_${index + 1}`;
    let counter = 2;
    while (usedNames.has(candidate)) {
      candidate = `${slugifyParameterName(baseName) || type}_${counter}`;
      counter += 1;
    }
    usedNames.add(candidate);
    variables[candidate] = value;
    action.value = `\${${candidate}}`;
    autoCreatedCount += 1;
  });

  return {
    name: input.name,
    description: input.description,
    url: input.url,
    actions,
    downloaded_files: input.downloadedFiles,
    tags: input.tags,
    variables,
    is_mcp_command: input.enableMcp,
    mcp_command_name: input.enableMcp ? buildDefaultMcpCommandName(input.name) : '',
    mcp_command_description: input.enableMcp ? input.description || `执行脚本：${input.name}` : '',
    mcp_input_schema: input.enableMcp ? buildSuggestedSchemaFromVariables(variables) : {},
    autoCreatedCount,
    parameterCount: Object.keys(variables).length,
  };
}

export const ScriptRecordingOverlay: React.FC<ScriptRecordingOverlayProps> = ({
  windowMetrics,
  hasOmniboxOverlay,
  entryRequestNonce = 0,
  suspended = false,
  onOverlayVisibleChange,
  onPanelBoundsChange,
}) => {
  const FLOAT_PANEL_WIDTH = 320;
  const FLOAT_PANEL_HEIGHT = 180;
  const CONTROL_PANEL_WIDTH = 340;
  const CONTROL_PANEL_HEIGHT = 760;
  const PANEL_RIGHT_GAP = 12;
  const PANEL_TOP_GAP = 105;

  const [scriptRecordLoading, setScriptRecordLoading] = useState(false);
  const [stoppingRecording, setStoppingRecording] = useState(false);
  const [recordingEntryVisible, setRecordingEntryVisible] = useState(false);
  const [recordingDraft, setRecordingDraft] = useState<RecordingDraft | null>(null);
  const [scriptName, setScriptName] = useState('');
  const [scriptDescription, setScriptDescription] = useState('');
  const [scriptTags, setScriptTags] = useState('');
  const [saveLoading, setSaveLoading] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [activeTabUrl, setActiveTabUrl] = useState('');
  const [browserStatus, setBrowserStatus] = useState<BrowserStatusResponse>({});
  const [recordingStatus, setRecordingStatus] = useState<RecordingStatusResponse>({});
  const [modeState, setModeState] = useState<RecorderModeState>(DEFAULT_MODE_STATE);
  const [previewState, setPreviewState] = useState<ExecutePreviewState>(DEFAULT_PREVIEW_STATE);
  const [controlPanelBounds, setControlPanelBounds] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const inPageStopHandledRef = useRef(false);
  const latestEntryRequestRef = useRef(0);
  const [backendBase, setBackendBase] = useState(getFallbackBackendBaseUrl());

  useEffect(() => {
    let disposed = false;
    getBackendBaseUrl()
      .then((baseUrl) => {
        if (!disposed) {
          setBackendBase(baseUrl);
        }
      })
      .catch((error) => {
        console.error('加载录制 backend 地址失败:', error);
      });

    return () => {
      disposed = true;
    };
  }, []);

  const requestApi = useCallback(
    async <T,>(path: string, options?: RequestInit): Promise<T> => {
      const headers: Record<string, string> = {};
      const token = await window.authAPI?.getToken?.();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      if (options?.body !== undefined) {
        headers['Content-Type'] = 'application/json';
      }

      const response = await fetch(`${backendBase}/api/v1${path}`, {
        ...options,
        headers: {
          ...headers,
          ...(options?.headers || {}),
        },
      });

      const raw = await response.text();
      let data: unknown = null;
      if (raw) {
        try {
          data = JSON.parse(raw);
        } catch {
          data = raw;
        }
      }

      if (!response.ok) {
        if (typeof data === 'string') {
          throw new Error(data || `请求失败 (${response.status})`);
        }
        const payload = data as Record<string, unknown> | null;
        throw new Error(
          (typeof payload?.error === 'string' && payload.error) ||
            (typeof payload?.message === 'string' && payload.message) ||
            `请求失败 (${response.status})`,
        );
      }
      return data as T;
    },
    [backendBase],
  );

  const listAllScripts = useCallback(async (): Promise<ScriptConflictCheckItem[]> => {
    const pageSize = 100;
    const firstPage = await requestApi<ScriptListResponse>(`/scripts?page=1&page_size=${pageSize}`);
    const initialScripts = Array.isArray(firstPage?.scripts) ? firstPage.scripts : [];
    const total = typeof firstPage?.total === 'number' && firstPage.total > 0 ? firstPage.total : initialScripts.length;

    if (initialScripts.length >= total) {
      return initialScripts;
    }

    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const remainingPages = Array.from({ length: totalPages - 1 }, (_, index) => index + 2);
    const remainingResults = await Promise.all(
      remainingPages.map(async (page) => {
        const response = await requestApi<ScriptListResponse>(`/scripts?page=${page}&page_size=${pageSize}`);
        return Array.isArray(response?.scripts) ? response.scripts : [];
      }),
    );

    return initialScripts.concat(...remainingResults);
  }, [requestApi]);

  const getPanelSize = useCallback((kind: 'float' | 'control') => {
    if (kind === 'float') {
      return { width: FLOAT_PANEL_WIDTH, height: FLOAT_PANEL_HEIGHT };
    }
    return { width: CONTROL_PANEL_WIDTH, height: CONTROL_PANEL_HEIGHT };
  }, []);

  const getViewportSize = useCallback(() => {
    return {
      width: Math.max(Math.round(windowMetrics.width || 0), Math.round(window.innerWidth || 0), 1),
      height: Math.max(Math.round(windowMetrics.height || 0), Math.round(window.innerHeight || 0), 1),
    };
  }, [windowMetrics.height, windowMetrics.width]);

  const clampPanelBounds = useCallback(
    (
      kind: 'float' | 'control',
      bounds: { x: number; y: number; width?: number; height?: number },
    ): { x: number; y: number; width: number; height: number } => {
      const viewport = getViewportSize();
      const panelSize = getPanelSize(kind);
      const width = Math.min(panelSize.width, viewport.width);
      const height = Math.min(panelSize.height, viewport.height);
      const maxX = Math.max(viewport.width - width, 0);
      const maxY = Math.max(viewport.height - height, 0);
      const x = Math.min(Math.max(Math.round(bounds.x || 0), 0), maxX);
      const y = Math.min(Math.max(Math.round(bounds.y || 0), 0), maxY);
      return { x, y, width, height };
    },
    [getPanelSize, getViewportSize],
  );

  const getPanelBounds = useCallback(
    (kind: 'float' | 'control') => {
      const viewport = getViewportSize();
      const panelSize = getPanelSize(kind);
      return clampPanelBounds(kind, {
        x: viewport.width - panelSize.width - PANEL_RIGHT_GAP,
        y: PANEL_TOP_GAP,
      });
    },
    [clampPanelBounds, getPanelSize, getViewportSize],
  );

  const getActiveTabUrl = useCallback(async (): Promise<string | null> => {
    return await new Promise<string | null>((resolve) => {
      let settled = false;
      const cleanup = window.shellEventAPI.onTabSync((payload: TabSyncPayload) => {
        if (settled) return;
        settled = true;
        cleanup();
        const activeTabId = typeof payload?.activeTabId === 'number' ? payload.activeTabId : null;
        const tabs = Array.isArray(payload?.tabs) ? payload.tabs : [];
        const active = tabs.find((tab) => tab && typeof tab.id === 'number' && tab.id === activeTabId);
        resolve(active && typeof active.url === 'string' ? active.url : null);
      });

      window.shellEventAPI.requestTabsSync();
      window.setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(null);
      }, 800);
    });
  }, []);

  const getToolsTabId = useCallback(async (): Promise<number | null> => {
    return await new Promise<number | null>((resolve) => {
      let settled = false;
      const cleanup = window.shellEventAPI.onTabSync((payload: TabSyncPayload) => {
        if (settled) return;
        settled = true;
        cleanup();
        const tabs = Array.isArray(payload?.tabs) ? payload.tabs : [];
        const toolsTab = tabs.find(
          (tab) => tab && typeof tab.id === 'number' && typeof tab.url === 'string' && tab.url.toLowerCase().startsWith('bret://tools'),
        );
        resolve(typeof toolsTab?.id === 'number' ? toolsTab.id : null);
      });

      window.shellEventAPI.requestTabsSync();
      window.setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(null);
      }, 800);
    });
  }, []);

  const closeSidebarIfOpen = useCallback(async () => {
    await new Promise<void>((resolve) => {
      let settled = false;
      const cleanup = window.shellEventAPI.onSidebarSet((payload: { open?: boolean }) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (payload?.open) {
          window.browserAPI?.toggleSidebar();
        }
        resolve();
      });

      window.shellEventAPI.requestSidebarState();
      window.setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      }, 500);
    });
  }, []);

  const clearRecordingState = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      try {
        const result = await window.recordingAPI?.clearState?.();
        if (!result?.ok && !silent) {
          throw new Error(result?.error || '清理录制状态失败');
        }
      } catch (error) {
        if (!silent) throw error;
      }
    },
    [],
  );

  const openSaveDialog = useCallback(
    (status: RecordingStatusResponse) => {
      const actions = Array.isArray(status.actions) ? status.actions : [];
      const downloadedFiles = Array.isArray(status.downloaded_files) ? status.downloaded_files : [];
      if (actions.length === 0) {
        void clearRecordingState({ silent: true });
        setRecordingEntryVisible(false);
        return;
      }

      setRecordingEntryVisible(false);
      setScriptName(buildDefaultScriptName());
      setScriptDescription('');
      setScriptTags('');
      setSaveError('');
      setRecordingDraft({
        actions,
        downloadedFiles,
        startUrl: typeof status.start_url === 'string' ? status.start_url : '',
      });
    },
    [clearRecordingState],
  );

  const applyOverlayModeState = useCallback((payload: any) => {
    if (!payload || typeof payload !== 'object') return;
    const directActionText = typeof payload.currentActionText === 'string' ? payload.currentActionText : '';
    const nestedActionText = typeof payload.currentAction?.text === 'string' ? payload.currentAction.text : '';
    const directActionTimestamp = typeof payload.currentActionTimestamp === 'number' ? payload.currentActionTimestamp : 0;
    const nestedActionTimestamp = payload.currentAction && typeof payload.currentAction.timestamp === 'number' ? payload.currentAction.timestamp : 0;
    setModeState({
      extractMode: Boolean(payload.extractMode),
      extractType: payload.extractType === 'html' || payload.extractType === 'attribute' ? payload.extractType : 'text',
      aiExtractMode: Boolean(payload.aiExtractMode),
      aiFormFillMode: Boolean(payload.aiFormFillMode),
      currentActionText: directActionText || nestedActionText,
      currentActionTimestamp: directActionTimestamp || nestedActionTimestamp,
    });
  }, []);

  const applyRuntimeSnapshot = useCallback(
    (snapshot: RecordingRuntimeSnapshot | null | undefined) => {
      if (!snapshot || typeof snapshot !== 'object') return;

      setActiveTabUrl(typeof snapshot.activeTabUrl === 'string' ? snapshot.activeTabUrl : '');
      setBrowserStatus(snapshot.browserStatus || {});

      const recStatus = snapshot.recordingStatus || {};
      setRecordingStatus(recStatus);

      if (recStatus?.in_page_stopped) {
        if (!inPageStopHandledRef.current) {
          inPageStopHandledRef.current = true;
          openSaveDialog(recStatus);
        }
      } else {
        inPageStopHandledRef.current = false;
      }

      if (recStatus?.is_recording) {
        applyOverlayModeState(snapshot.modeState || {});
      } else {
        setModeState(DEFAULT_MODE_STATE);
        setStoppingRecording(false);
      }
    },
    [applyOverlayModeState, openSaveDialog],
  );

  const requestRecordingSnapshot = useCallback(async () => {
    try {
      const snapshot = (await window.recordingAPI?.getState?.()) || (await window.browserAPI?.getRecordingStateSnapshot?.());
      applyRuntimeSnapshot(snapshot as RecordingRuntimeSnapshot | null);
    } catch {
      // 初次快照失败不应打断用户操作，等待下一次主进程推送即可。
    }
  }, [applyRuntimeSnapshot]);

  const handleOpenRecordingEntry = useCallback(() => {
    setRecordingEntryVisible(true);
    void requestRecordingSnapshot();
  }, [requestRecordingSnapshot]);

  useEffect(() => {
    if (!entryRequestNonce) return;
    if (entryRequestNonce === latestEntryRequestRef.current) return;
    if (suspended) return;
    latestEntryRequestRef.current = entryRequestNonce;
    handleOpenRecordingEntry();
  }, [entryRequestNonce, handleOpenRecordingEntry, suspended]);

  const handleStartScriptRecording = useCallback(async () => {
    if (scriptRecordLoading) return;
    setScriptRecordLoading(true);

    try {
      const activeUrl = await getActiveTabUrl();
      const blockedMessage = getRecordingBlockedMessage(activeUrl || '');
      if (blockedMessage) {
        window.alert(blockedMessage);
        return;
      }

      const runtime = await window.recordingAPI?.getState?.();
      const recordingInfo = (runtime?.recordingStatus || {}) as RecordingStatusResponse;
      if (recordingInfo?.in_page_stopped) {
        const stoppedActions = Array.isArray(recordingInfo.actions) ? recordingInfo.actions : [];
        if (stoppedActions.length === 0) {
          await clearRecordingState();
        } else {
          openSaveDialog(recordingInfo);
          return;
        }
      }

      if (recordingInfo?.is_recording) {
        setRecordingEntryVisible(false);
        window.browserAPI?.refreshRecordingState?.();
        await requestRecordingSnapshot();
        return;
      }

      await closeSidebarIfOpen();
      const result = await window.recordingAPI?.start?.();
      if (!result?.ok) {
        throw new Error(result?.error || '启动录制失败');
      }

      setRecordingEntryVisible(false);
      window.browserAPI?.refreshRecordingState?.();
      await requestRecordingSnapshot();
    } catch (error: any) {
      window.alert(error?.message || '启动录制失败，请稍后重试。');
    } finally {
      setScriptRecordLoading(false);
    }
  }, [
    clearRecordingState,
    closeSidebarIfOpen,
    getActiveTabUrl,
    openSaveDialog,
    requestRecordingSnapshot,
    scriptRecordLoading,
  ]);

  const handleStopRecordingByOverlay = useCallback(async () => {
    if (stoppingRecording) return;
    setRecordingEntryVisible(false);
    setStoppingRecording(true);
    try {
      const stopRes = await window.recordingAPI?.stop?.();
      if (!stopRes?.ok) {
        throw new Error(stopRes?.error || '结束录制失败');
      }
      openSaveDialog({
        actions: Array.isArray(stopRes.actions) ? stopRes.actions : [],
        downloaded_files: Array.isArray(stopRes.downloaded_files) ? stopRes.downloaded_files : [],
        start_url: typeof stopRes.start_url === 'string' ? stopRes.start_url : '',
      });
    } catch (error: any) {
      window.alert(error?.message || '结束录制失败，请稍后重试。');
    } finally {
      window.browserAPI?.refreshRecordingState?.();
      await requestRecordingSnapshot();
      setStoppingRecording(false);
    }
  }, [openSaveDialog, requestRecordingSnapshot, stoppingRecording]);

  const handleSelectExtractType = useCallback(
    async (type: 'text' | 'html' | 'attribute') => {
      const result = await window.recordingAPI?.setMode?.({
        extractMode: true,
        extractType: type,
      });
      if (!result?.ok) {
        window.alert(result?.error || '设置抓取模式失败');
        return;
      }
      if (result.modeState) applyOverlayModeState(result.modeState);
    },
    [applyOverlayModeState],
  );

  const handleToggleExtractMode = useCallback(
    async (enabled: boolean) => {
      const result = await window.recordingAPI?.setMode?.({
        extractMode: enabled,
      });
      if (!result?.ok) {
        window.alert(result?.error || '切换抓取模式失败');
        return;
      }
      if (result.modeState) applyOverlayModeState(result.modeState);
    },
    [applyOverlayModeState],
  );

  const handleToggleAIExtractMode = useCallback(
    async (enabled: boolean) => {
      const result = await window.recordingAPI?.setMode?.({
        aiExtractMode: enabled,
      });
      if (!result?.ok) {
        window.alert(result?.error || '切换 AI 提取模式失败');
        return;
      }
      if (result.modeState) applyOverlayModeState(result.modeState);
    },
    [applyOverlayModeState],
  );

  const handleToggleAIFormFillMode = useCallback(
    async (enabled: boolean) => {
      const result = await window.recordingAPI?.setMode?.({
        aiFormFillMode: enabled,
      });
      if (!result?.ok) {
        window.alert(result?.error || '切换 AI 填表模式失败');
        return;
      }
      if (result.modeState) applyOverlayModeState(result.modeState);
    },
    [applyOverlayModeState],
  );

  const handleDeleteAction = useCallback(
    async (index: number) => {
      const actions = Array.isArray(recordingStatus.actions) ? recordingStatus.actions : [];
      const action = actions[index] as RecorderActionItem | undefined;
      const actionType = typeof action?.type === 'string' ? action.type : 'unknown';
      const confirmText = `确认删除步骤 #${index + 1} ${actionType} 吗？`;
      if (!window.confirm(confirmText)) return;

      const result = await window.recordingAPI?.deleteActionAt?.(index);
      if (!result?.ok) {
        window.alert(result?.error || '删除失败');
        return;
      }

      setRecordingStatus((prev) => {
        const nextActions = Array.isArray(prev.actions) ? [...prev.actions] : [];
        nextActions.splice(index, 1);
        return {
          ...prev,
          actions: nextActions,
        };
      });
    },
    [recordingStatus.actions],
  );

  const handlePreviewExecuteJS = useCallback(
    async (index: number) => {
      setPreviewState({
        visible: true,
        loading: true,
        error: '',
        actionIndex: index,
        action: null,
        result: null,
      });

      const response = await window.recordingAPI?.previewExecuteJSAt?.(index);
      if (!response?.ok) {
        setPreviewState((prev) => ({
          ...prev,
          loading: false,
          error: response?.error || '执行失败',
        }));
        return;
      }

      setPreviewState((prev) => ({
        ...prev,
        loading: false,
        error: '',
        action: (response.action as RecorderActionItem | null) || null,
        result: response.result,
      }));
    },
    [],
  );

  const closeRecordingDialog = useCallback(() => {
    setRecordingDraft(null);
    setRecordingEntryVisible(false);
    setSaveError('');
    setSaveLoading(false);
  }, []);

  const handleDiscardRecording = useCallback(async () => {
    if (!recordingDraft) return;
    if (!window.confirm('确认放弃本次录制结果吗？')) return;
    setSaveLoading(true);
    setSaveError('');
    try {
      await clearRecordingState();
      closeRecordingDialog();
      window.browserAPI?.refreshRecordingState?.();
      await requestRecordingSnapshot();
    } catch (error: any) {
      setSaveError(error?.message || '清理录制状态失败，请重试。');
    } finally {
      setSaveLoading(false);
    }
  }, [clearRecordingState, closeRecordingDialog, recordingDraft, requestRecordingSnapshot]);

  const handleSaveRecording = useCallback(async () => {
    if (!recordingDraft) return;
    const name = scriptName.trim();
    if (!name) {
      setSaveError('请填写脚本名称。');
      return;
    }
    if (recordingDraft.actions.length === 0) {
      setSaveError('当前没有可保存的录制步骤。');
      return;
    }

    setSaveLoading(true);
    setSaveError('');
    try {
      const tags = scriptTags
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
      const startUrl = recordingDraft.startUrl.trim();
      const saveUrl = startUrl || '';
      if (!saveUrl || !/^https?:\/\//i.test(saveUrl)) {
        setSaveError('录制起始地址无效，无法保存脚本。');
        return;
      }
      const mcpCommandName = buildDefaultMcpCommandName(name);
      const existingScripts = await listAllScripts();
      const hasNameConflict = existingScripts.some((script) => {
        return Boolean(script?.is_mcp_command) && String(script?.mcp_command_name || '') === mcpCommandName;
      });
      const preparedPayload = prepareRecordingScriptPayload({
        name,
        description: scriptDescription.trim(),
        url: saveUrl,
        actions: recordingDraft.actions,
        tags,
        downloadedFiles: recordingDraft.downloadedFiles,
        enableMcp: !hasNameConflict,
      });

      await requestApi<{ script?: { id?: string } }>('/scripts', {
        method: 'POST',
        body: JSON.stringify(preparedPayload),
      });

      await clearRecordingState();
      closeRecordingDialog();

      const toolsTabId = await getToolsTabId();
      if (typeof toolsTabId === 'number') {
        window.browserAPI?.switchTab(toolsTabId);
      } else {
        window.browserAPI?.createTab('bret://tools');
      }
      const successMessage = hasNameConflict
        ? `脚本保存成功，${getDuplicateMcpCommandNameMessage(mcpCommandName)}已跳转到工具管理页。`
        : `脚本保存成功，已自动启用 MCP${preparedPayload.parameterCount > 0 ? `，并生成 ${preparedPayload.parameterCount} 个可调用参数` : ''}，已跳转到工具管理页。`;
      window.alert(successMessage);
      window.browserAPI?.refreshRecordingState?.();
      await requestRecordingSnapshot();
    } catch (error: any) {
      setSaveError(error?.message || '保存脚本失败，请重试。');
    } finally {
      setSaveLoading(false);
    }
  }, [
    clearRecordingState,
    closeRecordingDialog,
    getToolsTabId,
    listAllScripts,
    recordingDraft,
    requestApi,
    requestRecordingSnapshot,
    scriptDescription,
    scriptName,
    scriptTags,
  ]);

  useEffect(() => {
    const removeRecordingState = window.shellEventAPI.onRecordingState((snapshot: RecordingRuntimeSnapshot | null) => {
      applyRuntimeSnapshot(snapshot);
    });
    void requestRecordingSnapshot();
    window.browserAPI?.refreshRecordingState?.();

    return () => {
      removeRecordingState();
    };
  }, [applyRuntimeSnapshot, requestRecordingSnapshot]);

  const recordingActions = useMemo<RecorderActionItem[]>(() => {
    return Array.isArray(recordingStatus.actions) ? (recordingStatus.actions as RecorderActionItem[]) : [];
  }, [recordingStatus.actions]);

  const isRecording = Boolean(recordingStatus.is_recording);
  const engine = (browserStatus.engine || '').toLowerCase();
  const blockedReason = getRecordingBlockedMessage(activeTabUrl || '');
  const showFloatPanel =
    !suspended &&
    recordingEntryVisible &&
    !isRecording &&
    !recordingDraft &&
    !previewState.visible &&
    !hasOmniboxOverlay &&
    (!engine || engine === 'electron');
  const showRecorderPanel = !suspended && isRecording && !recordingDraft && !previewState.visible && !hasOmniboxOverlay;
  const showSaveDialog = !suspended && Boolean(recordingDraft);
  const showPreviewDialog = !suspended && previewState.visible;
  const activePanelKind = useMemo<RecordingOverlayPanelKind>(() => {
    if (showSaveDialog) return 'save-dialog';
    if (showPreviewDialog) return 'preview-dialog';
    if (showRecorderPanel) return 'control';
    if (showFloatPanel) return 'float';
    return 'none';
  }, [showFloatPanel, showPreviewDialog, showRecorderPanel, showSaveDialog]);
  const recorderOverlayVisible = activePanelKind !== 'none';

  useEffect(() => {
    onOverlayVisibleChange?.(recorderOverlayVisible);
  }, [onOverlayVisibleChange, recorderOverlayVisible]);

  useEffect(() => {
    if (!isRecording) return;
    setRecordingEntryVisible(false);
  }, [isRecording]);

  useEffect(() => {
    if (!showRecorderPanel) {
      setControlPanelBounds(null);
      return;
    }
    setControlPanelBounds((prev) => clampPanelBounds('control', prev || getPanelBounds('control')));
  }, [clampPanelBounds, getPanelBounds, showRecorderPanel]);

  useEffect(() => {
    if (!showFloatPanel) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setRecordingEntryVisible(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showFloatPanel]);

  useEffect(() => {
    const viewport = getViewportSize();

    switch (activePanelKind) {
      case 'save-dialog':
      case 'preview-dialog':
        onPanelBoundsChange?.({
          x: 0,
          y: 0,
          width: viewport.width,
          height: viewport.height,
        });
        return;
      case 'float':
        onPanelBoundsChange?.(getPanelBounds('float'));
        return;
      case 'control':
        onPanelBoundsChange?.(controlPanelBounds || getPanelBounds('control'));
        return;
      default:
        onPanelBoundsChange?.(null);
    }
  }, [
    activePanelKind,
    controlPanelBounds,
    getPanelBounds,
    getViewportSize,
    onPanelBoundsChange,
  ]);

  const handleMoveRecorderPanel = useCallback(
    (deltaX: number, deltaY: number) => {
      if (!deltaX && !deltaY) return;
      setControlPanelBounds((prev) => {
        const current = prev || getPanelBounds('control');
        return clampPanelBounds('control', {
          ...current,
          x: current.x + deltaX,
          y: current.y + deltaY,
        });
      });
    },
    [clampPanelBounds, getPanelBounds],
  );

  useEffect(() => {
    return () => {
      onOverlayVisibleChange?.(false);
      onPanelBoundsChange?.(null);
    };
  }, [onOverlayVisibleChange, onPanelBoundsChange]);

  return (
    <>
      {activePanelKind === 'float' && (
        <RecorderFloatPanel
          loading={scriptRecordLoading}
          blockedReason={blockedReason}
          position={{ x: 0, y: 0 }}
          onStart={handleStartScriptRecording}
          onClose={() => setRecordingEntryVisible(false)}
        />
      )}

      {activePanelKind === 'control' && (
        <RecorderControlPanel
          actions={recordingActions}
          modeState={modeState}
          stopping={stoppingRecording}
          position={{ x: 0, y: 0 }}
          movable
          onMoveBy={handleMoveRecorderPanel}
          onSelectExtractType={handleSelectExtractType}
          onToggleExtractMode={handleToggleExtractMode}
          onToggleAIExtractMode={handleToggleAIExtractMode}
          onToggleAIFormFillMode={handleToggleAIFormFillMode}
          onPreviewExecuteJS={handlePreviewExecuteJS}
          onDeleteAction={handleDeleteAction}
          onStop={handleStopRecordingByOverlay}
        />
      )}

      {activePanelKind === 'preview-dialog' && (
        <ExecuteResultDialog
          state={previewState}
          onClose={() => {
            setPreviewState(DEFAULT_PREVIEW_STATE);
          }}
        />
      )}

      {activePanelKind === 'save-dialog' && recordingDraft && (
        <ScriptRecordingSaveDialog
          draft={recordingDraft}
          scriptName={scriptName}
          scriptDescription={scriptDescription}
          scriptTags={scriptTags}
          saveLoading={saveLoading}
          saveError={saveError}
          onScriptNameChange={setScriptName}
          onScriptDescriptionChange={setScriptDescription}
          onScriptTagsChange={setScriptTags}
          onDiscard={handleDiscardRecording}
          onSave={handleSaveRecording}
        />
      )}
    </>
  );
};
