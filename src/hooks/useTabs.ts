import { useState, useEffect } from 'react';
import type { Tab } from '../components/Browser/types';

export const useTabs = () => {
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [activeTabId, setActiveTabId] = useState<number | null>(null);

  useEffect(() => {
    const removeCreated = window.shellEventAPI.onTabCreated((newTab: Tab) => {
      setTabs((prev) => [...prev, newTab]);
    });

    const removeUpdated = window.shellEventAPI.onTabUpdated(({ id, change }) => {
      setTabs((prev) => prev.map((tab) => (tab.id === id ? { ...tab, ...change } : tab)));
    });

    const removeActive = window.shellEventAPI.onTabActive(({ id }) => {
      setActiveTabId(id);
    });

    const removeDestroyed = window.shellEventAPI.onTabDestroyed(({ id }) => {
      setTabs((prev) => prev.filter((t) => t.id !== id));
    });

    const removeSync = window.shellEventAPI.onTabSync((payload) => {
      setTabs(payload.tabs || []);
      setActiveTabId(payload.activeTabId ?? null);
    });

    window.shellEventAPI.requestTabsSync();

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
