import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { OmniboxOverlayPayload, UserMenuPayload } from '@/components/Browser/omniboxTypes';
import { OmniboxOverlay, resolveOmniboxOverlayBounds } from '@/components/Browser/OmniboxOverlay';
import { ScriptRecordingOverlay } from '@/components/Browser/ScriptRecordingOverlay';
import {
  getDefaultScriptRunPosition,
  resolveScriptRunOverlayBounds,
  ScriptRunOverlayPanel,
  type ScriptRunOverlaySnapshot,
} from '@/components/Browser/ScriptRunOverlayPanel';
import { resolveUserMenuBounds, UserMenuOverlay } from '@/components/Browser/UserMenuOverlay';

export const OverlayViewApp: React.FC = () => {
  const SCRIPT_RUN_PANEL_SHOW_DELAY_MS = 350;
  const [omnibox, setOmnibox] = useState<OmniboxOverlayPayload | null>(null);
  const [userMenu, setUserMenu] = useState<UserMenuPayload | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [recordingOverlayVisible, setRecordingOverlayVisible] = useState(false);
  const [scriptPanelBounds, setScriptPanelBounds] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [scriptEntryRequestNonce, setScriptEntryRequestNonce] = useState(0);
  const [scriptRunOverlay, setScriptRunOverlay] = useState<ScriptRunOverlaySnapshot | null>(null);
  const [scriptRunPosition, setScriptRunPosition] = useState<{ x: number; y: number } | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const showDelayTimerRef = useRef<number | null>(null);
  const pendingScriptRunRef = useRef<ScriptRunOverlaySnapshot | null>(null);
  const activeRunIdRef = useRef<string | null>(null);
  const dismissedRunIdRef = useRef<string | null>(null);
  const scriptGroupActiveRef = useRef(false);
  const [windowMetrics, setWindowMetrics] = useState<{ width: number; height: number }>({
    width: Math.max(window.innerWidth || 0, 1),
    height: Math.max(window.innerHeight || 0, 1),
  });

  const clearScriptRunHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const clearScriptRunShowDelayTimer = useCallback(() => {
    if (showDelayTimerRef.current) {
      window.clearTimeout(showDelayTimerRef.current);
      showDelayTimerRef.current = null;
    }
  }, []);

  const clearPendingScriptRun = useCallback(() => {
    clearScriptRunShowDelayTimer();
    pendingScriptRunRef.current = null;
  }, [clearScriptRunShowDelayTimer]);

  const closeSidebarForScriptRun = useCallback(async () => {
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

  const applyScriptRunOverlay = useCallback((payload: ScriptRunOverlaySnapshot) => {
    activeRunIdRef.current = payload.runId;
    setScriptRunOverlay(payload);
    if (payload.status === 'running') {
      clearScriptRunHideTimer();
      return;
    }
    clearScriptRunHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      dismissedRunIdRef.current = null;
      activeRunIdRef.current = null;
      setScriptRunOverlay(null);
    }, 5000);
  }, [clearScriptRunHideTimer]);

  const hideAndResetScriptRunOverlay = useCallback((dismissRunId?: string) => {
    clearPendingScriptRun();
    clearScriptRunHideTimer();
    if (dismissRunId) {
      dismissedRunIdRef.current = dismissRunId;
    }
    activeRunIdRef.current = null;
    setScriptRunOverlay(null);
  }, [clearPendingScriptRun, clearScriptRunHideTimer]);

  useEffect(() => {
    const removeOmniboxShow = window.ipcRenderer.on('overlay:omnibox:show', (_event, payload: OmniboxOverlayPayload) => {
      if (scriptGroupActiveRef.current) return;
      setOmnibox(payload);
      setUserMenu(null);
    });
    const removeOmniboxUpdate = window.ipcRenderer.on(
      'overlay:omnibox:update',
      (_event, payload: OmniboxOverlayPayload) => {
        if (scriptGroupActiveRef.current) return;
        setOmnibox(payload);
        setUserMenu(null);
      },
    );
    const removeOmniboxHide = window.ipcRenderer.on('overlay:omnibox:hide', () => {
      setOmnibox(null);
      setHoverIndex(null);
    });
    const removeUserMenuShow = window.ipcRenderer.on('overlay:usermenu:show', (_event, payload: UserMenuPayload) => {
      if (scriptGroupActiveRef.current) return;
      // 用户菜单显示时仅清理 overlay 内部的 omnibox 状态，避免 request-close 回流把菜单边界清空。
      setOmnibox(null);
      setHoverIndex(null);
      setUserMenu(payload);
    });
    const removeUserMenuHide = window.ipcRenderer.on('overlay:usermenu:hide', () => {
      setUserMenu(null);
    });
    const removeScriptRunState = window.ipcRenderer.on('overlay:script-run:state', (_event, payload: ScriptRunOverlaySnapshot | null) => {
      if (!payload || payload.visible === false) {
        clearPendingScriptRun();
        clearScriptRunHideTimer();
        dismissedRunIdRef.current = null;
        activeRunIdRef.current = null;
        setScriptRunOverlay(null);
        return;
      }
      if (dismissedRunIdRef.current && payload.runId === dismissedRunIdRef.current) {
        return;
      }
      if (dismissedRunIdRef.current && payload.runId !== dismissedRunIdRef.current) {
        dismissedRunIdRef.current = null;
      }

      const activeRunId = activeRunIdRef.current;
      const pendingRunId = pendingScriptRunRef.current?.runId || null;
      const isNewRunningStart = payload.status === 'running' && !activeRunId && !pendingRunId;

      if (isNewRunningStart) {
        pendingScriptRunRef.current = payload;
        clearScriptRunShowDelayTimer();
        showDelayTimerRef.current = window.setTimeout(() => {
          showDelayTimerRef.current = null;
          const pending = pendingScriptRunRef.current;
          pendingScriptRunRef.current = null;
          if (!pending) return;
          if (dismissedRunIdRef.current && pending.runId === dismissedRunIdRef.current) return;
          applyScriptRunOverlay(pending);
        }, SCRIPT_RUN_PANEL_SHOW_DELAY_MS);
        return;
      }

      if (pendingRunId && pendingRunId === payload.runId) {
        pendingScriptRunRef.current = payload;
        if (payload.status !== 'running') {
          clearScriptRunShowDelayTimer();
          const pending = pendingScriptRunRef.current;
          pendingScriptRunRef.current = null;
          if (!pending) return;
          applyScriptRunOverlay(pending);
        }
        return;
      }

      clearPendingScriptRun();
      applyScriptRunOverlay(payload);
    });
    const removeWindowMetrics = window.ipcRenderer.on(
      'shell:window:metrics',
      (_event, metrics: { width?: number; height?: number }) => {
        if (typeof metrics?.width === 'number' && typeof metrics?.height === 'number') {
          setWindowMetrics({ width: metrics.width, height: metrics.height });
        }
      },
    );

    window.ipcRenderer.send('shell:window:metrics:request');

    return () => {
      removeOmniboxShow();
      removeOmniboxUpdate();
      removeOmniboxHide();
      removeUserMenuShow();
      removeUserMenuHide();
      removeScriptRunState();
      removeWindowMetrics();
      clearPendingScriptRun();
      clearScriptRunHideTimer();
      activeRunIdRef.current = null;
      dismissedRunIdRef.current = null;
    };
  }, [applyScriptRunOverlay, clearPendingScriptRun, clearScriptRunHideTimer, clearScriptRunShowDelayTimer]);

  const scriptRunVisible = Boolean(scriptRunOverlay?.visible);
  const scriptGroupVisible = Boolean(scriptRunVisible || recordingOverlayVisible);
  const activeGroup: 'none' | 'script' | 'usermenu' | 'omnibox' = scriptGroupVisible
    ? 'script'
    : userMenu
      ? 'usermenu'
      : omnibox
        ? 'omnibox'
        : 'none';

  const handleRequestClose = useCallback(() => {
    window.browserAPI?.requestOmniboxClose();
  }, []);

  const handleSelectSuggestion = useCallback((url: string) => {
    window.browserAPI?.selectOmniboxSuggestion(url);
  }, []);

  const handleCloseUserMenu = useCallback(() => {
    window.browserAPI?.hideUserMenu();
  }, []);

  const handleStopScriptRun = useCallback(async (runId: string) => {
    hideAndResetScriptRunOverlay(runId);
    try {
      await window.browserAPI?.stopScriptRun(runId);
    } catch (error) {
      console.warn('[OverlayViewApp] 停止脚本回放失败', error);
    }
  }, [hideAndResetScriptRunOverlay]);

  const handleOpenScriptRecordingEntry = useCallback(() => {
    setOmnibox(null);
    setHoverIndex(null);
    setUserMenu(null);
    setScriptPanelBounds(null);
    setRecordingOverlayVisible(true);
    setScriptEntryRequestNonce((prev) => prev + 1);
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (activeGroup !== 'omnibox' || !omnibox) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        handleRequestClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeGroup, handleRequestClose, omnibox]);

  const activeIndex = hoverIndex ?? omnibox?.selectedIndex ?? -1;
  const omniboxBounds = useMemo(
    () => (omnibox ? resolveOmniboxOverlayBounds(omnibox, windowMetrics) : null),
    [omnibox, windowMetrics],
  );
  const userMenuBounds = useMemo(
    () => (userMenu ? resolveUserMenuBounds(userMenu, windowMetrics) : null),
    [userMenu, windowMetrics],
  );
  const scriptRunBounds = useMemo(() => {
    if (!scriptRunOverlay?.visible || !scriptRunPosition) return null;
    return resolveScriptRunOverlayBounds(scriptRunPosition, windowMetrics);
  }, [scriptRunOverlay, scriptRunPosition, windowMetrics]);

  useEffect(() => {
    if (!scriptRunVisible) return;
    void closeSidebarForScriptRun();
  }, [closeSidebarForScriptRun, scriptRunVisible]);

  useEffect(() => {
    if (!scriptRunOverlay?.visible) {
      setScriptRunPosition(null);
      return;
    }
    setScriptRunPosition((prev) => prev ?? getDefaultScriptRunPosition(windowMetrics));
  }, [scriptRunOverlay?.runId, scriptRunOverlay?.visible, windowMetrics]);

  useEffect(() => {
    scriptGroupActiveRef.current = scriptGroupVisible;
  }, [scriptGroupVisible]);

  useEffect(() => {
    if (!scriptGroupVisible) return;
    if (omnibox) {
      setOmnibox(null);
      setHoverIndex(null);
      window.browserAPI?.hideOmnibox();
    }
    if (userMenu) {
      setUserMenu(null);
      window.browserAPI?.hideUserMenu();
    }
  }, [omnibox, scriptGroupVisible, userMenu]);

  useEffect(() => {
    if (scriptGroupVisible) return;
    setScriptPanelBounds(null);
  }, [scriptGroupVisible]);

  const isOverlayActive = activeGroup !== 'none';
  const overlayRootPointerClass = activeGroup === 'usermenu' ? 'pointer-events-auto' : 'pointer-events-none';

  useEffect(() => {
    if (!isOverlayActive) {
      window.browserAPI?.setOverlayBounds(null);
      window.browserAPI?.setOverlayInteractive(false);
      return;
    }

    if (activeGroup === 'script' && !scriptRunVisible && scriptPanelBounds) {
      window.browserAPI?.setOverlayBounds(scriptPanelBounds);
      window.browserAPI?.setOverlayInteractive(true);
      return;
    }

    if (activeGroup === 'script' && scriptRunVisible && scriptRunBounds) {
      window.browserAPI?.setOverlayBounds(scriptRunBounds);
      window.browserAPI?.setOverlayInteractive(true);
      return;
    }

    if (activeGroup === 'usermenu' && userMenuBounds) {
      window.browserAPI?.setOverlayBounds(userMenuBounds);
      window.browserAPI?.setOverlayInteractive(true);
      return;
    }

    if (activeGroup === 'omnibox' && omniboxBounds) {
      window.browserAPI?.setOverlayBounds(omniboxBounds);
      window.browserAPI?.setOverlayInteractive(true);
      return;
    }

    window.browserAPI?.setOverlayBounds(null);
    window.browserAPI?.setOverlayInteractive(false);
  }, [
    activeGroup,
    isOverlayActive,
    omniboxBounds,
    scriptPanelBounds,
    scriptRunBounds,
    scriptRunVisible,
    userMenuBounds,
  ]);

  return (
    <div className={`relative w-full h-full bg-transparent ${overlayRootPointerClass}`}>
      {activeGroup === 'omnibox' && omnibox && (
        <OmniboxOverlay
          payload={omnibox}
          activeIndex={activeIndex}
          onHoverIndexChange={setHoverIndex}
          onSelectSuggestion={handleSelectSuggestion}
          contained
        />
      )}

      {activeGroup === 'usermenu' && userMenu && (
        <UserMenuOverlay
          payload={userMenu}
          onClose={handleCloseUserMenu}
          onScriptRecordEntry={handleOpenScriptRecordingEntry}
          contained
        />
      )}

      <ScriptRecordingOverlay
        windowMetrics={windowMetrics}
        hasOmniboxOverlay={activeGroup === 'omnibox'}
        entryRequestNonce={scriptEntryRequestNonce}
        suspended={scriptRunVisible}
        onOverlayVisibleChange={setRecordingOverlayVisible}
        onPanelBoundsChange={setScriptPanelBounds}
      />

      {scriptRunOverlay && scriptRunOverlay.visible && (
        <ScriptRunOverlayPanel
          state={scriptRunOverlay}
          viewport={windowMetrics}
          position={scriptRunPosition ?? getDefaultScriptRunPosition(windowMetrics)}
          onPositionChange={setScriptRunPosition}
          onClose={() => void handleStopScriptRun(scriptRunOverlay.runId)}
          contained
        />
      )}
    </div>
  );
};
