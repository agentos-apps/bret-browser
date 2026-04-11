import React, { useEffect, useMemo } from 'react';
import type { UserMenuPayload } from './omniboxTypes';
import { useI18n } from '@/settings/browserPreferences';

export const USER_MENU_WIDTH = 248;
export const USER_MENU_MAX_HEIGHT = 420;

export function resolveUserMenuBounds(
  payload: UserMenuPayload,
  viewport: { width: number; height: number },
) {
  const viewportWidth = Math.max(viewport.width || 0, 1);
  const viewportHeight = Math.max(viewport.height || 0, 1);
  const width = USER_MENU_WIDTH;
  const height = Math.min(Math.max(payload.rect.height || 0, 1), USER_MENU_MAX_HEIGHT);
  const x = Math.min(Math.max(payload.rect.x, 12), Math.max(viewportWidth - width - 12, 12));
  const y = Math.min(Math.max(payload.rect.y, 12), Math.max(viewportHeight - height - 12, 12));

  return { x, y, width, height };
}

interface UserMenuOverlayProps {
  payload: UserMenuPayload | null;
  viewport?: { width: number; height: number };
  onClose: () => void;
  onScriptRecordEntry?: () => void;
  scriptRecordLoading?: boolean;
  contained?: boolean;
}

export const UserMenuOverlay: React.FC<UserMenuOverlayProps> = ({
  payload,
  viewport,
  onClose,
  onScriptRecordEntry,
  scriptRecordLoading = false,
  contained = false,
}) => {
  const { t } = useI18n();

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

    const bounds = resolveUserMenuBounds(payload, {
      width: Math.max(Math.round(viewport?.width || 0), Math.round(window.innerWidth || 0), 1),
      height: Math.max(Math.round(viewport?.height || 0), Math.round(window.innerHeight || 0), 1),
    });

    return {
      position: 'absolute',
      left: contained ? 0 : bounds.x,
      top: contained ? 0 : bounds.y,
      width: bounds.width,
      maxHeight: bounds.height,
    };
  }, [contained, payload, viewport?.height, viewport?.width]);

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
      label: scriptRecordLoading ? t('userMenu.scriptRecordingLoading') : t('userMenu.scriptRecording'),
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6l4 2m4-2a8 8 0 11-16 0 8 8 0 0116 0z" />
        </svg>
      ),
      disabled: scriptRecordLoading,
      onClick: () => onScriptRecordEntry?.()
    },
    {
      label: t('userMenu.tools'),
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 4a2 2 0 114 0v1a1 1 0 001 1h3a1 1 0 011 1v3a1 1 0 01-1 1h-1a2 2 0 100 4h1a1 1 0 011 1v3a1 1 0 01-1 1h-3a1 1 0 01-1-1v-1a2 2 0 10-4 0v1a1 1 0 01-1 1H7a1 1 0 01-1-1v-3a1 1 0 00-1-1H4a2 2 0 110-4h1a1 1 0 001-1V7a1 1 0 011-1h3a1 1 0 001-1V4z" />
        </svg>
      ),
      onClick: () => window.browserAPI?.createTab('bret://tools')
    },
    {
      label: t('userMenu.downloads'),
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
        </svg>
      ),
      onClick: () => window.browserAPI?.createTab('bret://downloads')
    },
    {
      label: t('userMenu.history'),
      icon: (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
      onClick: () => window.browserAPI?.createTab('bret://history')
    },
    {
      label: t('userMenu.settings'),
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
      className={contained ? 'absolute inset-0 z-50' : 'fixed inset-0 z-50'}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        data-usermenu-overlay
        className="absolute isolate rounded-[24px] animate-zoom-in"
        style={menuStyle}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="relative overflow-hidden rounded-[24px] border border-white/85 backdrop-blur-[32px] bg-[linear-gradient(135deg,rgba(255,255,255,0.94),rgba(244,248,254,0.96))]">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(255,255,255,0.32),transparent_34%),linear-gradient(180deg,rgba(255,255,255,0.32),rgba(255,255,255,0))]" />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-white/55" />

          {/* User Identity Section - Minimal */}
          <div className="relative px-5 py-4 border-b border-[rgba(215,221,234,0.7)] bg-[rgba(255,255,255,0.18)] flex items-center space-x-3">
            <div className="w-10 h-10 rounded-full bg-[linear-gradient(135deg,#1f6feb,#174bb4)] flex items-center justify-center text-white font-semibold text-sm shadow-[var(--shadow-sm)]">
              {payload.user.username.charAt(0).toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[14px] font-medium text-[var(--text)] truncate leading-tight">
                {payload.user.username}
              </div>
              <div className="text-[11px] text-[var(--text-faint)]">
                {t('userMenu.workspace')}
              </div>
            </div>
          </div>

          <div className="relative max-h-[420px] overflow-y-auto py-2">
            {menuItems.map((item, index) => (
              <button
                key={index}
                className={`w-full px-5 py-3 text-left text-[13px] flex items-center space-x-3 transition-all duration-150 border-none rounded-none ${
                  item.disabled
                    ? 'text-[var(--text-faint)] cursor-not-allowed bg-transparent'
                    : 'text-[var(--text-soft)] hover:bg-[rgba(238,243,250,0.8)] hover:text-[var(--text)] bg-transparent'
                }`}
                onClick={() => handleMenuItemClick(item.onClick, item.disabled)}
                disabled={Boolean(item.disabled)}
              >
                <span className="text-[var(--text-faint)]">
                  {item.icon}
                </span>
                <span>{item.label}</span>
              </button>
            ))}
          </div>

          <div className="relative h-px bg-[rgba(215,221,234,0.72)] mx-3" />

          <div className="relative py-2">
            <button
              className="w-full px-5 py-3 text-left text-[13px] text-[var(--danger)] hover:bg-[var(--danger-soft)] flex items-center space-x-3 transition-all duration-150 border-none rounded-none bg-transparent"
              onClick={handleLogout}
            >
              <span>
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                </svg>
              </span>
              <span className="font-medium">{t('userMenu.logout')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
