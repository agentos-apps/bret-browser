import type { WebContentsView } from 'electron'

export interface Tab {
  id: number
  view: WebContentsView
  title: string
  url: string
  favicon?: string
}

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

export type InternalPageName = 'downloads' | 'settings' | 'history' | 'tools'

export type DownloadRecordState = 'in_progress' | 'paused' | 'completed' | 'cancelled' | 'interrupted'

export type DownloadRecord = {
  id: string
  url: string
  filename: string
  savePath?: string
  state: DownloadRecordState
  receivedBytes: number
  totalBytes: number
  startedAt: number
  completedAt?: number
}

export type HistoryRecord = {
  id: string
  url: string
  title: string
  lastVisited: number
  visitCount: number
}

export type SearchEngineKey = 'google' | 'bing' | 'baidu'

export type BrowserSettings = {
  searchEngine: SearchEngineKey
  homePage: string
  askBeforeDownload: boolean
  sendDoNotTrack: boolean
  blockThirdPartyCookies: boolean
}

export type NavigationErrorPayload = {
  kind: 'http' | 'network'
  url: string
  statusCode?: number
  statusText?: string
  errorCode?: number
  errorDescription?: string
  serverMessage?: string
}
