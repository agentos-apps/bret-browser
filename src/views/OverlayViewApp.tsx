import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { AppMenuPayload, BookmarkOverlayPayload, DownloadsOverlayPayload, FindInPageOverlayPayload, OmniboxEditMenuPayload, OmniboxOverlayPayload, SiteInfoOverlayPayload } from '@/components/Browser/omniboxTypes';
import { AppMenuOverlay } from '@/components/Browser/AppMenuOverlay';
import { BookmarksOverlay, resolveBookmarksOverlayBounds } from '@/components/Browser/BookmarksOverlay';
import { DownloadOverlay } from '@/components/Browser/DownloadOverlay';
import { FindInPageOverlay, resolveFindInPageOverlayBounds } from '@/components/Browser/FindInPageOverlay';
import { OmniboxEditMenuOverlay } from '@/components/Browser/OmniboxEditMenuOverlay';
import { OmniboxOverlay, resolveOmniboxOverlayBounds } from '@/components/Browser/OmniboxOverlay';
import { SiteInfoOverlay, resolveSiteInfoOverlayBounds } from '@/components/Browser/SiteInfoOverlay';
import type { BookmarkItem } from '@/components/Browser/types';
import { useTabs } from '@/hooks/useTabs';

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
  const { tabs, activeTabId } = useTabs();
  const [omnibox, setOmnibox] = useState<OmniboxOverlayPayload | null>(null);
  const [omniboxEditMenu, setOmniboxEditMenu] = useState<OmniboxEditMenuPayload | null>(null);
  const [appMenu, setAppMenu] = useState<AppMenuPayload | null>(null);
  const [siteInfo, setSiteInfo] = useState<SiteInfoOverlayPayload | null>(null);
  const [downloadsMenu, setDownloadsMenu] = useState<DownloadsOverlayPayload | null>(null);
  const [bookmarksMenu, setBookmarksMenu] = useState<BookmarkOverlayPayload | null>(null);
  const [findInPage, setFindInPage] = useState<FindInPageOverlayPayload | null>(null);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [bookmarkDrag, setBookmarkDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [windowMetrics, setWindowMetrics] = useState<{ width: number; height: number }>({
    width: Math.max(window.innerWidth || 0, 1),
    height: Math.max(window.innerHeight || 0, 1),
  });
  const [chromeCover, setChromeCover] = useState<{ visible: boolean; height: number; color: string } | null>(null);
  const activeTab = useMemo(() => tabs.find((tab) => tab.id === activeTabId) ?? null, [tabs, activeTabId]);
  const hoveredLinkUrl = activeTab?.hoveredLinkUrl?.trim() ?? '';

  useEffect(() => {
    const removeOmniboxShow = window.shellEventAPI.onOmniboxShow((payload: OmniboxOverlayPayload) => {
      setOmnibox(payload);
      setFindInPage(null);
    });
    const removeOmniboxUpdate = window.shellEventAPI.onOmniboxUpdate((payload: OmniboxOverlayPayload) => {
      setOmnibox(payload);
    });
    const removeOmniboxHide = window.shellEventAPI.onOmniboxHide(() => {
      setOmnibox(null);
      setHoverIndex(null);
    });
    const removeOmniboxEditMenuShow = window.shellEventAPI.onOmniboxEditMenuShow((payload: OmniboxEditMenuPayload) => {
      setOmniboxEditMenu(payload);
    });
    const removeOmniboxEditMenuHide = window.shellEventAPI.onOmniboxEditMenuHide(() => {
      setOmniboxEditMenu(null);
    });
    const removeAppMenuShow = window.shellEventAPI.onAppMenuShow((payload: AppMenuPayload) => {
      setOmnibox(null);
      setOmniboxEditMenu(null);
      setHoverIndex(null);
      setSiteInfo(null);
      setBookmarksMenu(null);
      setFindInPage(null);
      setAppMenu(payload);
    });
    const removeAppMenuHide = window.shellEventAPI.onAppMenuHide(() => {
      setAppMenu(null);
    });
    const removeSiteInfoShow = window.shellEventAPI.onSiteInfoShow((payload: SiteInfoOverlayPayload) => {
      setOmnibox(null);
      setOmniboxEditMenu(null);
      setHoverIndex(null);
      setAppMenu(null);
      setBookmarksMenu(null);
      setFindInPage(null);
      setSiteInfo(payload);
    });
    const removeSiteInfoHide = window.shellEventAPI.onSiteInfoHide(() => {
      setSiteInfo(null);
    });
    const removeDownloadsShow = window.shellEventAPI.onDownloadsOverlayShow((payload: DownloadsOverlayPayload) => {
      setOmnibox(null);
      setOmniboxEditMenu(null);
      setHoverIndex(null);
      setAppMenu(null);
      setSiteInfo(null);
      setBookmarksMenu(null);
      setFindInPage(null);
      setDownloadsMenu(payload);
    });
    const removeDownloadsHide = window.shellEventAPI.onDownloadsOverlayHide(() => {
      setDownloadsMenu(null);
    });
    const removeBookmarksMenuShow = window.shellEventAPI.onBookmarksMenuShow((payload: BookmarkOverlayPayload) => {
      setOmnibox(null);
      setOmniboxEditMenu(null);
      setHoverIndex(null);
      setSiteInfo(null);
      setFindInPage(null);
      setBookmarksMenu(payload);
    });
    const removeBookmarksMenuHide = window.shellEventAPI.onBookmarksMenuHide(() => {
      setBookmarksMenu(null);
    });
    const removeFindInPageShow = window.shellEventAPI.onFindInPageShow((payload: FindInPageOverlayPayload) => {
      setOmnibox(null);
      setOmniboxEditMenu(null);
      setHoverIndex(null);
      setAppMenu(null);
      setSiteInfo(null);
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
    const removeWindowMetrics = window.shellEventAPI.onWindowMetrics((metrics) => {
      if (typeof metrics?.width === 'number' && typeof metrics?.height === 'number') {
        setWindowMetrics({ width: metrics.width, height: metrics.height });
      }
    });
    const removeChromeCover = window.shellEventAPI.onChromeCoverSet((payload) => {
      setChromeCover(payload?.visible ? payload : null);
    });

    window.shellEventAPI.requestWindowMetrics();
    window.shellEventAPI.requestBookmarksSync();

    return () => {
      removeOmniboxShow();
      removeOmniboxUpdate();
      removeOmniboxHide();
      removeOmniboxEditMenuShow();
      removeOmniboxEditMenuHide();
      removeAppMenuShow();
      removeAppMenuHide();
      removeSiteInfoShow();
      removeSiteInfoHide();
      removeDownloadsShow();
      removeDownloadsHide();
      removeBookmarksMenuShow();
      removeBookmarksMenuHide();
      removeFindInPageShow();
      removeFindInPageUpdate();
      removeFindInPageHide();
      removeBookmarksUpdate();
      removeBookmarkDragState();
      removeWindowMetrics();
      removeChromeCover();
    };
  }, []);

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

  const viewportBounds = useMemo(
    () => ({
      x: 0,
      y: 0,
      width: Math.max(Math.round(windowMetrics.width || 0), 1),
      height: Math.max(Math.round(windowMetrics.height || 0), 1),
    }),
    [windowMetrics],
  );
  const hoverStatusBounds = useMemo(
    () => {
      const estimatedWidth = hoveredLinkUrl
        ? Math.round(hoveredLinkUrl.length * 8.4 + 36)
        : 260;
      const maxWidth = Math.max(220, windowMetrics.width);
      return {
        x: 0,
        y: Math.max(0, windowMetrics.height - 34),
        width: Math.max(220, Math.min(maxWidth, estimatedWidth)),
        height: 34,
      };
    },
    [hoveredLinkUrl, windowMetrics],
  );
  const activeGroup: 'none' | 'appmenu' | 'siteinfo' | 'downloads' | 'bookmarks' | 'omnibox' | 'find' = appMenu
      ? 'appmenu'
    : siteInfo
      ? 'siteinfo'
    : downloadsMenu
      ? 'downloads'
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

  const handleCloseAppMenu = useCallback(() => {
    window.browserAPI?.hideAppMenu();
  }, []);

  const handleCloseSiteInfo = useCallback(() => {
    window.browserAPI?.hideSiteInfo();
  }, []);

  const handleCloseBookmarksMenu = useCallback(() => {
    window.browserAPI?.hideBookmarksMenu();
  }, []);

  const handleCloseDownloadsMenu = useCallback(() => {
    window.browserAPI?.hideDownloadsOverlay();
  }, []);

  const handleCloseFindInPage = useCallback(() => {
    window.browserAPI?.hideFindInPage();
  }, []);

  const handleCloseOmniboxEditMenu = useCallback(() => {
    window.browserAPI?.hideOmniboxEditMenu();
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

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (activeGroup !== 'downloads' || !downloadsMenu) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        handleCloseDownloadsMenu();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeGroup, downloadsMenu, handleCloseDownloadsMenu]);

  useEffect(() => {
    setHoverIndex(null);
  }, [omnibox?.selectedIndex]);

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
  const siteInfoBounds = useMemo(
    () => (siteInfo ? resolveSiteInfoOverlayBounds(siteInfo, windowMetrics) : null),
    [siteInfo, windowMetrics],
  );
  const isOverlayActive = activeGroup !== 'none'
    || Boolean(omniboxEditMenu)
    || Boolean(bookmarkDrag)
    || Boolean(chromeCover)
    || Boolean(hoveredLinkUrl);
  const overlayRootPointerClass = activeGroup === 'appmenu' || activeGroup === 'siteinfo' || activeGroup === 'downloads' || activeGroup === 'bookmarks' || activeGroup === 'find' || Boolean(omniboxEditMenu)
    || Boolean(bookmarkDrag)
    ? 'pointer-events-auto'
    : 'pointer-events-none';
  const overlayShouldCaptureInput = activeGroup === 'appmenu'
    || activeGroup === 'siteinfo'
    || activeGroup === 'downloads'
    || activeGroup === 'bookmarks'
    || activeGroup === 'find'
    || Boolean(omniboxEditMenu)
    || Boolean(bookmarkDrag);
  const overlayViewBounds = useMemo(() => {
    if (!isOverlayActive) return null;
    if (omniboxEditMenu) {
      return viewportBounds;
    }
    if (activeGroup === 'appmenu') {
      return viewportBounds;
    }
    if (activeGroup === 'siteinfo') {
      return viewportBounds;
    }
    if (activeGroup === 'downloads') {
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
    if (hoveredLinkUrl) {
      return hoverStatusBounds;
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
    siteInfoBounds,
    omniboxEditMenu,
    bookmarkDrag,
    hoveredLinkUrl,
    hoverStatusBounds,
    viewportBounds,
  ]);

  const draggedBookmark = useMemo(
    () => (bookmarkDrag?.id ? findBookmarkItem(bookmarks, bookmarkDrag.id) : null),
    [bookmarkDrag?.id, bookmarks],
  );

  useEffect(() => {
    window.browserAPI?.setOverlayBounds(overlayViewBounds);
    window.browserAPI?.setOverlayInteractive(overlayShouldCaptureInput);
  }, [overlayShouldCaptureInput, overlayViewBounds]);

  return (
    <div className={`relative w-full h-full bg-transparent ${overlayRootPointerClass}`}>
      {hoveredLinkUrl && (
        <div className="absolute left-0 bottom-0 z-[120] inline-flex max-w-full pointer-events-none overflow-hidden text-ellipsis whitespace-nowrap rounded-[10px] border border-[color-mix(in_srgb,var(--line-strong)_72%,transparent_28%)] bg-[color-mix(in_srgb,var(--surface)_96%,white_4%)] px-3 py-[6px] text-[12px] leading-none text-[var(--text-soft)] backdrop-blur-md">
          {hoveredLinkUrl}
        </div>
      )}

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

      {activeGroup === 'appmenu' && appMenu && (
        <AppMenuOverlay
          payload={appMenu}
          viewport={windowMetrics}
          onClose={handleCloseAppMenu}
        />
      )}

      {activeGroup === 'siteinfo' && siteInfo && (
        <SiteInfoOverlay
          payload={siteInfo}
          viewport={windowMetrics}
          onClose={handleCloseSiteInfo}
        />
      )}

      {activeGroup === 'downloads' && downloadsMenu && (
        <DownloadOverlay
          payload={downloadsMenu}
          viewport={windowMetrics}
          onClose={handleCloseDownloadsMenu}
          onOpenDownloadsPage={() => {
            window.browserAPI?.createTab('bret://downloads');
          }}
          onOpenFile={(id) => {
            void window.browserAPI?.openDownloadFile(id);
          }}
          onShowInFolder={(id) => {
            void window.browserAPI?.showDownloadInFolder(id);
          }}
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

      {chromeCover?.visible && chromeCover.height > 0 && (
        <div
          className="absolute left-0 top-0 right-0 pointer-events-none"
          style={{
            height: chromeCover.height,
            background: chromeCover.color,
          }}
        />
      )}

    </div>
  );
};
