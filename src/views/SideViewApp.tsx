import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AgentSidebarFrame } from '@/components/Browser/AgentSidebarFrame';
import { useBrowserPreferences } from '@/settings/browserPreferences';

const SIDEBAR_WIDTH_STORAGE_KEY = 'bret-sidebar-width';
const DEFAULT_SIDEBAR_WIDTH = 620;

function readStoredSidebarWidth() {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 340) {
      return parsed;
    }
  } catch {
    // ignore storage failures
  }
  return DEFAULT_SIDEBAR_WIDTH;
}

export const SideViewApp: React.FC = () => {
  const [sidebarWidth, setSidebarWidth] = useState(() => readStoredSidebarWidth());
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [windowWidth, setWindowWidth] = useState<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const { theme, language } = useBrowserPreferences();

  const updateLayout = useCallback(() => {
    window.browserAPI?.updateLayout({
      sidebarWidth,
      // sidebarOpen is managed by Main process and toggled via IPC.
      // We do not send it back to avoid race conditions/overwrites.
    });
  }, [sidebarWidth]);

  const scheduleLayoutUpdate = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      updateLayout();
    });
  }, [updateLayout]);

  useEffect(() => {
    scheduleLayoutUpdate();
  }, [scheduleLayoutUpdate, sidebarWidth, isSidebarOpen]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(sidebarWidth));
    } catch {
      // ignore storage failures
    }
  }, [sidebarWidth]);

  useEffect(() => {
    if (!windowWidth) return;
    const limit = windowWidth * 0.5;
    setSidebarWidth((currentWidth) => Math.max(340, Math.min(limit, currentWidth)));
  }, [windowWidth]);

  useEffect(() => {
    const removeToggle = window.shellEventAPI.onSidebarToggle(() => {
      setIsSidebarOpen((prev) => !prev);
    });
    const removeSet = window.shellEventAPI.onSidebarSet((payload) => {
      if (typeof payload?.open === 'boolean') {
        setIsSidebarOpen(payload.open);
      }
    });
    const removeWindowMetrics = window.shellEventAPI.onWindowMetrics((metrics) => {
      setWindowWidth(typeof metrics.width === 'number' ? metrics.width : null);
    });

    window.shellEventAPI.requestWindowMetrics();
    window.shellEventAPI.requestSidebarState();

    return () => {
      removeToggle();
      removeSet();
      removeWindowMetrics();
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  return (
    <div className="w-screen h-screen bg-transparent bret-app-shell">
      <AgentSidebarFrame
        width={sidebarWidth}
        isOpen={isSidebarOpen}
        onResize={setSidebarWidth}
        maxWidth={windowWidth ? windowWidth * 0.5 : undefined}
        theme={theme}
        language={language}
      />
    </div>
  );
};
