import type { AttachedTab } from '@/type/ai-chat';

const NEW_TAB_PAGE_REGEX = /\/new-tab\.html(?:$|[?#])/i;

export const isAttachableTab = (tab?: AttachedTab | null): tab is AttachedTab => {
  if (!tab || typeof tab.url !== 'string') return false;

  const url = tab.url.trim().toLowerCase();
  if (!url) return false;
  if (url.startsWith('bret://')) return false;
  if (url.startsWith('chrome://')) return false;
  if (url === 'about:blank') return false;
  if (url.startsWith('bret://newtab')) return false;
  if (NEW_TAB_PAGE_REGEX.test(url)) return false;

  return true;
};

export const filterAttachableTabs = (tabs: AttachedTab[] | undefined): AttachedTab[] => {
  if (!Array.isArray(tabs) || tabs.length === 0) return [];
  return tabs.filter(isAttachableTab);
};
