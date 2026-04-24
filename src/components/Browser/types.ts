export type TabSecurityLevel = 'secure' | 'insecure' | 'internal' | 'unknown';
export type TabLoadingState = 'idle' | 'loading' | 'failed';

export interface Tab {
  id: number;
  title: string;
  url: string;
  hoveredLinkUrl?: string;
  favicon?: string;
  loadingState: TabLoadingState;
  securityLevel: TabSecurityLevel;
  canGoBack?: boolean;
  canGoForward?: boolean;
}

export type BookmarkItem = {
  id: string;
  type: 'bookmark' | 'folder';
  title: string;
  url?: string;
  favicon?: string;
  createdAt: number;
  updatedAt: number;
  children?: BookmarkItem[];
}
