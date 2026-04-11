import React, { useEffect, useMemo } from 'react';
import type { OmniboxEditMenuPayload } from './omniboxTypes';
import { useI18n } from '@/settings/browserPreferences';

const MENU_WIDTH = 148;
const MENU_HEIGHT = 78;

export function resolveOmniboxEditMenuBounds(
  payload: OmniboxEditMenuPayload,
  viewport: { width: number; height: number },
) {
  const viewportWidth = Math.max(viewport.width || 0, 1);
  const viewportHeight = Math.max(viewport.height || 0, 1);
  const width = MENU_WIDTH;
  const height = MENU_HEIGHT;
  const x = Math.min(Math.max(payload.rect.x, 12), Math.max(viewportWidth - width - 12, 12));
  const y = Math.min(Math.max(payload.rect.y, 12), Math.max(viewportHeight - height - 12, 12));
  return { x, y, width, height };
}

type OmniboxEditMenuOverlayProps = {
  payload: OmniboxEditMenuPayload | null;
  viewport: { width: number; height: number };
  onClose: () => void;
  contained?: boolean;
  containerOrigin?: { x: number; y: number } | null;
};

export function OmniboxEditMenuOverlay({
  payload,
  viewport,
  onClose,
  contained = false,
  containerOrigin = null,
}: OmniboxEditMenuOverlayProps) {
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
    const bounds = resolveOmniboxEditMenuBounds(payload, viewport);
    return {
      left: bounds.x,
      top: bounds.y,
      width: bounds.width,
      height: bounds.height,
    };
  }, [payload, viewport]);

  if (!payload) return null;

  return (
    <div
      className={contained ? 'absolute inset-0 z-[70]' : 'fixed inset-0 z-[70]'}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="absolute rounded-[12px] border border-[rgba(213,220,233,0.95)] bg-white/98 p-1 shadow-[0_18px_40px_rgba(15,23,42,0.16)] backdrop-blur-[28px]"
        style={menuStyle ? {
          ...menuStyle,
          left: contained ? Number(menuStyle.left ?? 0) - Math.round(containerOrigin?.x ?? 0) : menuStyle.left,
          top: contained ? Number(menuStyle.top ?? 0) - Math.round(containerOrigin?.y ?? 0) : menuStyle.top,
        } : undefined}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          disabled={!payload.canCopy}
          className="w-full h-[34px] px-3 rounded-[8px] text-left text-[13px] text-[var(--text)] border-none bg-transparent transition-colors hover:bg-[rgba(32,93,234,0.08)] disabled:text-[rgba(148,163,184,0.95)] disabled:hover:bg-transparent"
          onClick={() => {
            window.browserAPI?.performOmniboxEditAction('copy');
            onClose();
          }}
        >
          {t('omniboxMenu.copy')}
        </button>
        <button
          type="button"
          className="w-full h-[34px] px-3 rounded-[8px] text-left text-[13px] text-[var(--text)] border-none bg-transparent transition-colors hover:bg-[rgba(32,93,234,0.08)]"
          onClick={() => {
            window.browserAPI?.performOmniboxEditAction('paste');
            onClose();
          }}
        >
          {t('omniboxMenu.paste')}
        </button>
      </div>
    </div>
  );
}
