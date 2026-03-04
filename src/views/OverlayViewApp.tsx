import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { OmniboxOverlayPayload, UserMenuPayload } from '@/components/Browser/omniboxTypes';
import { ScriptRecordingOverlay } from '@/components/Browser/ScriptRecordingOverlay';
import imgLogo from '@/assets/images/logo.png';

export const OverlayViewApp: React.FC = () => {
  const [omnibox, setOmnibox] = useState<OmniboxOverlayPayload | null>(null);
  const [userMenu, setUserMenu] = useState<UserMenuPayload | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [recordingDialogVisible, setRecordingDialogVisible] = useState(false);
  const [windowMetrics, setWindowMetrics] = useState<{ width: number; height: number }>({
    width: Math.max(window.innerWidth || 0, 1),
    height: Math.max(window.innerHeight || 0, 1),
  });

  useEffect(() => {
    const removeOmniboxShow = window.ipcRenderer.on('overlay:omnibox:show', (_event, payload: OmniboxOverlayPayload) => {
      setOmnibox(payload);
      setUserMenu(null);
    });
    const removeOmniboxUpdate = window.ipcRenderer.on(
      'overlay:omnibox:update',
      (_event, payload: OmniboxOverlayPayload) => {
        setOmnibox(payload);
        setUserMenu(null);
      },
    );
    const removeOmniboxHide = window.ipcRenderer.on('overlay:omnibox:hide', () => {
      setOmnibox(null);
      setHoverIndex(null);
    });
    const removeUserMenuShow = window.ipcRenderer.on('overlay:usermenu:show', (_event, payload: UserMenuPayload) => {
      // 用户菜单显示时仅清理 overlay 内部的 omnibox 状态，避免 request-close 回流把菜单边界清空。
      setOmnibox(null);
      setHoverIndex(null);
      setUserMenu(payload);
    });
    const removeUserMenuHide = window.ipcRenderer.on('overlay:usermenu:hide', () => {
      setUserMenu(null);
    });
    const removeWindowMetrics = window.ipcRenderer.on(
      'shell:window:metrics',
      (_event, metrics: { width?: number; height?: number }) => {
        if (typeof metrics?.width === 'number' && typeof metrics?.height === 'number') {
          setWindowMetrics({ width: metrics.width, height: metrics.height });
        }
      },
    );

    window.ipcRenderer.send('shell:window:metrics:request');

    return () => {
      removeOmniboxShow();
      removeOmniboxUpdate();
      removeOmniboxHide();
      removeUserMenuShow();
      removeUserMenuHide();
      removeWindowMetrics();
    };
  }, []);

  const handleRequestClose = useCallback(() => {
    window.browserAPI?.requestOmniboxClose();
  }, []);

  const handleSelectSuggestion = useCallback((url: string) => {
    window.browserAPI?.selectOmniboxSuggestion(url);
  }, []);

  const handleCloseUserMenu = useCallback(() => {
    window.browserAPI?.hideUserMenu();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!omnibox) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        handleRequestClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleRequestClose, omnibox]);

  const panelStyle = useMemo<React.CSSProperties | undefined>(() => {
    if (!omnibox) return undefined;
    return {
      left: omnibox.rect.x,
      top: omnibox.rect.y,
      width: omnibox.rect.width,
    };
  }, [omnibox]);

  const activeIndex = hoverIndex ?? omnibox?.selectedIndex ?? -1;

  return (
    <div
      className={`relative w-screen h-screen bg-transparent ${omnibox || userMenu || recordingDialogVisible ? 'pointer-events-auto' : 'pointer-events-none'}`}
    >
      {omnibox && panelStyle && (
        <div
          className="absolute bg-white border border-gray-200 rounded-xl shadow overflow-hidden z-20"
          style={panelStyle}
          onMouseDown={(e) => e.stopPropagation()}
          onMouseLeave={() => setHoverIndex(null)}
        >
          <div className="py-2"> {/* Inner padding container */}
            {omnibox.suggestions.map((suggestion, index) => (
              <div
                key={suggestion.id}
                className={`flex items-center px-4 h-[48px] cursor-pointer transition-colors duration-75 ${
                  index === activeIndex ? 'bg-[#f1f3f4]' : 'hover:bg-[#f1f3f4]'
                }`}
                onMouseEnter={() => setHoverIndex(index)}
                onClick={() => handleSelectSuggestion(suggestion.url)}
              >
                {/* Icon Placeholder (optional) */}
                <div className="mr-3 text-[#5f6368] flex-shrink-0">
                  {suggestion.url.startsWith('bret://') ||
                  /\/new-tab\.html/.test(suggestion.url) ? (
                    <img src={imgLogo} className="w-4 h-4 opacity-80" alt="Bret" />
                  ) : (
                    <>
                      {suggestion.kind === 'search' && (
                        <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                          <path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z" />
                        </svg>
                      )}
                      {suggestion.kind === 'url' && (
                        <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z" />
                        </svg>
                      )}
                      {suggestion.kind === 'history' && (
                        <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                          <path d="M13 3a9 9 0 0 0-9 9H1l3.89 3.89.07.14L9 12H6c0-3.87 3.13-7 7-7s7 3.13 7 7-3.13 7-7 7c-1.93 0-3.68-.79-4.94-2.06l-1.42 1.42C8.27 19.99 10.51 21 13 21c4.97 0 9-4.97 9-9s-4.03-9-9-9zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z" />
                        </svg>
                      )}
                      {suggestion.kind === 'tab' && (
                        <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                          <path d="M21 3H3c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H3V5h18v14zM19 7H5v10h14V7z" />
                        </svg>
                      )}
                    </>
                  )}
                </div>

                <div className="flex-1 min-w-0 flex flex-col justify-center">
                  <div className="text-[#202124] text-[14px] truncate leading-tight">{suggestion.label}</div>
                  {suggestion.meta && (
                    <div className="text-[#5f6368] text-[12px] truncate leading-tight mt-0.5">{suggestion.meta}</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <ScriptRecordingOverlay
        userMenu={userMenu}
        windowMetrics={windowMetrics}
        hasOmniboxOverlay={Boolean(omnibox)}
        onCloseUserMenu={handleCloseUserMenu}
        onDialogVisibleChange={setRecordingDialogVisible}
      />
    </div>
  );
};
