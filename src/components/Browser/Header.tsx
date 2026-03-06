import React, { useState, useEffect, useRef, useMemo } from 'react';
import type { Tab } from './types';
import { Omnibox } from './Omnibox';
import { UserMenuButton } from './UserMenuButton';

// Local Assets
import imgRefresh from '../../assets/images/refresh.svg';
import imgForwardArrow from '../../assets/images/forward-arrow.svg';
import imgBackArrow from '../../assets/images/back-arrow.svg';
import imgNewTab from '../../assets/images/new-tab.svg';
import imgClose from '../../assets/images/close.svg';
import imgFavIcon from '../../assets/images/favicon.png';
import imgLogo from '../../assets/images/logo.png';

// Tab 尺寸常量
const TAB_MAX_WIDTH = 240;
const TAB_MIN_WIDTH = 60;
const TAB_COMPACT_WIDTH = 120;
const TAB_HEIGHT = 34;
const NEW_TAB_BUTTON_WIDTH = 36;
const TAB_LEFT_PADDING = 86;
const TAB_RIGHT_PADDING = 32;
const HEADER_BASE_HEIGHT = 78;

interface HeaderProps {
  tabs: Tab[];
  activeTabId: number | null;
  onHeightChange?: (height: number) => void;
  onToggleSidebar?: () => void;
  isSidebarOpen?: boolean;
}

export const Header: React.FC<HeaderProps> = ({ tabs, activeTabId, onHeightChange, onToggleSidebar, isSidebarOpen }) => {
  const [containerWidth, setContainerWidth] = useState(0);
  const [user, setUser] = useState<{ id: string; username: string } | null>(null);
  const tabContainerRef = useRef<HTMLDivElement>(null);
  const headerHeight = HEADER_BASE_HEIGHT;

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

  const isCompact = tabWidth < TAB_COMPACT_WIDTH;
  const isMinimal = tabWidth <= TAB_MIN_WIDTH + 20;
  const activeTab = useMemo(() => tabs.find((tab) => tab.id === activeTabId) || null, [tabs, activeTabId]);

  useEffect(() => {
    window.authAPI?.check().then((result) => {
      if (result.state === 'authenticated' && result.user) {
        setUser(result.user);
      }
    });

    const unsubscribe = window.authAPI?.onStateChanged?.((_, data) => {
      if (data.state === 'authenticated' && data.user) {
        setUser(data.user);
      } else {
        setUser(null);
      }
    });

    return () => {
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    onHeightChange?.(headerHeight);
  }, [headerHeight, onHeightChange]);

  return (
    <div
      className="relative w-full bg-white font-sans select-none draggable-region"
      style={{ height: headerHeight }}
    >
      {/* --- Top Bar (Tabs) --- */}
      <div
        ref={tabContainerRef}
        className="absolute top-0 left-0 right-0 h-[42px] bg-[var(--color-surfaceAlt)] overflow-hidden flex items-end"
      >
        {/* Minimal inset shadow */}
        <div className="absolute inset-0 pointer-events-none" />

        {/* Window Controls - Managed by Electron Main Process */}
        <div className="absolute left-[21px] top-[15px] w-[52px] h-[12px] no-drag pointer-events-none" />

        {/* Tabs List & New Tab Button */}
        <div
          className="flex items-end h-full relative z-10 no-drag"
          style={{ marginLeft: TAB_LEFT_PADDING, marginRight: TAB_RIGHT_PADDING }}
        >
          {tabs.map((tab, index) => {
            const isActive = tab.id === activeTabId;
            return (
              <div
                key={tab.id}
                className={`relative group cursor-pointer transition-all duration-150 ${isActive ? 'z-20' : 'z-10 hover:z-20'}`}
                style={{
                  width: tabWidth,
                  minWidth: TAB_MIN_WIDTH,
                  maxWidth: TAB_MAX_WIDTH,
                  height: TAB_HEIGHT,
                }}
                onClick={() => window.browserAPI?.switchTab(tab.id)}
              >
                {/* Tab Background */}
                <div
                  className={`absolute inset-0 rounded-t-[var(--radius-sm)] transition-colors duration-150 ${
                    isActive
                      ? 'bg-white'
                      : 'bg-transparent hover:bg-[var(--color-surfaceHover)]'
                  }`}
                />

                {/* Tab Content */}
                <div className="absolute inset-0 flex items-center px-3 z-10">
                  {/* Favicon */}
                  <img
                    src={tab.favicon || imgFavIcon}
                    className="w-[16px] h-[16px] flex-shrink-0 rounded-[var(--radius-sm)]"
                    alt="网站图标"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = imgFavIcon;
                    }}
                  />

                  {/* Title */}
                  {!isMinimal && (
                    <span
                      className={`text-[12px] truncate ml-2 flex-1 min-w-0 ${
                        isActive ? 'text-[var(--color-text)]' : 'text-[var(--color-textSecondary)]'
                      }`}
                    >
                      {tab.title || '新标签页'}
                    </span>
                  )}

                  <div
                    className={`w-[18px] h-[18px] rounded-full flex items-center justify-center
                           hover:bg-[var(--color-surfaceHover)] cursor-pointer transition-all duration-100
                           ${
                        isCompact
                          ? 'opacity-0 group-hover:opacity-100'
                          : 'opacity-0 hover:opacity-100'
                      }`}
                    title="关闭标签页"
                    onClick={(e) => {
                      e.stopPropagation();
                      window.browserAPI?.closeTab(tab.id);
                    }}
                  >
                    <img
                      src={imgClose}
                      className="w-[8px] h-[8px]"
                      alt="关闭标签页"
                    />
                  </div>
                </div>

                {/* Divider */}
                {!isActive && index < tabs.length - 1 && tabs[index + 1]?.id !== activeTabId && (
                  <div className="absolute right-0 top-[25%] bottom-[25%] w-[1px] bg-[var(--color-border)] opacity-30 group-hover:opacity-0 transition-opacity" />
                )}
              </div>
            );
          })}

          {/* New Tab Button */}
          <div
            className="mb-[3px] ml-2 shrink-0 w-[28px] h-[28px] flex items-center justify-center rounded-full hover:bg-[var(--color-surfaceHover)] cursor-pointer no-drag z-20"
            title="新建标签页"
            onClick={() => window.browserAPI?.createTab()}
          >
            <img src={imgNewTab} className="w-[12px] h-[12px] opacity-60" alt="新标签页" />
          </div>
        </div>
      </div>

      {/* --- Address Bar Area --- */}
      <div className="absolute top-[42px] left-0 right-0 h-[36px] bg-white border-b border-[var(--color-border)] flex items-center px-[16px]">
        {/* Navigation Controls */}
        <div className="flex items-center space-x-[16px] mr-[16px] no-drag">
          <img
            src={imgBackArrow}
            className="w-[13px] h-[13px] opacity-60 hover:opacity-100 cursor-pointer active:scale-95 transition-transform"
            alt="后退"
            onClick={() => activeTabId && window.browserAPI?.goBack(activeTabId)}
          />
          <img
            src={imgForwardArrow}
            className="w-[13px] h-[13px] opacity-60 hover:opacity-100 cursor-pointer active:scale-95 transition-transform"
            alt="前进"
            onClick={() => activeTabId && window.browserAPI?.goForward(activeTabId)}
          />
          <img
            src={imgRefresh}
            className="w-[14px] h-[14px] opacity-80 hover:opacity-100 cursor-pointer active:rotate-180 transition-transform duration-300"
            alt="刷新"
            onClick={() => activeTabId && window.browserAPI?.reload(activeTabId)}
          />
        </div>

        <Omnibox
          tabs={tabs}
          activeTab={activeTab}
          onNavigate={(url) => {
            if (activeTabId !== null) {
              window.browserAPI?.navigate(activeTabId, url);
            }
          }}
        />

        {/* Sidebar Toggle Button - Minimal */}
        <button
          className={`flex items-center border-none ml-2 px-[10px] py-[5px] rounded-[var(--radius-md)]
           text-[13px] no-drag cursor-pointer transition-colors duration-150
           ${
             isSidebarOpen
               ? 'bg-[var(--color-primaryLight)] text-[var(--color-primary)]'
               : 'text-[var(--color-textSecondary)] hover:bg-[var(--color-surfaceHover)]'
           }`}
          onClick={onToggleSidebar}
        >
          <img src={imgLogo} className="w-[16px] h-[16px] mr-[6px]" alt="浏览器助手标识" />
          <span>询问浏览器助手</span>
        </button>

        {/* User Menu */}
        <UserMenuButton user={user} />
      </div>
    </div>
  );
};
