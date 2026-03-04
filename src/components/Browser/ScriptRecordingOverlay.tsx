import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { defaultAgentConfig } from '@/config';
import { UserMenuOverlay } from './UserMenuOverlay';
import type { UserMenuPayload } from './omniboxTypes';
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
  userMenu: UserMenuPayload | null;
  windowMetrics: { width: number; height: number };
  hasOmniboxOverlay: boolean;
  onCloseUserMenu: () => void;
  onDialogVisibleChange?: (visible: boolean) => void;
};

type RecorderPanelBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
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

export const ScriptRecordingOverlay: React.FC<ScriptRecordingOverlayProps> = ({
  userMenu,
  windowMetrics,
  hasOmniboxOverlay,
  onCloseUserMenu,
  onDialogVisibleChange,
}) => {
  const RECORDING_PANEL_OVERLAY_WIDTH = 420;
  const RECORDING_PANEL_OVERLAY_HEIGHT = 760;
  const RECORDING_PANEL_OVERLAY_RIGHT_GAP = 8;
  const RECORDING_PANEL_OVERLAY_TOP_GAP = 8;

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
  const inPageStopHandledRef = useRef(false);
  const recordingPanelBoundsRef = useRef<RecorderPanelBounds | null>(null);
  const backendBase = useMemo(() => defaultAgentConfig.baseUrl.replace(/\/+$/, ''), []);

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

  const ensureRecordingFullscreenOverlay = useCallback(() => {
    const width = Math.max(Math.round(windowMetrics.width || window.innerWidth || 0), 1);
    const height = Math.max(Math.round(windowMetrics.height || window.innerHeight || 0), 1);
    window.browserAPI?.setOverlayBounds({ x: 0, y: 0, width, height });
    window.browserAPI?.setOverlayInteractive(true);
  }, [windowMetrics.height, windowMetrics.width]);

  const normalizeRecordingPanelBounds = useCallback(
    (input?: Partial<RecorderPanelBounds> | null): RecorderPanelBounds => {
      const viewportWidth = Math.max(Math.round(windowMetrics.width || window.innerWidth || 0), 1);
      const viewportHeight = Math.max(Math.round(windowMetrics.height || window.innerHeight || 0), 1);
      const width = Math.min(RECORDING_PANEL_OVERLAY_WIDTH, viewportWidth);
      const height = Math.min(RECORDING_PANEL_OVERLAY_HEIGHT, viewportHeight);

      const maxX = Math.max(viewportWidth - width, 0);
      const maxY = Math.max(viewportHeight - height, 0);
      const fallbackX = Math.max(viewportWidth - width - RECORDING_PANEL_OVERLAY_RIGHT_GAP, 0);
      const fallbackY = Math.min(RECORDING_PANEL_OVERLAY_TOP_GAP, maxY);
      const rawX = typeof input?.x === 'number' ? Math.round(input.x) : fallbackX;
      const rawY = typeof input?.y === 'number' ? Math.round(input.y) : fallbackY;

      return {
        x: Math.min(Math.max(rawX, 0), maxX),
        y: Math.min(Math.max(rawY, 0), maxY),
        width,
        height,
      };
    },
    [windowMetrics.height, windowMetrics.width],
  );

  const applyRecordingPanelBounds = useCallback(
    (input?: Partial<RecorderPanelBounds> | null): RecorderPanelBounds => {
      const next = normalizeRecordingPanelBounds(input);
      recordingPanelBoundsRef.current = next;
      window.browserAPI?.setOverlayBounds(next);
      window.browserAPI?.setOverlayInteractive(true);
      return next;
    },
    [normalizeRecordingPanelBounds],
  );

  const ensureRecordingPanelOverlayVisible = useCallback(() => {
    applyRecordingPanelBounds(recordingPanelBoundsRef.current);
  }, [applyRecordingPanelBounds]);

  const handleMoveRecordingPanel = useCallback(
    (deltaX: number, deltaY: number) => {
      if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return;
      const roundedX = Math.round(deltaX);
      const roundedY = Math.round(deltaY);
      if (roundedX === 0 && roundedY === 0) return;

      const current = recordingPanelBoundsRef.current || normalizeRecordingPanelBounds(null);
      applyRecordingPanelBounds({
        x: current.x + roundedX,
        y: current.y + roundedY,
      });
    },
    [applyRecordingPanelBounds, normalizeRecordingPanelBounds],
  );

  const getActiveTabUrl = useCallback(async (): Promise<string | null> => {
    return await new Promise<string | null>((resolve) => {
      let settled = false;
      const cleanup = window.ipcRenderer.on('tab:sync', (_event, payload: TabSyncPayload) => {
        if (settled) return;
        settled = true;
        cleanup();
        const activeTabId = typeof payload?.activeTabId === 'number' ? payload.activeTabId : null;
        const tabs = Array.isArray(payload?.tabs) ? payload.tabs : [];
        const active = tabs.find((tab) => tab && typeof tab.id === 'number' && tab.id === activeTabId);
        resolve(active && typeof active.url === 'string' ? active.url : null);
      });

      window.ipcRenderer.send('shell:tabs:sync:request');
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
      const cleanup = window.ipcRenderer.on('tab:sync', (_event, payload: TabSyncPayload) => {
        if (settled) return;
        settled = true;
        cleanup();
        const tabs = Array.isArray(payload?.tabs) ? payload.tabs : [];
        const toolsTab = tabs.find(
          (tab) => tab && typeof tab.id === 'number' && typeof tab.url === 'string' && tab.url.toLowerCase().startsWith('bret://tools'),
        );
        resolve(typeof toolsTab?.id === 'number' ? toolsTab.id : null);
      });

      window.ipcRenderer.send('shell:tabs:sync:request');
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
      const cleanup = window.ipcRenderer.on('sidebar:set', (_event, payload: { open?: boolean }) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (payload?.open) {
          window.ipcRenderer.send('shell:sidebar:toggle');
        }
        resolve();
      });

      window.ipcRenderer.send('shell:sidebar:state:request');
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
      ensureRecordingFullscreenOverlay();
    },
    [clearRecordingState, ensureRecordingFullscreenOverlay],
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
    ensureRecordingPanelOverlayVisible();
    void requestRecordingSnapshot();
  }, [ensureRecordingPanelOverlayVisible, requestRecordingSnapshot]);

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

      await requestApi<{ script?: { id?: string } }>('/scripts', {
        method: 'POST',
        body: JSON.stringify({
          name,
          description: scriptDescription.trim(),
          url: saveUrl,
          actions: recordingDraft.actions,
          downloaded_files: recordingDraft.downloadedFiles,
          tags,
        }),
      });

      await clearRecordingState();
      closeRecordingDialog();

      const toolsTabId = await getToolsTabId();
      if (typeof toolsTabId === 'number') {
        window.browserAPI?.switchTab(toolsTabId);
      } else {
        window.browserAPI?.createTab('bret://tools');
      }
      window.alert('脚本保存成功，已跳转到工具管理页。');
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
    recordingDraft,
    requestApi,
    requestRecordingSnapshot,
    scriptDescription,
    scriptName,
    scriptTags,
  ]);

  useEffect(() => {
    const removeRecordingState = window.ipcRenderer.on('overlay:recording:state', (_event, snapshot: RecordingRuntimeSnapshot) => {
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
  const blockedMessage = getRecordingBlockedMessage(activeTabUrl || '');
  const showFloatPanel =
    recordingEntryVisible &&
    !isRecording &&
    !recordingDraft &&
    !previewState.visible &&
    !userMenu &&
    !hasOmniboxOverlay &&
    (!engine || engine === 'electron') &&
    !blockedMessage;
  const showRecorderPanel = isRecording && !recordingDraft && !previewState.visible && !userMenu && !hasOmniboxOverlay;
  const recorderOverlayVisible = showFloatPanel || showRecorderPanel || Boolean(recordingDraft) || previewState.visible;
  const recorderPanelOnlyVisible = (showFloatPanel || showRecorderPanel) && !recordingDraft && !previewState.visible;

  useEffect(() => {
    onDialogVisibleChange?.(recorderOverlayVisible);
  }, [onDialogVisibleChange, recorderOverlayVisible]);

  useEffect(() => {
    if (!isRecording) return;
    setRecordingEntryVisible(false);
  }, [isRecording]);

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
    if (previewState.visible || recordingDraft) {
      ensureRecordingFullscreenOverlay();
      return;
    }

    if (recorderPanelOnlyVisible) {
      applyRecordingPanelBounds(recordingPanelBoundsRef.current);
      return;
    }

    if (!hasOmniboxOverlay && !userMenu) {
      window.browserAPI?.setOverlayBounds(null);
      window.browserAPI?.setOverlayInteractive(false);
    }
  }, [
    ensureRecordingFullscreenOverlay,
    applyRecordingPanelBounds,
    hasOmniboxOverlay,
    previewState.visible,
    recorderPanelOnlyVisible,
    recordingDraft,
    userMenu,
  ]);

  useEffect(() => {
    return () => {
      onDialogVisibleChange?.(false);
    };
  }, [onDialogVisibleChange]);

  return (
    <>
      {userMenu && (
        <UserMenuOverlay
          payload={userMenu}
          onClose={onCloseUserMenu}
          onScriptRecordEntry={handleOpenRecordingEntry}
          scriptRecordLoading={scriptRecordLoading}
        />
      )}

      {showFloatPanel && (
        <RecorderFloatPanel
          loading={scriptRecordLoading}
          onStart={handleStartScriptRecording}
          onClose={() => setRecordingEntryVisible(false)}
        />
      )}

      {showRecorderPanel && (
        <RecorderControlPanel
          actions={recordingActions}
          modeState={modeState}
          stopping={stoppingRecording}
          onMoveBy={handleMoveRecordingPanel}
          onSelectExtractType={handleSelectExtractType}
          onToggleExtractMode={handleToggleExtractMode}
          onToggleAIExtractMode={handleToggleAIExtractMode}
          onToggleAIFormFillMode={handleToggleAIFormFillMode}
          onPreviewExecuteJS={handlePreviewExecuteJS}
          onDeleteAction={handleDeleteAction}
          onStop={handleStopRecordingByOverlay}
        />
      )}

      <ExecuteResultDialog
        state={previewState}
        onClose={() => {
          setPreviewState(DEFAULT_PREVIEW_STATE);
        }}
      />

      {recordingDraft && (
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
