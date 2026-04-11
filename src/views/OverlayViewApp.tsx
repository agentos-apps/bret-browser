import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppMenuPayload, BookmarkOverlayPayload, FindInPageOverlayPayload, OmniboxEditMenuPayload, OmniboxOverlayPayload, UserMenuPayload } from '@/components/Browser/omniboxTypes';
import { AppMenuOverlay } from '@/components/Browser/AppMenuOverlay';
import { BookmarksOverlay, resolveBookmarksOverlayBounds } from '@/components/Browser/BookmarksOverlay';
import { FindInPageOverlay, resolveFindInPageOverlayBounds } from '@/components/Browser/FindInPageOverlay';
import { OmniboxEditMenuOverlay, resolveOmniboxEditMenuBounds } from '@/components/Browser/OmniboxEditMenuOverlay';
import { OmniboxOverlay, resolveOmniboxOverlayBounds } from '@/components/Browser/OmniboxOverlay';
import { ScriptRecordingOverlay } from '@/components/Browser/ScriptRecordingOverlay';
import {
  getDefaultScriptRunPosition,
  resolveScriptRunOverlayBounds,
  ScriptRunOverlayPanel,
  type ScriptRunOverlaySnapshot,
} from '@/components/Browser/ScriptRunOverlayPanel';
import { UserMenuOverlay } from '@/components/Browser/UserMenuOverlay';
import type { BookmarkItem } from '@/components/Browser/types';

function findBookmarkItem(items: BookmarkItem[], id: string): BookmarkItem | null {
  for (const item of items) {
    if (item.id === id) return item;
    if (item.type === 'folder' && item.children?.length) {
      const nested = findBookmarkItem(item.children, id);
      if (nested) return nested;
    }
  }
  return null;
}

export const OverlayViewApp: React.FC = () => {
  const SCRIPT_RUN_PANEL_SHOW_DELAY_MS = 350;
  const [omnibox, setOmnibox] = useState<OmniboxOverlayPayload | null>(null);
  const [omniboxEditMenu, setOmniboxEditMenu] = useState<OmniboxEditMenuPayload | null>(null);
  const [appMenu, setAppMenu] = useState<AppMenuPayload | null>(null);
  const [userMenu, setUserMenu] = useState<UserMenuPayload | null>(null);
  const [bookmarksMenu, setBookmarksMenu] = useState<BookmarkOverlayPayload | null>(null);
  const [findInPage, setFindInPage] = useState<FindInPageOverlayPayload | null>(null);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [bookmarkDrag, setBookmarkDrag] = useState<{ id: string; x: number; y: number } | null>(null);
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
      const cleanup = window.shellEventAPI.onSidebarSet((payload) => {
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
    const removeOmniboxShow = window.shellEventAPI.onOmniboxShow((payload: OmniboxOverlayPayload) => {
      if (scriptGroupActiveRef.current) return;
      setOmnibox(payload);
      setUserMenu(null);
      setFindInPage(null);
    });
    const removeOmniboxUpdate = window.shellEventAPI.onOmniboxUpdate((payload: OmniboxOverlayPayload) => {
      if (scriptGroupActiveRef.current) return;
      setOmnibox(payload);
      setUserMenu(null);
    });
    const removeOmniboxHide = window.shellEventAPI.onOmniboxHide(() => {
      setOmnibox(null);
      setHoverIndex(null);
    });
    const removeOmniboxEditMenuShow = window.shellEventAPI.onOmniboxEditMenuShow((payload: OmniboxEditMenuPayload) => {
      if (scriptGroupActiveRef.current) return;
      setOmniboxEditMenu(payload);
    });
    const removeOmniboxEditMenuHide = window.shellEventAPI.onOmniboxEditMenuHide(() => {
      setOmniboxEditMenu(null);
    });
    const removeUserMenuShow = window.shellEventAPI.onUserMenuShow((payload: UserMenuPayload) => {
      if (scriptGroupActiveRef.current) return;
      // 用户菜单显示时仅清理 overlay 内部的 omnibox 状态，避免 request-close 回流把菜单边界清空。
      setOmnibox(null);
      setOmniboxEditMenu(null);
      setHoverIndex(null);
      setUserMenu(payload);
      setFindInPage(null);
    });
    const removeUserMenuHide = window.shellEventAPI.onUserMenuHide(() => {
      setUserMenu(null);
    });
    const removeAppMenuShow = window.shellEventAPI.onAppMenuShow((payload: AppMenuPayload) => {
      if (scriptGroupActiveRef.current) return;
      setOmnibox(null);
      setOmniboxEditMenu(null);
      setHoverIndex(null);
      setUserMenu(null);
      setBookmarksMenu(null);
      setFindInPage(null);
      setAppMenu(payload);
    });
    const removeAppMenuHide = window.shellEventAPI.onAppMenuHide(() => {
      setAppMenu(null);
    });
    const removeBookmarksMenuShow = window.shellEventAPI.onBookmarksMenuShow((payload: BookmarkOverlayPayload) => {
      if (scriptGroupActiveRef.current) return;
      setOmnibox(null);
      setOmniboxEditMenu(null);
      setHoverIndex(null);
      setUserMenu(null);
      setFindInPage(null);
      setBookmarksMenu(payload);
    });
    const removeBookmarksMenuHide = window.shellEventAPI.onBookmarksMenuHide(() => {
      setBookmarksMenu(null);
    });
    const removeFindInPageShow = window.shellEventAPI.onFindInPageShow((payload: FindInPageOverlayPayload) => {
      if (scriptGroupActiveRef.current) return;
      setOmnibox(null);
      setOmniboxEditMenu(null);
      setHoverIndex(null);
      setUserMenu(null);
      setAppMenu(null);
      setBookmarksMenu(null);
      setFindInPage(payload);
    });
    const removeFindInPageUpdate = window.shellEventAPI.onFindInPageUpdate((payload: FindInPageOverlayPayload) => {
      setFindInPage(payload);
    });
    const removeFindInPageHide = window.shellEventAPI.onFindInPageHide(() => {
      setFindInPage(null);
    });
    const removeBookmarksUpdate = window.shellEventAPI.onBookmarksUpdate((items) => {
      setBookmarks(Array.isArray(items) ? items : []);
    });
    const removeBookmarkDragState = window.shellEventAPI.onBookmarkDragState((payload) => {
      if (payload?.dragging && payload.id && typeof payload.x === 'number' && typeof payload.y === 'number') {
        setBookmarkDrag({ id: payload.id, x: payload.x, y: payload.y });
        return;
      }
      setBookmarkDrag(null);
    });
    const removeScriptRunState = window.shellEventAPI.onScriptRunState((payload: ScriptRunOverlaySnapshot | null) => {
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
    const removeWindowMetrics = window.shellEventAPI.onWindowMetrics((metrics) => {
      if (typeof metrics?.width === 'number' && typeof metrics?.height === 'number') {
        setWindowMetrics({ width: metrics.width, height: metrics.height });
      }
    });

    window.shellEventAPI.requestWindowMetrics();
    window.shellEventAPI.requestBookmarksSync();

    return () => {
      removeOmniboxShow();
      removeOmniboxUpdate();
      removeOmniboxHide();
      removeOmniboxEditMenuShow();
      removeOmniboxEditMenuHide();
      removeUserMenuShow();
      removeUserMenuHide();
      removeAppMenuShow();
      removeAppMenuHide();
      removeBookmarksMenuShow();
      removeBookmarksMenuHide();
      removeFindInPageShow();
      removeFindInPageUpdate();
      removeFindInPageHide();
      removeBookmarksUpdate();
      removeBookmarkDragState();
      removeScriptRunState();
      removeWindowMetrics();
      clearPendingScriptRun();
      clearScriptRunHideTimer();
      activeRunIdRef.current = null;
      dismissedRunIdRef.current = null;
    };
  }, [applyScriptRunOverlay, clearPendingScriptRun, clearScriptRunHideTimer, clearScriptRunShowDelayTimer]);

  useEffect(() => {
    if (!bookmarkDrag) return;

    const handleMouseMove = (event: MouseEvent) => {
      const nextPoint = { x: event.clientX, y: event.clientY };
      setBookmarkDrag((current) => (current ? { ...current, ...nextPoint } : current));
      window.browserAPI?.updateBookmarkDrag(bookmarkDrag.id, nextPoint);
    };

    const handleMouseUp = (event: MouseEvent) => {
      window.browserAPI?.endBookmarkDrag(bookmarkDrag.id, { x: event.clientX, y: event.clientY });
      setBookmarkDrag(null);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [bookmarkDrag]);

  const scriptRunVisible = Boolean(scriptRunOverlay?.visible);
  const scriptGroupVisible = Boolean(scriptRunVisible || recordingOverlayVisible);
  const viewportBounds = useMemo(
    () => ({
      x: 0,
      y: 0,
      width: Math.max(Math.round(windowMetrics.width || 0), 1),
      height: Math.max(Math.round(windowMetrics.height || 0), 1),
    }),
    [windowMetrics],
  );
  const activeGroup: 'none' | 'script' | 'usermenu' | 'appmenu' | 'bookmarks' | 'omnibox' | 'find' = scriptGroupVisible
    ? 'script'
    : userMenu
      ? 'usermenu'
    : appMenu
      ? 'appmenu'
    : bookmarksMenu
      ? 'bookmarks'
    : findInPage
      ? 'find'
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

  const handleCloseAppMenu = useCallback(() => {
    window.browserAPI?.hideAppMenu();
  }, []);

  const handleCloseBookmarksMenu = useCallback(() => {
    window.browserAPI?.hideBookmarksMenu();
  }, []);

  const handleCloseFindInPage = useCallback(() => {
    window.browserAPI?.hideFindInPage();
  }, []);

  const handleCloseOmniboxEditMenu = useCallback(() => {
    window.browserAPI?.hideOmniboxEditMenu();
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

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (activeGroup !== 'find' || !findInPage) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        handleCloseFindInPage();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeGroup, findInPage, handleCloseFindInPage]);

  const activeIndex = hoverIndex ?? omnibox?.selectedIndex ?? -1;
  const omniboxBounds = useMemo(
    () => (omnibox ? resolveOmniboxOverlayBounds(omnibox, windowMetrics) : null),
    [omnibox, windowMetrics],
  );
  const bookmarksBounds = useMemo(
    () => (bookmarksMenu ? resolveBookmarksOverlayBounds(bookmarksMenu, windowMetrics) : null),
    [bookmarksMenu, windowMetrics],
  );
  const findInPageBounds = useMemo(
    () => (findInPage ? resolveFindInPageOverlayBounds(findInPage, windowMetrics) : null),
    [findInPage, windowMetrics],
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
      setOmniboxEditMenu(null);
      setHoverIndex(null);
      window.browserAPI?.hideOmnibox();
    }
    if (omniboxEditMenu) {
      setOmniboxEditMenu(null);
      window.browserAPI?.hideOmniboxEditMenu();
    }
    if (userMenu) {
      setUserMenu(null);
      window.browserAPI?.hideUserMenu();
    }
    if (appMenu) {
      setAppMenu(null);
      window.browserAPI?.hideAppMenu();
    }
    if (bookmarksMenu) {
      setBookmarksMenu(null);
      window.browserAPI?.hideBookmarksMenu();
    }
    if (findInPage) {
      setFindInPage(null);
      window.browserAPI?.hideFindInPage();
    }
  }, [appMenu, bookmarksMenu, findInPage, omnibox, omniboxEditMenu, scriptGroupVisible, userMenu]);

  useEffect(() => {
    if (scriptGroupVisible) return;
    setScriptPanelBounds(null);
  }, [scriptGroupVisible]);

  const isOverlayActive = activeGroup !== 'none' || Boolean(omniboxEditMenu) || Boolean(bookmarkDrag);
  const overlayRootPointerClass = activeGroup === 'usermenu' || activeGroup === 'appmenu' || activeGroup === 'bookmarks' || activeGroup === 'find' || Boolean(omniboxEditMenu)
    || Boolean(bookmarkDrag)
    ? 'pointer-events-auto'
    : 'pointer-events-none';
  const overlayViewBounds = useMemo(() => {
    if (!isOverlayActive) return null;
    if (omniboxEditMenu) {
      return viewportBounds;
    }
    if (activeGroup === 'script' && !scriptRunVisible) {
      return scriptPanelBounds;
    }
    if (activeGroup === 'script' && scriptRunVisible) {
      return scriptRunBounds;
    }
    if (activeGroup === 'usermenu') {
      // 用户菜单需要覆盖整个窗口，才能稳定接收菜单外点击并关闭自身。
      return viewportBounds;
    }
    if (activeGroup === 'appmenu') {
      return viewportBounds;
    }
    if (activeGroup === 'bookmarks') {
      return viewportBounds;
    }
    if (activeGroup === 'find') {
      return findInPageBounds;
    }
    if (bookmarkDrag) {
      return viewportBounds;
    }
    if (activeGroup === 'omnibox') {
      return omniboxBounds;
    }
    return null;
  }, [
    activeGroup,
    isOverlayActive,
    omniboxBounds,
    bookmarksBounds,
    findInPageBounds,
    scriptPanelBounds,
    scriptRunBounds,
    scriptRunVisible,
    omniboxEditMenu,
    bookmarkDrag,
    viewportBounds,
  ]);

  const draggedBookmark = useMemo(
    () => (bookmarkDrag?.id ? findBookmarkItem(bookmarks, bookmarkDrag.id) : null),
    [bookmarkDrag?.id, bookmarks],
  );

  useEffect(() => {
    window.browserAPI?.setOverlayBounds(overlayViewBounds);
    window.browserAPI?.setOverlayInteractive(Boolean(overlayViewBounds));
  }, [overlayViewBounds]);

  return (
    <div className={`relative w-full h-full bg-transparent ${overlayRootPointerClass}`}>
      {activeGroup === 'omnibox' && omnibox && !omniboxEditMenu && (
        <OmniboxOverlay
          payload={omnibox}
          activeIndex={activeIndex}
          onHoverIndexChange={setHoverIndex}
          onSelectSuggestion={handleSelectSuggestion}
          contained
        />
      )}

      {omniboxEditMenu && (
        <OmniboxEditMenuOverlay
          payload={omniboxEditMenu}
          viewport={windowMetrics}
          onClose={handleCloseOmniboxEditMenu}
        />
      )}

      {activeGroup === 'usermenu' && userMenu && (
        <UserMenuOverlay
          payload={userMenu}
          viewport={windowMetrics}
          onClose={handleCloseUserMenu}
          onScriptRecordEntry={handleOpenScriptRecordingEntry}
        />
      )}

      {activeGroup === 'appmenu' && appMenu && (
        <AppMenuOverlay
          payload={appMenu}
          viewport={windowMetrics}
          onClose={handleCloseAppMenu}
        />
      )}

      {activeGroup === 'bookmarks' && bookmarksMenu && (
        <BookmarksOverlay
          payload={bookmarksMenu}
          viewport={windowMetrics}
          onClose={handleCloseBookmarksMenu}
        />
      )}

      {activeGroup === 'find' && findInPage && (
        <FindInPageOverlay
          payload={findInPage}
          viewport={windowMetrics}
          onQueryChange={(query) => window.browserAPI?.updateFindInPageQuery(query)}
          onPrevious={() => window.browserAPI?.findInPagePrevious()}
          onNext={() => window.browserAPI?.findInPageNext()}
          onClose={handleCloseFindInPage}
        />
      )}

      {bookmarkDrag && draggedBookmark && (
        <div
          className="fixed z-[9999] pointer-events-none h-[26px] max-w-[220px] px-[10px] rounded-[8px] flex items-center gap-2 border border-[var(--line)] bg-[color-mix(in_srgb,var(--surface)_94%,white_6%)] text-[14px] text-[var(--text)] shadow-[0_12px_28px_rgba(15,23,42,0.18)]"
          style={{
            left: bookmarkDrag.x + 14,
            top: bookmarkDrag.y + 12,
          }}
        >
          {draggedBookmark.type === 'folder' ? (
            <span className="inline-flex w-[16px] h-[16px] items-center justify-center">📁</span>
          ) : draggedBookmark.favicon ? (
            <img src={draggedBookmark.favicon} className="w-[16px] h-[16px] rounded-[4px]" alt="" />
          ) : (
            <span className="inline-flex w-[16px] h-[16px] items-center justify-center">★</span>
          )}
          <span className="truncate">{draggedBookmark.title}</span>
        </div>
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
