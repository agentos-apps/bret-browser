import React, { useEffect, useMemo } from 'react';
import type { UserMenuPayload } from './omniboxTypes';

interface UserMenuOverlayProps {
  payload: UserMenuPayload | null;
  onClose: () => void;
  onScriptRecordEntry?: () => void;
  scriptRecordLoading?: boolean;
}

export const UserMenuOverlay: React.FC<UserMenuOverlayProps> = ({
  payload,
  onClose,
  onScriptRecordEntry,
  scriptRecordLoading = false,
}) => {
  // 监听点击外部关闭菜单
  useEffect(() => {
    if (!payload) return;

    const handleClickOutside = (event: MouseEvent) => {
      // 如果点击的不是菜单内部，则关闭菜单
      const target = event.target as HTMLElement;
      if (!target.closest('[data-usermenu-overlay]')) {
        onClose();
      }
    };

    // 延迟添加监听器，避免立即触发
    const timer = setTimeout(() => {
      document.addEventListener('mousedown', handleClickOutside);
    }, 100);

    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [payload, onClose]);

  // 监听 ESC 键关闭菜单
  useEffect(() => {
    if (!payload) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [payload, onClose]);

  // 计算菜单位置（使用 payload 中的相对位置）
  const menuStyle = useMemo<React.CSSProperties | undefined>(() => {
    if (!payload) return undefined;

    // payload.rect 是相对于 overlay view 的位置
    return {
      position: 'absolute',
      left: payload.rect.x,
      top: payload.rect.y,
    };
  }, [payload]);

  const handleLogout = () => {
    window.authAPI?.logout();
    onClose();
  };

  const handleMenuItemClick = (action: () => void, disabled = false) => {
    if (disabled) return;
    onClose();
    action();
  };

  if (!payload) return null;

  const menuItems = [
    {
      label: scriptRecordLoading ? '脚本录入中...' : '脚本录入',
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6l4 2m4-2a8 8 0 11-16 0 8 8 0 0116 0z" />
        </svg>
      ),
      disabled: scriptRecordLoading,
      onClick: () => onScriptRecordEntry?.()
    },
    {
      label: '工具管理',
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 4a2 2 0 114 0v1a1 1 0 001 1h3a1 1 0 011 1v3a1 1 0 01-1 1h-1a2 2 0 100 4h1a1 1 0 011 1v3a1 1 0 01-1 1h-3a1 1 0 01-1-1v-1a2 2 0 10-4 0v1a1 1 0 01-1 1H7a1 1 0 01-1-1v-3a1 1 0 00-1-1H4a2 2 0 110-4h1a1 1 0 001-1V7a1 1 0 011-1h3a1 1 0 001-1V4z" />
        </svg>
      ),
      onClick: () => window.browserAPI?.createTab('bret://tools')
    },
    {
      label: '下载管理',
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
        </svg>
      ),
      onClick: () => window.browserAPI?.createTab('bret://downloads')
    },
    {
      label: '历史记录',
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
      onClick: () => window.browserAPI?.createTab('bret://history')
    },
    {
      label: '偏好设置',
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
        </svg>
      ),
      onClick: () => window.browserAPI?.createTab('bret://settings')
    }
  ];

  return (
    <div
      data-usermenu-overlay
      className="absolute bg-white rounded-xl shadow-[0_10px_25px_-5px_rgba(0,0,0,0.1),0_8px_10px_-6px_rgba(0,0,0,0.1)] border border-slate-200 overflow-hidden z-50 animate-zoom-in"
      style={{
        ...menuStyle,
        width: payload.rect.width,
      }}
    >
      {/* User Identity Section */}
      <div className="px-4 py-4 bg-slate-50/50 border-b border-slate-100 flex items-center space-x-3">
        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-blue-500 to-blue-700 flex items-center justify-center text-white font-bold text-lg shadow-inner">
          {payload.user.username.charAt(0).toUpperCase()}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[14px] font-semibold text-slate-800 truncate leading-tight">
            {payload.user.username}
          </div>
          <div className="text-[11px] text-slate-500 uppercase tracking-wider font-medium">
            Standard Account
          </div>
        </div>
      </div>

      {/* Menu Actions */}
      <div className="py-1.5">
        {menuItems.map((item, index) => (
          <button
            key={index}
            className={`w-full px-3.5 py-2.5 text-left text-[13px] flex items-center space-x-3 transition-all duration-150 group ${
              item.disabled
                ? 'text-slate-400 cursor-not-allowed bg-slate-50'
                : 'text-slate-600 hover:bg-blue-50 hover:text-blue-600'
            }`}
            onClick={() => handleMenuItemClick(item.onClick, item.disabled)}
            disabled={Boolean(item.disabled)}
          >
            <span className={`transition-colors ${item.disabled ? 'text-slate-300' : 'text-slate-400 group-hover:text-blue-500'}`}>
              {item.icon}
            </span>
            <span className="font-medium">{item.label}</span>
          </button>
        ))}
      </div>

      <div className="h-px bg-slate-100 mx-2" />

      {/* Logout Action */}
      <div className="py-1.5">
        <button
          className="w-full px-3.5 py-2.5 text-left text-[13px] text-rose-500 hover:bg-rose-50 flex items-center space-x-3 transition-all duration-150 group"
          onClick={handleLogout}
        >
          <span className="text-rose-400 group-hover:text-rose-500">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
          </span>
          <span className="font-semibold">登出账号</span>
        </button>
      </div>
    </div>
  );
};
