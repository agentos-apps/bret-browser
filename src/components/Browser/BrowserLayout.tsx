import React, { useState, useEffect, useCallback } from 'react';
import { Header } from './Header';
import { Sidebar } from './Sidebar';

export interface Tab {
  id: number;
  title: string;
  url: string;
  favicon?: string;
}

export const BrowserLayout: React.FC = () => {
  const [sidebarWidth, setSidebarWidth] = useState(300);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [activeTabId, setActiveTabId] = useState<number | null>(null);
  const [headerHeight, setHeaderHeight] = useState(78);

  // Debounce layout updates to main process
  const updateLayout = useCallback(() => {
    // Send metrics to main process
    // The main process will calculate the WebContentsView bounds
    window.browserAPI?.updateLayout({
      sidebarWidth,
      sidebarOpen: isSidebarOpen,
      headerHeight
    });
  }, [sidebarWidth, isSidebarOpen, headerHeight]);

  useEffect(() => {
    updateLayout();
    
    // Also listen for window resize events to sync
    const handleResize = () => updateLayout();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [updateLayout]);

  // Listen for Tab Events
  useEffect(() => {
    const removeCreated = window.ipcRenderer.on('tab:created', (_event, newTab: Tab) => {
      setTabs(prev => [...prev, newTab]);
    });

    const removeUpdated = window.ipcRenderer.on('tab:updated', (_event, { id, change }: { id: number, change: Partial<Tab> }) => {
      setTabs(prev => prev.map(tab => tab.id === id ? { ...tab, ...change } : tab));
    });

    const removeActive = window.ipcRenderer.on('tab:active', (_event, { id }: { id: number }) => {
      setActiveTabId(id);
    });

    const removeDestroyed = window.ipcRenderer.on('tab:destroyed', (_event, { id }: { id: number }) => {
      setTabs(prev => prev.filter(t => t.id !== id));
    });

    return () => {
      removeCreated();
      removeUpdated();
      removeActive();
      removeDestroyed();
    };
  }, []);

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-transparent">
      {/* Header */}
      <Header 
        tabs={tabs}
        activeTabId={activeTabId}
        onHeightChange={setHeaderHeight}
        onToggleSidebar={() => {
          setIsSidebarOpen((prev) => !prev);
        }} 
      />

      {/* Main Body */}
      <div className="flex flex-1 overflow-hidden relative">
        {/* The "Hole" for WebContentsView */}
        {/* We don't render anything here for the web view, Electron handles it. 
            We just need to make sure the sidebar is positioned correctly. */}
        
        <div className="flex-1 bg-transparent pointer-events-none" /> 

        {/* Sidebar */}
        <Sidebar 
          width={sidebarWidth} 
          isOpen={isSidebarOpen} 
          onResize={setSidebarWidth}
        />
      </div>
    </div>
  );
};
