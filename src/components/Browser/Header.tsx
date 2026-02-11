import React, { useState, useEffect, useRef, useMemo } from 'react';
import type { Tab } from './types';
import { Omnibox } from './Omnibox';
import { TooltipAnchor } from './TooltipAnchor';
import { TooltipProvider } from './TooltipContext';
import { UserMenuButton } from './UserMenuButton';

// Local Assets
import imgRefresh from '../../assets/images/refresh.svg';
import imgForwardArrow from '../../assets/images/forward-arrow.svg';
import imgBackArrow from '../../assets/images/back-arrow.svg';
import imgNewTab from '../../assets/images/new-tab.svg';
import imgClose from '../../assets/images/close.svg';
import imgFavIcon from '../../assets/images/favicon.png';
import imgLogo from '../../assets/images/logo.png';

// Tab 尺寸常量 (参考 Chrome)
const TAB_MAX_WIDTH = 240;    // 最大宽度
const TAB_MIN_WIDTH = 60;     // 最小宽度 (只显示 favicon)
const TAB_COMPACT_WIDTH = 120; // 紧凑模式阈值 (隐藏关闭按钮)
const TAB_HEIGHT = 34;
const NEW_TAB_BUTTON_WIDTH = 36; // 新建 tab 按钮的宽度（包含 margin）
const TAB_LEFT_PADDING = 86;  // 左侧 traffic lights 区域
const TAB_RIGHT_PADDING = 32; // 右侧边距
const HEADER_BASE_HEIGHT = 78;

interface HeaderProps {
  tabs: Tab[];
  activeTabId: number | null;
  onHeightChange?: (height: number) => void;
  onToggleSidebar?: () => void;
}

export const Header: React.FC<HeaderProps> = ({ tabs, activeTabId, onHeightChange, onToggleSidebar }) => {
  // Total Height = 42px (Tabs) + 36px (Address Bar) = 78px
  const [containerWidth, setContainerWidth] = useState(0);
  const [user, setUser] = useState<{ id: string; username: string } | null>(null);
  const tabContainerRef = useRef<HTMLDivElement>(null);
  const headerHeight = HEADER_BASE_HEIGHT;
  const headerRef = useRef<HTMLDivElement>(null);

  // 监听容器宽度变化
  useEffect(() => {
    const container = tabContainerRef.current;
    if (!container) return;

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerWidth(entry.contentRect.width);
      }
    });

    resizeObserver.observe(container);
    // 初始化宽度
    setContainerWidth(container.offsetWidth);

    return () => resizeObserver.disconnect();
  }, []);

  // 计算每个 tab 的宽度
  const tabWidth = useMemo(() => {
    if (tabs.length === 0) return TAB_MAX_WIDTH;

    // 可用于 tabs 的宽度 = 容器宽度 - 新建 tab 按钮宽度 - 左右 padding
    const availableWidth = containerWidth - NEW_TAB_BUTTON_WIDTH - TAB_LEFT_PADDING - TAB_RIGHT_PADDING;

    // 理想宽度 = 可用宽度 / tab 数量
    const idealWidth = availableWidth / tabs.length;

    // 限制在 min 和 max 之间
    return Math.max(TAB_MIN_WIDTH, Math.min(TAB_MAX_WIDTH, idealWidth));
  }, [containerWidth, tabs.length]);

  // 判断是否为紧凑模式（宽度较小时）
  const isCompact = tabWidth < TAB_COMPACT_WIDTH;
  // 判断是否为最小模式（只显示 favicon）
  const isMinimal = tabWidth <= TAB_MIN_WIDTH + 20;
  const activeTab = useMemo(() => tabs.find((tab) => tab.id === activeTabId) || null, [tabs, activeTabId]);

  // 监听认证状态变化
  useEffect(() => {
    // 初始化时检查认证状态
    window.authAPI?.check().then((result) => {
      if (result.state === 'authenticated' && result.user) {
        console.log('result.user', result.user);
        setUser(result.user);
      }
    });

    // 监听认证状态变化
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
      ref={headerRef}
      className="relative w-full bg-white font-sans select-none draggable-region"
      style={{ height: headerHeight }}
    >
      <TooltipProvider containerRef={headerRef}>
        {/* --- Top Bar (Tabs) --- */}
        <div
          ref={tabContainerRef}
          className="absolute top-0 left-0 right-0 h-[42px] bg-[#dfe1e5] rounded-t-[10px] overflow-hidden flex items-end"
        >
          {/* Shadow Overlay */}
          <div className="absolute inset-0 pointer-events-none shadow-[inset_0px_0.5px_0.5px_0px_rgba(255,255,255,0.75)]" />

          {/* Window Controls (Mac Traffic Lights) - Managed by Electron Main Process */}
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
                  {/* Tab Background - Active 状态使用白色圆角背景 */}
                  <div
                    className={`absolute inset-0 rounded-t-[8px] transition-colors duration-150 ${isActive
                        ? 'bg-white'
                        : 'bg-transparent hover:bg-[#e8eaed]'
                      }`}
                  />

                  {/* Tab Content */}
                  <div className="absolute inset-0 flex items-center px-3 z-10">
                    {/* Favicon - 使用网站的 favicon，如果没有则使用默认图标 */}
                    <img
                      src={tab.favicon || imgFavIcon}
                      className="w-[16px] h-[16px] flex-shrink-0 rounded-sm"
                      alt="网站图标"
                      onError={(e) => {
                        // 加载失败时使用默认图标
                        (e.target as HTMLImageElement).src = imgFavIcon;
                      }}
                    />

                    {/* Title - 在最小模式下隐藏 */}
                    {!isMinimal && (
                      <span
                        className={`text-[12px] truncate ml-2 flex-1 min-w-0 ${isActive ? 'text-[#3c4043]' : 'text-[#5f6368]'
                          }`}
                      >
                        {tab.title || '新标签页'}
                      </span>
                    )}

                    {/* Close Button - 紧凑模式下 hover 时显示，正常模式下始终可见 */}
                    <TooltipAnchor label="关闭标签页" className="ml-1 flex-shrink-0">
                      <div
                        className={`w-[18px] h-[18px] rounded-full flex items-center justify-center
                           hover:bg-[#0001] active:bg-[#0002] cursor-pointer transition-all duration-100
                           ${isCompact
                            ? 'opacity-0 group-hover:opacity-100'
                            : 'opacity-60 hover:opacity-100'
                          }`}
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
                    </TooltipAnchor>
                  </div>

                  {/* Divider (分隔线 - 仅在非 active 且下一个也非 active 时显示) */}
                  {!isActive && index < tabs.length - 1 && tabs[index + 1]?.id !== activeTabId && (
                    <div className="absolute right-0 top-[25%] bottom-[25%] w-[1px] bg-[#80868b] opacity-30 group-hover:opacity-0 transition-opacity" />
                  )}
                </div>
              );
            })}

            {/* New Tab Button - 紧跟最后一个 tab */}
            <TooltipAnchor label="新建标签页" className="mb-[3px] ml-2 shrink-0">
              <div
                className="w-[28px] h-[28px] flex items-center justify-center rounded-full hover:bg-[#e8eaed] cursor-pointer no-drag z-20"
                onClick={() => window.browserAPI?.createTab()}
              >
                <img src={imgNewTab} className="w-[12px] h-[12px] opacity-70" alt="新标签页" />
              </div>
            </TooltipAnchor>
          </div>
        </div>

        {/* --- Address Bar Area --- */}
        <div className="absolute top-[42px] left-0 right-0 h-[36px] bg-white border-b border-[#dbdcdd] flex items-center px-[16px]">
          {/* Navigation Controls */}
          <div className="flex items-center space-x-[16px] mr-[16px] no-drag">
            <TooltipAnchor label="后退">
              <img
                src={imgBackArrow}
                className="w-[13px] h-[13px] opacity-60 hover:opacity-100 cursor-pointer active:scale-95 transition-transform"
                alt="后退"
                onClick={() => activeTabId && window.browserAPI?.goBack(activeTabId)}
              />
            </TooltipAnchor>
            <TooltipAnchor label="前进">
              <img
                src={imgForwardArrow}
                className="w-[13px] h-[13px] opacity-60 hover:opacity-100 cursor-pointer active:scale-95 transition-transform"
                alt="前进"
                onClick={() => activeTabId && window.browserAPI?.goForward(activeTabId)}
              />
            </TooltipAnchor>
            <TooltipAnchor label="刷新">
              <img
                src={imgRefresh}
                className="w-[14px] h-[14px] opacity-80 hover:opacity-100 cursor-pointer active:rotate-180 transition-transform duration-300"
                alt="刷新"
                onClick={() => activeTabId && window.browserAPI?.reload(activeTabId)}
              />
            </TooltipAnchor>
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
            className="flex items-center border-none px-[10px] py-[5px] rounded-xl text-[#5f6368] text-[13px] no-drag cursor-pointer transition-colors duration-150 hover:bg-[#f1f3f4] active:bg-[#e8eaed]"
            onClick={onToggleSidebar}
          >
            <img src={imgLogo} className="w-[16px] h-[16px] mr-[6px]" alt="浏览器助手标识" />
            <span>询问浏览器助手</span>
          </button>

          {/* 用户菜单 */}
          <UserMenuButton user={user} />
        </div>
      </TooltipProvider>
    </div>
  );
};
