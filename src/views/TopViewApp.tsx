import React, { useCallback, useEffect, useState } from 'react';
import { Header } from '../components/Browser/Header';
import { useTabs } from '../hooks/useTabs';

export const TopViewApp: React.FC = () => {
  const { tabs, activeTabId } = useTabs();
  const [headerHeight, setHeaderHeight] = useState(104);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  useEffect(() => {
    const unsubscribe = window.ipcRenderer?.on('sidebar:set', (_event, data: { open: boolean }) => {
      setIsSidebarOpen(data.open);
    });

    // 请求初始状态
    window.ipcRenderer?.send('shell:sidebar:state:request');

    return () => {
      unsubscribe?.();
    };
  }, []);

  const handleToggleSidebar = useCallback(() => {
    console.log('handleToggleSidebar');
    if (window.browserAPI?.toggleSidebar) {
      window.browserAPI.toggleSidebar();
    } else {
      window.ipcRenderer.send('shell:sidebar:toggle');
    }
  }, []);

  const updateLayout = useCallback(() => {
    window.browserAPI?.updateLayout({ headerHeight });
  }, [headerHeight]);

  useEffect(() => {
    updateLayout();

    const handleResize = () => updateLayout();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [updateLayout]);

  return (
    <div className="w-screen h-screen bg-transparent bret-app-shell">
      <Header
        tabs={tabs}
        activeTabId={activeTabId}
        onHeightChange={setHeaderHeight}
        onToggleSidebar={handleToggleSidebar}
        isSidebarOpen={isSidebarOpen}
      />
    </div>
  );
};
