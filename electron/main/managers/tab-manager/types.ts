import type { WebContentsView } from 'electron'

export type { BrowserSettings, SearchEngineKey } from '../../../../shared/contracts/browserSettings'

export interface Tab {
  id: number
  view: WebContentsView
  title: string
  url: string
  hoveredLinkUrl?: string
  favicon?: string
  loadingState: TabLoadingState
  securityLevel: TabSecurityLevel
}

export type TabSecurityLevel = 'secure' | 'insecure' | 'internal' | 'unknown'
export type TabLoadingState = 'idle' | 'loading' | 'failed'

export type ConsoleMessageEntry = {
  level: 'debug' | 'info' | 'warning' | 'error'
  message: string
  lineNumber?: number
  sourceId?: string
  timestamp: number
}

export type NetworkRequestEntry = {
  url: string
  method: string
  statusCode?: number
  error?: string
  resourceType?: string
  fromCache?: boolean
  timestamp: number
}

export type InternalPageName = 'downloads' | 'settings' | 'history' | 'agent'

export type DownloadRecordState = 'in_progress' | 'paused' | 'completed' | 'cancelled' | 'interrupted'

export type DownloadRecord = {
  id: string
  url: string
  filename: string
  savePath?: string
  fileExists?: boolean
  folderExists?: boolean
  state: DownloadRecordState
  receivedBytes: number
  totalBytes: number
  startedAt: number
  completedAt?: number
}

export type DownloadUiRecord = DownloadRecord & {
  progress: number | null
}

export type DownloadUiState = {
  activeCount: number
  progress: number | null
  latest: DownloadUiRecord | null
  recent: DownloadUiRecord[]
}

export type DownloadBucket = 'today' | 'week' | 'month' | 'older'

export type DownloadQueryOptions = {
  bucket: DownloadBucket
  limit?: number
  offset?: number
}

export type DownloadQueryResult = {
  bucket: DownloadBucket
  records: DownloadRecord[]
  total: number
  hasMore: boolean
}

export type HistoryRecord = {
  id: string
  url: string
  title: string
  favicon?: string
  lastVisited: number
  visitCount: number
}

export type HistoryBucket = 'today' | 'week' | 'month' | 'older'

export type HistoryQueryOptions = {
  bucket: HistoryBucket
  query?: string
  limit?: number
  offset?: number
}

export type HistoryQueryResult = {
  bucket: HistoryBucket
  records: HistoryRecord[]
  total: number
  hasMore: boolean
}

export type BookmarkFolder = {
  id: string
  type: 'folder'
  title: string
  createdAt: number
  updatedAt: number
  children: BookmarkItem[]
}

export type BookmarkLink = {
  id: string
  type: 'bookmark'
  title: string
  url: string
  favicon?: string
  createdAt: number
  updatedAt: number
}

export type BookmarkItem = BookmarkFolder | BookmarkLink

export type NavigationErrorPayload = {
  kind: 'http' | 'network'
  url: string
  statusCode?: number
  statusText?: string
  errorCode?: number
  errorDescription?: string
  serverMessage?: string
}
