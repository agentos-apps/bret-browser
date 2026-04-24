export type TabSecurityLevel = 'secure' | 'insecure' | 'internal' | 'unknown';
export type TabLoadingState = 'idle' | 'loading' | 'failed';

export type SecurityIssue = {
  title: string;
  summary?: string;
  description?: string;
  severity?: 'secure' | 'info' | 'warning' | 'insecure';
};

export type SiteSecurityInfo = {
  state: 'secure' | 'neutral' | 'insecure' | 'internal' | 'unknown';
  summary: string;
  issuer?: string;
  subjectName?: string;
  validFrom?: number;
  validTo?: number;
  protocol?: string;
  cipher?: string;
  certificateNetworkError?: string;
  mixedContent?: 'none' | 'displayed' | 'ran' | 'unknown';
  issues?: SecurityIssue[];
};

export interface Tab {
  id: number;
  title: string;
  url: string;
  hoveredLinkUrl?: string;
  favicon?: string;
  loadingState: TabLoadingState;
  securityLevel: TabSecurityLevel;
  securityInfo?: SiteSecurityInfo;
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
