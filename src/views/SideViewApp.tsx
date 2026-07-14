import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AgentSidebarFrame } from '@/components/Browser/AgentSidebarFrame';
import { useTabs } from '@/hooks/useTabs';
import { useBrowserPreferences } from '@/settings/browserPreferences';
import { createAgentPageContext, type AgentSidebarResumeIntent } from '../../shared/agentPageContext';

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
  const [resumeIntent, setResumeIntent] = useState<AgentSidebarResumeIntent | null>(null);
  const rafRef = useRef<number | null>(null);
  const { theme, language } = useBrowserPreferences();
  const { tabs, activeTabId } = useTabs();
  const activeTab = tabs.find((tab) => tab.id === activeTabId);
  const activePageContext = useMemo(() => createAgentPageContext(activeTab), [
    activeTab?.id,
    activeTab?.url,
    activeTab?.title,
    activeTab?.favicon,
    activeTab?.loadingState,
  ]);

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
    const removeResume = window.shellEventAPI.onAgentSidebarResume((intent) => {
      if (intent?.intentId) setResumeIntent(intent);
    });
    const removeWindowMetrics = window.shellEventAPI.onWindowMetrics((metrics) => {
      setWindowWidth(typeof metrics.width === 'number' ? metrics.width : null);
    });

    window.shellEventAPI.requestWindowMetrics();
    window.shellEventAPI.requestSidebarState();

    return () => {
      removeToggle();
      removeSet();
      removeResume();
      removeWindowMetrics();
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.data?.type !== 'bret:sidebar-resume:consumed') return;
      const intentId = typeof event.data.intentId === 'string' ? event.data.intentId : '';
      setResumeIntent((current) => current?.intentId === intentId ? null : current);
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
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
        activePageContext={activePageContext}
        resumeIntent={resumeIntent}
      />
    </div>
  );
};
