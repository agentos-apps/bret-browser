import React, { useState, useEffect, useRef, useMemo } from 'react';
import type { Tab } from './types';
import { Omnibox } from './Omnibox';
import { UserMenuButton } from './UserMenuButton';
import imgRefresh from '../../assets/images/refresh.svg';
import imgForwardArrow from '../../assets/images/forward-arrow.svg';
import imgBackArrow from '../../assets/images/back-arrow.svg';
import imgNewTab from '../../assets/images/new-tab.svg';
import imgClose from '../../assets/images/close.svg';
import imgFavIcon from '../../assets/images/favicon.png';
import imgLogo from '../../assets/images/logo.png';

const TAB_MAX_WIDTH = 240;
const TAB_MIN_WIDTH = 60;
const TAB_COMPACT_WIDTH = 120;
const TAB_HEIGHT = 34;
const NEW_TAB_BUTTON_WIDTH = 36;
const TAB_LEFT_PADDING = 86;
const TAB_RIGHT_PADDING = 32;
const HEADER_BASE_HEIGHT = 96;
const TAB_STRIP_HEIGHT = 42;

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

  const handleHeaderMouseDownCapture = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('[data-user-menu-button]')) return;
    window.browserAPI?.hideUserMenu();
  };

  return (
    <div
      className="relative w-full h-full font-sans select-none draggable-region"
      onMouseDownCapture={handleHeaderMouseDownCapture}
    >
      <div className="relative h-full overflow-hidden">
        <div
          ref={tabContainerRef}
          className="absolute top-0 left-0 right-0 px-3 overflow-hidden flex items-end bg-[linear-gradient(180deg,rgba(247,249,252,0.98),rgba(238,243,250,0.92))]"
          style={{ height: TAB_STRIP_HEIGHT }}
        >
          <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_top_right,rgba(31,111,235,0.1),transparent_28%)]" />
          <div className="absolute left-[21px] top-[13px] w-[52px] h-[12px] no-drag pointer-events-none" />

          <div
            className="flex items-end h-full relative z-10 no-drag"
            style={{ marginLeft: TAB_LEFT_PADDING, marginRight: TAB_RIGHT_PADDING }}
          >
            {tabs.map((tab, index) => {
              const isActive = tab.id === activeTabId;
              return (
                <div
                  key={tab.id}
                  className={`relative group cursor-pointer transition-all duration-200 ease-out ${
                    isActive ? 'z-20' : 'z-10 hover:z-20 hover:bg-white/12'
                  }`}
                  style={{
                    width: tabWidth,
                    minWidth: TAB_MIN_WIDTH,
                    maxWidth: TAB_MAX_WIDTH,
                    height: TAB_HEIGHT,
                  }}
                  onClick={() => window.browserAPI?.switchTab(tab.id)}
                >
                  <div
                    className={`absolute inset-0 rounded-t-[16px] border transition-all duration-200 ease-out ${
                      isActive
                        ? 'bg-white border-white/90 shadow-[0_10px_26px_rgba(15,23,42,0.14)]'
                        : 'bg-white/88 border-white/0 group-hover:bg-white/88 group-hover:border-white/80 group-hover:shadow-[0_8px_20px_rgba(15,23,42,0.08)]'
                    }`}
                  />

                  <div className="absolute inset-0 flex items-center px-3 z-10">
                    <img
                      src={tab.favicon || imgFavIcon}
                      className={`w-[16px] h-[16px] flex-shrink-0 rounded-[6px] transition-transform duration-200 ${
                        isActive ? 'scale-100' : 'group-hover:scale-105'
                      }`}
                      alt="网站图标"
                      onError={(e) => {
                        (e.target as HTMLImageElement).src = imgFavIcon;
                      }}
                    />

                    {!isMinimal && (
                      <span
                        className={`text-[12px] truncate ml-2 flex-1 min-w-0 transition-colors duration-200 ${
                          isActive
                            ? 'text-[var(--text)] font-medium'
                            : 'text-[color:rgba(51,65,85,0.82)] group-hover:text-[var(--text)]'
                        }`}
                      >
                        {tab.title || '新标签页'}
                      </span>
                    )}

                    <div
                      className={`w-[20px] h-[20px] rounded-full flex items-center justify-center cursor-pointer transition-all duration-150 ${
                        isActive
                          ? 'opacity-100 hover:bg-[var(--surface-soft)]'
                          : 'opacity-72 group-hover:opacity-100 hover:bg-white/85'
                      }`}
                      title="关闭标签页"
                      onClick={(e) => {
                        e.stopPropagation();
                        window.browserAPI?.closeTab(tab.id);
                      }}
                    >
                      <img
                        src={imgClose}
                        className={`w-[9px] h-[9px] transition-opacity duration-150 ${
                          isActive ? 'opacity-70' : 'opacity-55 group-hover:opacity-70'
                        }`}
                        alt="关闭标签页"
                      />
                    </div>
                  </div>

                  {!isActive && index < tabs.length - 1 && tabs[index + 1]?.id !== activeTabId && (
                    <div className="absolute right-0 top-[24%] bottom-[24%] w-[1px] bg-[rgba(123,138,163,0.24)] opacity-100 group-hover:opacity-0 transition-opacity duration-200" />
                  )}
                </div>
              );
            })}

            <div
              className="mb-[3px] ml-2 shrink-0 w-[30px] h-[30px] flex items-center justify-center rounded-full bg-white/20 hover:bg-white/80 cursor-pointer no-drag z-20 border border-transparent hover:border-white/80 hover:shadow-[0_6px_16px_rgba(15,23,42,0.08)] transition-all duration-200"
              title="新建标签页"
              onClick={() => window.browserAPI?.createTab()}
            >
              <img src={imgNewTab} className="w-[12px] h-[12px] opacity-70 transition-opacity duration-200 hover:opacity-100" alt="新标签页" />
            </div>
          </div>
        </div>

        <div className="absolute left-0 right-0 bottom-0 bg-white" style={{ top: TAB_STRIP_HEIGHT }}>
          <div className="h-full flex items-center px-[16px] gap-3">
            <div className="flex items-center gap-2 no-drag">
              {[{ icon: imgBackArrow, alt: '后退', action: () => activeTabId && window.browserAPI?.goBack(activeTabId) }, { icon: imgForwardArrow, alt: '前进', action: () => activeTabId && window.browserAPI?.goForward(activeTabId) }, { icon: imgRefresh, alt: '刷新', action: () => activeTabId && window.browserAPI?.reload(activeTabId) }].map((item) => (
                <button
                  key={item.alt}
                  type="button"
                  className="w-8 h-8 flex items-center justify-center rounded-full border border-transparent bg-transparent hover:bg-[var(--surface-soft)]"
                  onClick={item.action}
                >
                  <img src={item.icon} className="w-[13px] h-[13px] opacity-70" alt={item.alt} />
                </button>
              ))}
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

            <button
              className={`flex items-center border ml-1 px-[12px] py-[7px] rounded-[12px] text-[13px] no-drag cursor-pointer transition-colors duration-150 ${
                isSidebarOpen
                  ? 'bg-[var(--primary-soft)] text-[var(--primary)] border-[#bfd1ff]'
                  : 'bg-white/72 text-[var(--text-soft)] border-[var(--line)] hover:bg-[var(--surface-alt)]'
              }`}
              onClick={onToggleSidebar}
            >
              <img src={imgLogo} className="w-[16px] h-[16px] mr-[7px]" alt="浏览器助手标识" />
              <span>浏览器助手</span>
            </button>

            <UserMenuButton user={user} />
          </div>
        </div>
      </div>
    </div>
  );
};
