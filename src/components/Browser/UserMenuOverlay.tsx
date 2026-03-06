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
  useEffect(() => {
    if (!payload) return;

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (!target.closest('[data-usermenu-overlay]')) {
        onClose();
      }
    };

    const timer = setTimeout(() => {
      document.addEventListener('mousedown', handleClickOutside);
    }, 100);

    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [payload, onClose]);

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

  const menuStyle = useMemo<React.CSSProperties | undefined>(() => {
    if (!payload) return undefined;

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
      className="absolute bg-white rounded-[var(--radius-lg)] border border-[var(--color-border)] overflow-hidden z-50 animate-zoom-in"
      style={{
        ...menuStyle,
        width: payload.rect.width,
      }}
    >
      {/* User Identity Section - Minimal */}
      <div className="px-4 py-3 border-b border-[var(--color-border)] flex items-center space-x-3">
        <div className="w-9 h-9 rounded-full bg-[var(--color-primary)] flex items-center justify-center text-white font-semibold text-sm">
          {payload.user.username.charAt(0).toUpperCase()}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[14px] font-medium text-[var(--color-text)] truncate leading-tight">
            {payload.user.username}
          </div>
          <div className="text-[11px] text-[var(--color-textMuted)]">
            Standard Account
          </div>
        </div>
      </div>

      {/* Menu Actions */}
      <div className="py-1">
        {menuItems.map((item, index) => (
          <button
            key={index}
            className={`w-full px-4 py-2.5 text-left text-[13px] flex items-center space-x-3 transition-all duration-150 ${
              item.disabled
                ? 'text-[var(--color-textMuted)] cursor-not-allowed'
                : 'text-[var(--color-textSecondary)] hover:bg-[var(--color-surfaceHover)] hover:text-[var(--color-text)]'
            }`}
            onClick={() => handleMenuItemClick(item.onClick, item.disabled)}
            disabled={Boolean(item.disabled)}
          >
            <span className={item.disabled ? 'text-[var(--color-textMuted)]' : 'text-[var(--color-textMuted)]'}>
              {item.icon}
            </span>
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      <div className="h-px bg-[var(--color-border)] mx-2" />

      {/* Logout Action */}
      <div className="py-1">
        <button
          className="w-full px-4 py-2.5 text-left text-[13px] text-red-500 hover:bg-red-50 flex items-center space-x-3 transition-all duration-150"
          onClick={handleLogout}
        >
          <span>
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
          </span>
          <span className="font-medium">登出账号</span>
        </button>
      </div>
    </div>
  );
};
