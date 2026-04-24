import type { SiteSecurityInfo } from './types';

export type OverlayRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type OmniboxSuggestionKind = 'url' | 'search' | 'tab' | 'history';

export type OmniboxSuggestion = {
  id: string;
  kind: OmniboxSuggestionKind;
  url: string;
  label: string;
  displayValue?: string; // What shows in the Omnibox input when selected
  meta?: string;
  favicon?: string;
  score: number;
  lastVisited?: number;
};

export type OmniboxOverlayPayload = {
  rect: OverlayRect;
  suggestions: OmniboxSuggestion[];
  selectedIndex: number;
};

export type OmniboxEditMenuPayload = {
  rect: OverlayRect;
  canCopy: boolean;
};

export type AppMenuPayload = {
  rect: OverlayRect;
};

export type SiteInfoOverlayPayload = {
  rect: OverlayRect;
  title: string;
  url: string;
  securityLevel: 'secure' | 'insecure' | 'internal' | 'unknown';
  securityInfo?: SiteSecurityInfo;
};

export type DownloadUiRecord = {
  id: string;
  url: string;
  filename: string;
  savePath?: string;
  fileExists?: boolean;
  folderExists?: boolean;
  state: 'in_progress' | 'paused' | 'completed' | 'cancelled' | 'interrupted';
  receivedBytes: number;
  totalBytes: number;
  startedAt: number;
  completedAt?: number;
  progress: number | null;
};

export type DownloadsOverlayPayload = {
  rect: OverlayRect;
  state: {
    activeCount: number;
    progress: number | null;
    latest: DownloadUiRecord | null;
    recent: DownloadUiRecord[];
  };
};

export type FindInPageOverlayPayload = {
  rect: OverlayRect;
  query: string;
  activeMatchOrdinal: number;
  matches: number;
};

export type BookmarkOverlayItem = {
  id: string;
  type: 'bookmark' | 'folder';
  title: string;
  url?: string;
  favicon?: string;
  children?: BookmarkOverlayItem[];
};

export type BookmarkOverlayPayload = {
  kind: 'context' | 'folder';
  rect: OverlayRect;
  item?: BookmarkOverlayItem | null;
  bookmarks?: BookmarkOverlayItem[];
  canAddCurrentPage?: boolean;
  currentPage?: {
    title: string;
    url: string;
    favicon?: string;
  } | null;
  activeTabId?: number | null;
};

export const SUGGESTION_KIND_LABELS: Record<OmniboxSuggestionKind, string> = {
  url: '访问',
  search: '搜索',
  tab: '标签页',
  history: '历史',
};

export const SUGGESTION_PANEL_GAP = 6;
