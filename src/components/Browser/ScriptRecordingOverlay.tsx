import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { defaultAgentConfig } from '@/config';
import { UserMenuOverlay } from './UserMenuOverlay';
import type { UserMenuPayload } from './omniboxTypes';
import { RecordingDraft, ScriptRecordingSaveDialog } from './ScriptRecordingSaveDialog';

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

type ScriptRecordingOverlayProps = {
  userMenu: UserMenuPayload | null;
  windowMetrics: { width: number; height: number };
  hasOmniboxOverlay: boolean;
  onCloseUserMenu: () => void;
  onDialogVisibleChange?: (visible: boolean) => void;
};

const NEW_TAB_PAGE_REGEX = /\/new-tab\.html(?:$|[?#])/i;
const BRET_NEW_TAB_REGEX = /^bret:\/\/newtab(?:$|[/?#])/i;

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
  const [scriptRecordLoading, setScriptRecordLoading] = useState(false);
  const [recordingDraft, setRecordingDraft] = useState<RecordingDraft | null>(null);
  const [scriptName, setScriptName] = useState('');
  const [scriptDescription, setScriptDescription] = useState('');
  const [scriptTags, setScriptTags] = useState('');
  const [saveLoading, setSaveLoading] = useState(false);
  const [saveError, setSaveError] = useState('');
  const pollingRef = useRef<number | null>(null);
  const pollingBusyRef = useRef(false);
  const backendBase = useMemo(() => defaultAgentConfig.baseUrl.replace(/\/+$/, ''), []);

  const clearPolling = useCallback(() => {
    if (pollingRef.current !== null) {
      window.clearInterval(pollingRef.current);
      pollingRef.current = null;
    }
    pollingBusyRef.current = false;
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

  const ensureRecordingOverlayVisible = useCallback(() => {
    const width = Math.max(Math.round(windowMetrics.width || window.innerWidth || 0), 1);
    const height = Math.max(Math.round(windowMetrics.height || window.innerHeight || 0), 1);
    window.browserAPI?.setOverlayBounds({ x: 0, y: 0, width, height });
    window.browserAPI?.setOverlayInteractive(true);
  }, [windowMetrics.height, windowMetrics.width]);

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

  const closeRecordingDialog = useCallback(() => {
    setRecordingDraft(null);
    setSaveError('');
    setSaveLoading(false);
    onDialogVisibleChange?.(false);
    if (!hasOmniboxOverlay && !userMenu) {
      window.browserAPI?.setOverlayBounds(null);
      window.browserAPI?.setOverlayInteractive(false);
    }
  }, [hasOmniboxOverlay, onDialogVisibleChange, userMenu]);

  const clearRecordingState = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      try {
        await requestApi<{ success?: boolean }>('/browser/record/clear-state', { method: 'POST' });
      } catch (error) {
        if (!silent) throw error;
      }
    },
    [requestApi],
  );

  const openSaveDialog = useCallback(
    (status: RecordingStatusResponse) => {
      const actions = Array.isArray(status.actions) ? status.actions : [];
      const downloadedFiles = Array.isArray(status.downloaded_files) ? status.downloaded_files : [];
      if (actions.length === 0) {
        void clearRecordingState({ silent: true });
        return;
      }

      setScriptName(buildDefaultScriptName());
      setScriptDescription('');
      setScriptTags('');
      setSaveError('');
      setRecordingDraft({
        actions,
        downloadedFiles,
        startUrl: typeof status.start_url === 'string' ? status.start_url : '',
      });
      onDialogVisibleChange?.(true);
      ensureRecordingOverlayVisible();
    },
    [clearRecordingState, ensureRecordingOverlayVisible, onDialogVisibleChange],
  );

  const startPollingRecordingStatus = useCallback(() => {
    clearPolling();
    pollingRef.current = window.setInterval(async () => {
      if (pollingBusyRef.current) return;
      pollingBusyRef.current = true;
      try {
        const status = await requestApi<RecordingStatusResponse>('/browser/record/status', { method: 'GET' });
        if (status?.in_page_stopped) {
          clearPolling();
          openSaveDialog(status);
        }
      } catch {
        // 录制轮询失败时静默重试，避免打断用户操作
      } finally {
        pollingBusyRef.current = false;
      }
    }, 1000);
  }, [clearPolling, openSaveDialog, requestApi]);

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

      const token = await window.authAPI?.getToken?.();
      await window.agentAPI?.ensureBackendBridge?.(token ?? null);

      let browserStatus = await requestApi<BrowserStatusResponse>('/browser/status', { method: 'GET' });
      const engine = (browserStatus.engine || '').toLowerCase();
      if (engine && engine !== 'electron') {
        window.alert('当前后端未启用 Electron 引擎，无法在当前标签页录制。');
        return;
      }
      if (!browserStatus.is_running) {
        await requestApi<{ message?: string }>('/browser/start', { method: 'POST' });
        browserStatus = await requestApi<BrowserStatusResponse>('/browser/status', { method: 'GET' });
        if ((browserStatus.engine || '').toLowerCase() && (browserStatus.engine || '').toLowerCase() !== 'electron') {
          window.alert('当前后端未启用 Electron 引擎，无法在当前标签页录制。');
          return;
        }
      }

      const recordingStatus = await requestApi<RecordingStatusResponse>('/browser/record/status', { method: 'GET' });
      if (recordingStatus?.in_page_stopped) {
        const stoppedActions = Array.isArray(recordingStatus.actions) ? recordingStatus.actions : [];
        if (stoppedActions.length === 0) {
          await clearRecordingState();
        } else {
          openSaveDialog(recordingStatus);
          return;
        }
      }
      if (recordingStatus?.is_recording) {
        startPollingRecordingStatus();
        window.alert('当前已有录制任务进行中，请先在网页浮窗结束录制。');
        return;
      }

      await closeSidebarIfOpen();
      await requestApi<{ message?: string }>('/browser/record/start', {
        method: 'POST',
        body: JSON.stringify({ instance_id: '' }),
      });

      startPollingRecordingStatus();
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
    requestApi,
    scriptRecordLoading,
    startPollingRecordingStatus,
  ]);

  const handleDiscardRecording = useCallback(async () => {
    if (!recordingDraft) return;
    if (!window.confirm('确认放弃本次录制结果吗？')) return;
    setSaveLoading(true);
    setSaveError('');
    try {
      await requestApi<{ success?: boolean }>('/browser/record/clear-state', { method: 'POST' });
      closeRecordingDialog();
    } catch (error: any) {
      setSaveError(error?.message || '清理录制状态失败，请重试。');
    } finally {
      setSaveLoading(false);
    }
  }, [closeRecordingDialog, recordingDraft, requestApi]);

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
      await requestApi<{ success?: boolean }>('/browser/record/clear-state', { method: 'POST' });
      closeRecordingDialog();
      const toolsTabId = await getToolsTabId();
      if (typeof toolsTabId === 'number') {
        window.browserAPI?.switchTab(toolsTabId);
      } else {
        window.browserAPI?.createTab('bret://tools');
      }
      window.alert('脚本保存成功，已跳转到工具管理页。');
    } catch (error: any) {
      setSaveError(error?.message || '保存脚本失败，请重试。');
    } finally {
      setSaveLoading(false);
    }
  }, [closeRecordingDialog, getToolsTabId, recordingDraft, requestApi, scriptDescription, scriptName, scriptTags]);

  useEffect(() => {
    return () => {
      clearPolling();
      onDialogVisibleChange?.(false);
    };
  }, [clearPolling, onDialogVisibleChange]);

  return (
    <>
      {userMenu && (
        <UserMenuOverlay
          payload={userMenu}
          onClose={onCloseUserMenu}
          onScriptRecordEntry={handleStartScriptRecording}
          scriptRecordLoading={scriptRecordLoading}
        />
      )}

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
