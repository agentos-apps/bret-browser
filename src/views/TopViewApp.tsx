import React, { useCallback, useEffect, useState } from 'react';
import { Header } from '../components/Browser/Header';
import { useTabs } from '../hooks/useTabs';

export const TopViewApp: React.FC = () => {
  const { tabs, activeTabId } = useTabs();
  const [headerHeight, setHeaderHeight] = useState(104);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  useEffect(() => {
    const unsubscribe = window.shellEventAPI?.onSidebarSet((data) => {
      setIsSidebarOpen(Boolean(data.open));
    });

    window.shellEventAPI?.requestSidebarState();

    return () => {
      unsubscribe?.();
    };
  }, []);

  const handleToggleSidebar = useCallback(() => {
    console.log('handleToggleSidebar');
    window.browserAPI?.toggleSidebar();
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
