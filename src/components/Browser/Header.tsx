import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import type { BookmarkItem, Tab } from './types';
import type { BrowserSettings } from '../../../shared/contracts/browserSettings';
import { BookmarksBar } from './BookmarksBar';
import { Omnibox } from './Omnibox';
import imgRefresh from '../../assets/images/refresh.svg';
import imgForwardArrow from '../../assets/images/forward-arrow.svg';
import imgBackArrow from '../../assets/images/back-arrow.svg';
import imgClose from '../../assets/images/close.svg';
import imgSparkleAssistant from '../../assets/images/sparkle-assistant.svg';
import { useI18n } from '@/settings/browserPreferences';
import { getInternalPageIconUrl } from '../../../shared/internalPageIcons';

const IS_WINDOWS = window.platformAPI?.platform === 'win32';

const TAB_MAX_WIDTH = 240;
const TAB_MIN_WIDTH = 60;
const TAB_HEIGHT = 34;
const NEW_TAB_BUTTON_WIDTH = 36;
const TAB_LEFT_PADDING = IS_WINDOWS ? 0 : 86;
const TAB_RIGHT_PADDING = IS_WINDOWS ? 142 : 32;
const TAB_STRIP_HEIGHT = 42;
const NAVBAR_HEIGHT = 54;
const BOOKMARK_BAR_HEIGHT = 34;
const HEADER_BASE_HEIGHT = TAB_STRIP_HEIGHT + NAVBAR_HEIGHT;

const WinControlButton: React.FC<{
  type: 'minimize' | 'maximize' | 'close';
  onClick: () => void;
}> = ({ type, onClick }) => {
  const isClose = type === 'close';
  return (
    <button
      type="button"
      className={`w-[46px] h-full flex items-center justify-center rounded-none border-none outline-none no-drag transition-colors duration-100 ${
        isClose
          ? 'bg-transparent hover:bg-[#E81123] text-[var(--text-soft)] hover:text-white'
          : 'bg-transparent hover:bg-[var(--surface-soft)] text-[var(--text-soft)]'
      }`}
      onClick={onClick}
    >
      {type === 'minimize' && (
        <svg width="10" height="1" viewBox="0 0 10 1" fill="currentColor">
          <rect width="10" height="1" />
        </svg>
      )}
      {type === 'maximize' && (
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1">
          <rect x="0.5" y="0.5" width="9" height="9" />
        </svg>
      )}
      {type === 'close' && (
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.2">
          <path d="M1 1L9 9M9 1L1 9" />
        </svg>
      )}
    </button>
  );
};

const WindowControls: React.FC = () => (
  <div className="absolute top-0 right-0 bottom-0 flex z-30 no-drag">
    <WinControlButton type="minimize" onClick={() => window.browserAPI?.windowControl('minimize')} />
    <WinControlButton type="maximize" onClick={() => window.browserAPI?.windowControl('maximize')} />
    <WinControlButton type="close" onClick={() => window.browserAPI?.windowControl('close')} />
  </div>
);

const GlobeIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="w-[16px] h-[16px]">
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18" />
    <path d="M12 3a15.5 15.5 0 0 1 0 18" />
    <path d="M12 3a15.5 15.5 0 0 0 0 18" />
    <path d="M5.2 7.5h13.6" />
    <path d="M5.2 16.5h13.6" />
  </svg>
);

const LoadingIcon = ({ className }: { className: string }) => (
  <span className={`${className} inline-flex items-center justify-center`} aria-hidden="true">
    <span className="block h-[14px] w-[14px] rounded-full border-[1.8px] border-[currentColor] border-r-transparent animate-spin" />
  </span>
);

const TabFavicon: React.FC<{ url?: string; favicon?: string; loadingState: Tab['loadingState']; isActive: boolean; alt: string }> = ({ url, favicon, loadingState, isActive, alt }) => {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [favicon]);

  const iconClass = `w-[16px] h-[16px] flex-shrink-0 transition-transform duration-200 ${isActive ? 'scale-100' : 'group-hover:scale-105'}`;
  const internalPageIcon = getInternalPageIconUrl(url);
  const shouldPreferInternalIcon = Boolean(
    internalPageIcon &&
    typeof favicon === 'string' &&
    favicon.startsWith('file://'),
  );

  if (loadingState === 'loading') {
    return <LoadingIcon className={`${iconClass} text-[var(--text-faint)]`} />;
  }

  if (internalPageIcon && (!favicon || hasError || shouldPreferInternalIcon)) {
    return <img src={internalPageIcon} className={iconClass} alt={alt} />;
  }

  if (loadingState === 'failed' || !favicon || hasError) {
    return (
      <span className={`${iconClass} text-[var(--text-faint)]`} aria-hidden="true">
        <GlobeIcon />
      </span>
    );
  }

  return (
    <img
      src={favicon}
      className={`${iconClass} rounded-[6px]`}
      alt={alt}
      onError={() => {
        setHasError(true);
      }}
    />
  );
};

interface HeaderProps {
  tabs: Tab[];
  activeTabId: number | null;
  onHeightChange?: (height: number) => void;
  onToggleSidebar?: () => void;
  isSidebarOpen?: boolean;
}

type AgentOSConnectionStatus = 'connected' | 'reconnecting' | 'disconnected';

type ActiveDownloadIndicator = {
  id: string;
  filename: string;
  receivedBytes: number;
  totalBytes: number;
  progress: number | null;
} | null;

export const Header: React.FC<HeaderProps> = ({ tabs, activeTabId, onHeightChange, onToggleSidebar, isSidebarOpen }) => {
  const { t } = useI18n();
  const [containerWidth, setContainerWidth] = useState(0);
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [browserSettings, setBrowserSettings] = useState<BrowserSettings | null>(null);
  const [activeDownload, setActiveDownload] = useState<ActiveDownloadIndicator>(null);
  const [isFindInPageVisible, setIsFindInPageVisible] = useState(false);
  const [agentOSStatus, setAgentOSStatus] = useState<AgentOSConnectionStatus>('disconnected');
  const tabContainerRef = useRef<HTMLDivElement>(null);
  const appMenuButtonRef = useRef<HTMLButtonElement>(null);
  const omniboxContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = tabContainerRef.current;
    if (!container) return;

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerWidth(entry.contentRect.width);
      }
    });

    resizeObserver.observe(container);
    setContainerWidth(container.offsetWidth);

    return () => resizeObserver.disconnect();
  }, []);

  const tabWidth = useMemo(() => {
    if (tabs.length === 0) return TAB_MAX_WIDTH;

    const availableWidth = containerWidth - NEW_TAB_BUTTON_WIDTH - TAB_LEFT_PADDING - TAB_RIGHT_PADDING;
    const idealWidth = availableWidth / tabs.length;

    return Math.max(TAB_MIN_WIDTH, Math.min(TAB_MAX_WIDTH, idealWidth));
  }, [containerWidth, tabs.length]);

  const isMinimal = tabWidth <= TAB_MIN_WIDTH + 20;
  const activeTab = useMemo(() => tabs.find((tab) => tab.id === activeTabId) || null, [tabs, activeTabId]);

  useEffect(() => {
    window.shellEventAPI?.requestBookmarksSync?.();
    const unsubscribe = window.shellEventAPI?.onBookmarksUpdate?.((items) => {
      setBookmarks(Array.isArray(items) ? items : []);
    });

    return () => {
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    window.shellEventAPI?.requestSettingsSync?.();
    const unsubscribe = window.shellEventAPI?.onSettingsUpdate?.((settings) => {
      setBrowserSettings(settings || null);
    });
    return () => {
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    window.shellEventAPI?.requestActiveDownloadSync?.();
    const unsubscribe = window.shellEventAPI?.onActiveDownloadUpdate?.((payload) => {
      setActiveDownload(payload || null);
    });
    return () => {
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    const unsubscribe = window.shellEventAPI?.onAgentOSConnectionStatus?.((payload) => {
      if (!payload?.status) return;
      setAgentOSStatus(payload.status);
    });
    window.browserAPI?.requestAgentOSConnectionStatus?.();
    return () => {
      unsubscribe?.();
    };
  }, []);

  const openFindInPageOverlay = useCallback(() => {
    const rect = omniboxContainerRef.current?.getBoundingClientRect();
    if (!rect) {
      window.browserAPI?.showFindInPage();
      return;
    }

    const width = Math.max(340, Math.min(460, Math.round(rect.width * 0.48)));
    const height = 48;
    const x = Math.round(rect.right - width);
    const y = Math.round(rect.bottom);

    window.browserAPI?.showFindInPage({
      rect: { x, y, width, height },
    });
  }, []);

  useEffect(() => {
    const removeRequest = window.shellEventAPI?.onFindInPageRequest?.(() => {
      openFindInPageOverlay();
    });
    const removeShow = window.shellEventAPI?.onFindInPageShow?.(() => {
      setIsFindInPageVisible(true);
    });
    const removeHide = window.shellEventAPI?.onFindInPageHide?.(() => {
      setIsFindInPageVisible(false);
    });

    return () => {
      removeRequest?.();
      removeShow?.();
      removeHide?.();
    };
  }, [openFindInPageOverlay]);

  useEffect(() => {
    if (!isFindInPageVisible) return;
    const handleResize = () => {
      openFindInPageOverlay();
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isFindInPageVisible, openFindInPageOverlay]);

  const isBundledInternalPage = (url?: string | null) => {
    if (!url) return false;
    return /\/(?:new-tab|bret-(?:settings|history|downloads|agent|error))\.html(?:$|[?#])/i.test(url);
  };

  const isNewTabPage = (url?: string | null) => {
    if (!url) return false;
    return /^bret:\/\/newtab(?:$|[/?#])/i.test(url) || /\/new-tab\.html(?:$|[?#])/i.test(url);
  };

  const isInternalPage = (url?: string | null) => {
    if (!url) return true;
    return url.startsWith('bret://') || isBundledInternalPage(url);
  };

  const isAssistantAvailableForUrl = (url?: string | null) => {
    if (!url) return true;
    return !url.startsWith('bret://') && !isBundledInternalPage(url);
  };

  const showBookmarksBar = useMemo(() => {
    const mode = browserSettings?.bookmarksBarMode || 'always';
    if (mode === 'always') return true;
    return isInternalPage(activeTab?.url);
  }, [activeTab?.url, browserSettings?.bookmarksBarMode]);

  const headerHeight = HEADER_BASE_HEIGHT + (showBookmarksBar ? BOOKMARK_BAR_HEIGHT : 0);

  useEffect(() => {
    onHeightChange?.(headerHeight);
  }, [headerHeight, onHeightChange]);

  const handleHeaderMouseDownCapture = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('[data-app-menu-button]')) return;
    window.browserAPI?.hideAppMenu();
  };

  const isBookmarkableUrl = (url?: string | null) => {
    if (!url) return false;
    return !url.startsWith('bret://') && !/\/new-tab\.html(?:$|[?#])/i.test(url);
  };

  const activeUrl = activeTab?.url || '';
  const isBookmarked = useMemo(() => {
    const scan = (items: BookmarkItem[]): boolean =>
      items.some((item) => {
        if (item.type === 'bookmark') return item.url === activeUrl;
        return scan(item.children ?? []);
      });
    return activeUrl ? scan(bookmarks) : false;
  }, [activeUrl, bookmarks]);

  const handleOpenBookmark = (url: string, newTab = false) => {
    if (!url) return;
    if (newTab) {
      window.browserAPI?.createTab(url);
      return;
    }
    if (activeTabId !== null) {
      window.browserAPI?.navigate(activeTabId, url);
      return;
    }
    window.browserAPI?.createTab(url);
  };

  const handleToggleBookmark = async () => {
    if (!activeTab || !isBookmarkableUrl(activeTab.url)) return;
    await window.browserAPI?.toggleBookmark({
      title: activeTab.title || activeTab.url,
      url: activeTab.url,
      favicon: activeTab.favicon,
      sourceTabId: activeTab.id,
    });
  };

  const handleOpenAppMenu = () => {
    if (!appMenuButtonRef.current) return;
    const rect = appMenuButtonRef.current.getBoundingClientRect();
    const menuWidth = 224;
    const menuHeight = 248;
    window.browserAPI?.showAppMenu({
      rect: {
        x: Math.round(rect.right - menuWidth),
        y: Math.round(rect.bottom + 8),
        width: menuWidth,
        height: menuHeight,
      },
    });
  };

  const handleOpenDownloads = () => {
    window.browserAPI?.createTab('bret://downloads');
  };

  const shouldOpenFullAgentPage = isNewTabPage(activeTab?.url);
  const isAssistantEnabled = shouldOpenFullAgentPage || isAssistantAvailableForUrl(activeTab?.url);

  const handleAssistantClick = useCallback(() => {
    if (shouldOpenFullAgentPage) {
      if (activeTabId !== null) {
        window.browserAPI?.navigate(activeTabId, 'bret://agent');
        return;
      }
      window.browserAPI?.createTab('bret://agent');
      return;
    }

    if (!isAssistantAvailableForUrl(activeTab?.url)) return;
    onToggleSidebar?.();
  }, [activeTab?.url, activeTabId, onToggleSidebar, shouldOpenFullAgentPage]);

  useEffect(() => {
    if (!isSidebarOpen || isAssistantEnabled) return;
    onToggleSidebar?.();
  }, [isAssistantEnabled, isSidebarOpen, onToggleSidebar]);

  const tabStripStyle: React.CSSProperties = {
    background: 'linear-gradient(180deg, var(--surface-alt), var(--surface-soft))',
  };

  const tabStripGlowStyle: React.CSSProperties = {
    background: 'radial-gradient(circle at top right, var(--primary-soft), transparent 28%)',
  };

  const navbarStyle: React.CSSProperties = {
    background: 'var(--surface)',
    borderTop: '1px solid var(--line)',
  };

  const activeDownloadProgress = activeDownload?.progress ?? null;
  const progressRadius = 10;
  const progressCircumference = 2 * Math.PI * progressRadius;
  const progressOffset = activeDownloadProgress === null
    ? progressCircumference * 0.4
    : progressCircumference * (1 - activeDownloadProgress);
  const assistantRingColor = agentOSStatus === 'connected'
    ? '#22c55e'
    : agentOSStatus === 'reconnecting'
      ? '#f59e0b'
      : '#ef4444';
  const assistantTooltip = agentOSStatus === 'connected'
    ? t('header.assistantConnected')
    : agentOSStatus === 'reconnecting'
      ? t('header.assistantReconnecting')
      : t('header.assistantDisconnected');

  return (
    <div
      className="relative w-full h-full font-sans select-none draggable-region"
      onMouseDownCapture={handleHeaderMouseDownCapture}
    >
      <div className="relative h-full overflow-hidden">
        <div
          ref={tabContainerRef}
          className="absolute top-0 left-0 right-0 px-3 overflow-hidden flex items-end"
          style={{ ...tabStripStyle, height: TAB_STRIP_HEIGHT }}
        >
          <div className="absolute inset-0 pointer-events-none" style={tabStripGlowStyle} />
          {!IS_WINDOWS && <div className="absolute left-[21px] top-[13px] w-[52px] h-[12px] no-drag pointer-events-none" />}
          {IS_WINDOWS && <WindowControls />}

          <div
            className="flex items-end h-full relative z-10 no-drag"
            style={{ marginLeft: TAB_LEFT_PADDING, marginRight: TAB_RIGHT_PADDING }}
          >
            {tabs.map((tab, index) => {
              const isActive = tab.id === activeTabId;
              return (
                <div
                  key={tab.id}
                  className={`relative group cursor-pointer transition-all duration-200 ease-out ${isActive ? 'z-20' : 'z-10 hover:z-20'}`}
                  style={{
                    width: tabWidth,
                    minWidth: TAB_MIN_WIDTH,
                    maxWidth: TAB_MAX_WIDTH,
                    height: TAB_HEIGHT,
                  }}
                  onClick={() => window.browserAPI?.switchTab(tab.id)}
                >
                  <div
                    className="absolute inset-0 rounded-t-[16px] border transition-all duration-200 ease-out"
                    style={{
                      background: isActive ? 'var(--surface)' : 'var(--surface-alt)',
                      borderColor: isActive ? 'var(--line-strong)' : 'transparent',
                      boxShadow: isActive ? 'var(--shadow-sm)' : 'none',
                    }}
                  />

                  <div className="absolute inset-0 flex items-center px-3 z-10">
                    <TabFavicon url={tab.url} favicon={tab.favicon} loadingState={tab.loadingState} isActive={isActive} alt={t('header.websiteIcon')} />

                    {!isMinimal && (
                      <span
                        className={`text-[12px] truncate ml-2 flex-1 min-w-0 transition-colors duration-200 ${
                          isActive
                            ? 'text-[var(--text)] font-medium'
                            : 'text-[var(--text-soft)] group-hover:text-[var(--text)]'
                        }`}
                      >
                        {tab.title || t('header.newTab')}
                      </span>
                    )}

                    <div
                      className={`w-[20px] h-[20px] rounded-full flex items-center justify-center cursor-pointer transition-all duration-150 ${
                        isActive
                          ? 'opacity-100 hover:bg-[var(--surface-soft)]'
                          : 'opacity-72 group-hover:opacity-100 hover:bg-[var(--surface)]'
                      }`}
                      title={t('header.closeTab')}
                      onClick={(e) => {
                        e.stopPropagation();
                        window.browserAPI?.closeTab(tab.id);
                      }}
                    >
                      <img
                        src={imgClose}
                        className={`w-[14px] h-[14px] transition-opacity duration-150 ${
                          isActive ? 'opacity-70' : 'opacity-55 group-hover:opacity-70'
                        }`}
                        alt={t('header.closeTab')}
                      />
                    </div>
                  </div>

                  {!isActive && index < tabs.length - 1 && tabs[index + 1]?.id !== activeTabId && (
                    <div className="absolute right-0 top-[24%] bottom-[24%] w-[1px] bg-[var(--line)] opacity-100 group-hover:opacity-0 transition-opacity duration-200" />
                  )}
                </div>
              );
            })}

            <div
              className="mb-[3px] ml-2 shrink-0 w-[30px] h-[30px] flex items-center justify-center rounded-full cursor-pointer no-drag z-20 border transition-all duration-200 text-[var(--text-soft)] hover:bg-[var(--surface-soft)]"
              title={t('header.newTab')}
              onClick={() => window.browserAPI?.createTab()}
              style={{
                background: 'transparent',
                borderColor: 'transparent',
                boxShadow: 'none',
              }}
            >
              <svg className="w-[16px] h-[16px] opacity-82 transition-opacity duration-200 hover:opacity-100" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                <path d="M7 3V11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                <path d="M3 7H11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </div>
          </div>
        </div>

        <div className="absolute left-0 right-0 bottom-0" style={{ ...navbarStyle, top: TAB_STRIP_HEIGHT }}>
          <div className="flex items-center px-[16px] gap-[8px]" style={{ height: NAVBAR_HEIGHT }}>
            <div className="flex items-center gap-2 no-drag">
              <button
                type="button"
                className={`w-8 h-8 flex items-center justify-center rounded-full border border-transparent bg-transparent ${
                  activeTab?.canGoBack ? 'hover:bg-[var(--surface-soft)] cursor-pointer' : 'opacity-35 cursor-default'
                }`}
                onClick={() => activeTab?.canGoBack && activeTabId && window.browserAPI?.goBack(activeTabId)}
                disabled={!activeTab?.canGoBack}
              >
                <img src={imgBackArrow} className="w-[13px] h-[13px] opacity-70" alt={t('header.back')} />
              </button>
              <button
                type="button"
                className={`w-8 h-8 flex items-center justify-center rounded-full border border-transparent bg-transparent ${
                  activeTab?.canGoForward ? 'hover:bg-[var(--surface-soft)] cursor-pointer' : 'opacity-35 cursor-default'
                }`}
                onClick={() => activeTab?.canGoForward && activeTabId && window.browserAPI?.goForward(activeTabId)}
                disabled={!activeTab?.canGoForward}
              >
                <img src={imgForwardArrow} className="w-[13px] h-[13px] opacity-70" alt={t('header.forward')} />
              </button>
              <button
                type="button"
                className="w-8 h-8 flex items-center justify-center rounded-full border border-transparent bg-transparent hover:bg-[var(--surface-soft)]"
                onClick={() => {
                  if (!activeTabId) return;
                  if (activeTab?.loadingState === 'loading') {
                    window.browserAPI?.stopLoading?.(activeTabId);
                  } else {
                    window.browserAPI?.reload(activeTabId);
                  }
                }}
              >
                {activeTab?.loadingState === 'loading' ? (
                  <svg className="w-[13px] h-[13px] opacity-70" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                    <path d="M3 3l8 8M11 3l-8 8" />
                  </svg>
                ) : (
                  <img src={imgRefresh} className="w-[13px] h-[13px] opacity-70" alt={t('header.reload')} />
                )}
              </button>
            </div>

            <div ref={omniboxContainerRef} className="flex-1">
              <Omnibox
                tabs={tabs}
                activeTab={activeTab}
                onNavigate={(url) => {
                  if (activeTabId !== null) {
                    window.browserAPI?.navigate(activeTabId, url);
                  }
                }}
                canToggleBookmark={isBookmarkableUrl(activeTab?.url)}
                isBookmarked={isBookmarked}
                onToggleBookmark={handleToggleBookmark}
              />
            </div>

            {activeDownload && (
              <button
                type="button"
                title={activeDownload.filename}
                className="w-9 h-9 flex items-center justify-center rounded-full no-drag cursor-pointer transition-colors duration-150 border-none bg-transparent text-[var(--text-soft)] hover:bg-[var(--surface-alt)]"
                onClick={handleOpenDownloads}
              >
                <svg className="w-[19px] h-[19px] -rotate-90" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <circle cx="12" cy="12" r={progressRadius} stroke="currentColor" strokeOpacity="0.22" strokeWidth="2" />
                  <circle
                    cx="12"
                    cy="12"
                    r={progressRadius}
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeDasharray={progressCircumference}
                    strokeDashoffset={progressOffset}
                    className={activeDownloadProgress === null ? 'animate-spin origin-center' : undefined}
                  />
                </svg>
              </button>
            )}

            <button
              type="button"
              title={`${t('header.assistant')} · ${assistantTooltip}`}
              className={`relative w-9 h-9 flex items-center justify-center rounded-full no-drag cursor-pointer transition-colors duration-150 border-none ${
                !isAssistantEnabled
                  ? 'bg-transparent text-[var(--text-faint)] opacity-40 cursor-not-allowed'
                  : isSidebarOpen
                  ? 'bg-[var(--primary-soft)] text-[var(--primary)]'
                  : shouldOpenFullAgentPage
                  ? 'bg-[var(--primary-soft)] text-[var(--primary)]'
                  : 'bg-transparent text-[var(--text-soft)] hover:bg-[var(--surface-alt)]'
              }`}
              onClick={isAssistantEnabled ? handleAssistantClick : undefined}
              disabled={!isAssistantEnabled}
            >
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute inset-0 rounded-full border-[2.5px] ${agentOSStatus === 'reconnecting' ? 'animate-pulse' : ''}`}
                style={{ borderColor: assistantRingColor }}
              />
              <img src={imgSparkleAssistant} className="w-[20px] h-[20px]" alt="" aria-hidden="true" />
            </button>

            <button
              ref={appMenuButtonRef}
              type="button"
              data-app-menu-button
              className="w-9 h-9 flex items-center justify-center rounded-full no-drag cursor-pointer transition-colors duration-150 border-none bg-transparent text-[var(--text-soft)] hover:bg-[var(--surface-alt)]"
              onMouseDown={(event) => event.stopPropagation()}
              onClick={handleOpenAppMenu}
            >
              <svg className="w-[19px] h-[19px]" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="5" cy="12" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="19" cy="12" r="1.8" />
              </svg>
            </button>
          </div>

          {showBookmarksBar && (
            <BookmarksBar
              bookmarks={bookmarks}
              canAddCurrentPage={isBookmarkableUrl(activeTab?.url)}
              currentPage={activeTab ? {
                title: activeTab.title || activeTab.url,
                url: activeTab.url,
                favicon: activeTab.favicon,
              } : null}
              activeTabId={activeTabId}
              onOpenBookmark={handleOpenBookmark}
            />
          )}
        </div>
      </div>
    </div>
  );
};
