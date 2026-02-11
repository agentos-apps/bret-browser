import React, { useCallback, useEffect, useState } from 'react';
import { Header } from '../components/Browser/Header';
import { useTabs } from '../hooks/useTabs';

export const TopViewApp: React.FC = () => {
  const { tabs, activeTabId } = useTabs();
  const [headerHeight, setHeaderHeight] = useState(78);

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
    <div className="w-screen h-screen bg-transparent">
      <Header
        tabs={tabs}
        activeTabId={activeTabId}
        onHeightChange={setHeaderHeight}
        onToggleSidebar={handleToggleSidebar}
      />
    </div>
  );
};

