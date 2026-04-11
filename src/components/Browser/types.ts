export type TabSecurityLevel = 'secure' | 'insecure' | 'internal' | 'unknown';

export interface Tab {
  id: number;
  title: string;
  url: string;
  favicon?: string;
  securityLevel: TabSecurityLevel;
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
