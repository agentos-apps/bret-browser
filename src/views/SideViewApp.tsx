import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Sidebar } from '@/components/Browser/Sidebar';

export const SideViewApp: React.FC = () => {
  const [sidebarWidth, setSidebarWidth] = useState(620);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [windowWidth, setWindowWidth] = useState<number | null>(null);
  const rafRef = useRef<number | null>(null);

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
    const removeToggle = window.ipcRenderer.on('sidebar:toggle', () => {
      setIsSidebarOpen((prev) => !prev);
    });
    const removeSet = window.ipcRenderer.on('sidebar:set', (_event, payload: { open: boolean }) => {
      if (typeof payload?.open === 'boolean') {
        setIsSidebarOpen(payload.open);
      }
    });
    const removeWindowMetrics = window.ipcRenderer.on(
      'shell:window:metrics',
      (_event, metrics: { width: number; height: number }) => {
        setWindowWidth(metrics.width);
      },
    );

    window.ipcRenderer.send('shell:window:metrics:request');
    window.ipcRenderer.send('shell:sidebar:state:request');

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
      <Sidebar
        width={sidebarWidth}
        isOpen={isSidebarOpen}
        onResize={setSidebarWidth}
        maxWidth={windowWidth ? windowWidth * 0.5 : undefined}
      />
    </div>
  );
};
