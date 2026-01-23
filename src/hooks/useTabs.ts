import { useState, useEffect } from 'react';
import type { Tab } from '../components/Browser/types';

export const useTabs = () => {
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [activeTabId, setActiveTabId] = useState<number | null>(null);

  useEffect(() => {
    const removeCreated = window.ipcRenderer.on('tab:created', (_event, newTab: Tab) => {
      setTabs((prev) => [...prev, newTab]);
    });

    const removeUpdated = window.ipcRenderer.on(
      'tab:updated',
      (_event, { id, change }: { id: number; change: Partial<Tab> }) => {
        setTabs((prev) => prev.map((tab) => (tab.id === id ? { ...tab, ...change } : tab)));
      },
    );

    const removeActive = window.ipcRenderer.on('tab:active', (_event, { id }: { id: number }) => {
      setActiveTabId(id);
    });

    const removeDestroyed = window.ipcRenderer.on('tab:destroyed', (_event, { id }: { id: number }) => {
      setTabs((prev) => prev.filter((t) => t.id !== id));
    });

    const removeSync = window.ipcRenderer.on(
      'tab:sync',
      (_event, payload: { tabs: Tab[]; activeTabId: number | null }) => {
        setTabs(payload.tabs || []);
        setActiveTabId(payload.activeTabId ?? null);
      },
    );

    // Initial sync request
    window.ipcRenderer.send('shell:tabs:sync:request');

    return () => {
      removeCreated();
      removeUpdated();
      removeActive();
      removeDestroyed();
      removeSync();
    };
  }, []);

  return { tabs, activeTabId };
};
