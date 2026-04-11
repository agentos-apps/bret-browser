import React, { useEffect, useMemo } from 'react';
import type { AppMenuPayload } from './omniboxTypes';
import { useI18n } from '@/settings/browserPreferences';

const APP_MENU_WIDTH = 224;
const APP_MENU_MAX_HEIGHT = 320;

export function resolveAppMenuBounds(
  payload: AppMenuPayload,
  viewport: { width: number; height: number },
) {
  const viewportWidth = Math.max(viewport.width || 0, 1);
  const viewportHeight = Math.max(viewport.height || 0, 1);
  const width = APP_MENU_WIDTH;
  const height = Math.min(Math.max(payload.rect.height || 0, 1), APP_MENU_MAX_HEIGHT);
  const x = Math.min(Math.max(payload.rect.x, 12), Math.max(viewportWidth - width - 12, 12));
  const y = Math.min(Math.max(payload.rect.y, 12), Math.max(viewportHeight - height - 12, 12));
  return { x, y, width, height };
}

type AppMenuOverlayProps = {
  payload: AppMenuPayload | null;
  viewport?: { width: number; height: number };
  onClose: () => void;
};

const itemClass =
  'w-full px-4 py-[11px] text-left text-[13px] text-[var(--text-soft)] hover:bg-[var(--surface-soft)] hover:text-[var(--text)] flex items-center gap-3 transition-all duration-150 border-none rounded-none bg-transparent';

export const AppMenuOverlay: React.FC<AppMenuOverlayProps> = ({
  payload,
  viewport,
  onClose,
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
  }, [onClose, payload]);

  const menuStyle = useMemo<React.CSSProperties | undefined>(() => {
    if (!payload) return undefined;
    const bounds = resolveAppMenuBounds(payload, {
      width: Math.max(Math.round(viewport?.width || 0), Math.round(window.innerWidth || 0), 1),
      height: Math.max(Math.round(viewport?.height || 0), Math.round(window.innerHeight || 0), 1),
    });
    return {
      position: 'absolute',
      left: bounds.x,
      top: bounds.y,
      width: bounds.width,
      maxHeight: bounds.height,
    };
  }, [payload, viewport?.height, viewport?.width]);

  if (!payload) return null;

  const items = [
    {
      label: t('appMenu.newTab'),
      onClick: () => window.browserAPI?.createTab(),
      icon: (
        <svg className="w-[16px] h-[16px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path strokeLinecap="round" d="M12 5v14M5 12h14" />
        </svg>
      ),
    },
    {
      label: t('appMenu.history'),
      onClick: () => window.browserAPI?.createTab('bret://history'),
      icon: (
        <svg className="w-[16px] h-[16px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 12a8 8 0 108-8 8.4 8.4 0 00-5.7 2.2" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v4h4M12 8v4l3 2" />
        </svg>
      ),
    },
    {
      label: t('appMenu.downloads'),
      onClick: () => window.browserAPI?.createTab('bret://downloads'),
      icon: (
        <svg className="w-[16px] h-[16px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v10m0 0l4-4m-4 4l-4-4M5 19h14" />
        </svg>
      ),
    },
    {
      label: t('appMenu.settings'),
      onClick: () => window.browserAPI?.createTab('bret://settings'),
      icon: (
        <svg className="w-[16px] h-[16px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path strokeLinecap="round" strokeLinejoin="round" d="M10.3 4.3c.4-1.7 2.9-1.7 3.4 0a1.7 1.7 0 002.5 1.1c1.5-.9 3.3.8 2.4 2.4a1.7 1.7 0 001 2.5c1.8.4 1.8 2.9 0 3.4a1.7 1.7 0 00-1.1 2.5c.9 1.5-.8 3.3-2.4 2.4a1.7 1.7 0 00-2.5 1c-.4 1.8-2.9 1.8-3.4 0a1.7 1.7 0 00-2.5-1.1c-1.5.9-3.3-.8-2.4-2.4a1.7 1.7 0 00-1-2.5c-1.8-.4-1.8-2.9 0-3.4a1.7 1.7 0 001.1-2.5c-.9-1.5.8-3.3 2.4-2.4a1.7 1.7 0 002.5-1z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      ),
    },
    {
      label: t('appMenu.reconnectAgentOS'),
      onClick: () => {
        void window.browserAPI?.reconnectAgentOS()
      },
      icon: (
        <svg className="w-[16px] h-[16px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path strokeLinecap="round" strokeLinejoin="round" d="M20 11a8 8 0 10-2.34 5.66" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M20 5v6h-6" />
        </svg>
      ),
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="absolute isolate rounded-[18px] overflow-hidden border border-[color-mix(in_srgb,var(--surface-strong)_72%,white_10%)] bg-[color-mix(in_srgb,var(--surface)_94%,transparent_6%)] shadow-[0_18px_40px_rgba(15,23,42,0.22)] backdrop-blur-[22px]"
        style={menuStyle}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="py-1">
          <button type="button" className={itemClass} onClick={() => { onClose(); items[0].onClick(); }}>
            <span className="text-[var(--text-soft)]">{items[0].icon}</span>
            <span>{items[0].label}</span>
          </button>
          <div className="mx-3 my-1 h-px bg-[color-mix(in_srgb,var(--surface-strong)_70%,transparent_30%)]" />
          <button type="button" className={itemClass} onClick={() => { onClose(); items[1].onClick(); }}>
            <span className="text-[var(--text-soft)]">{items[1].icon}</span>
            <span>{items[1].label}</span>
          </button>
          <button type="button" className={itemClass} onClick={() => { onClose(); items[2].onClick(); }}>
            <span className="text-[var(--text-soft)]">{items[2].icon}</span>
            <span>{items[2].label}</span>
          </button>
          <div className="mx-3 my-1 h-px bg-[color-mix(in_srgb,var(--surface-strong)_70%,transparent_30%)]" />
          <button type="button" className={itemClass} onClick={() => { onClose(); items[3].onClick(); }}>
            <span className="text-[var(--text-soft)]">{items[3].icon}</span>
            <span>{items[3].label}</span>
          </button>
          <div className="mx-3 my-1 h-px bg-[color-mix(in_srgb,var(--surface-strong)_70%,transparent_30%)]" />
          <button type="button" className={itemClass} onClick={() => { onClose(); items[4].onClick(); }}>
            <span className="text-[var(--text-soft)]">{items[4].icon}</span>
            <span>{items[4].label}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
