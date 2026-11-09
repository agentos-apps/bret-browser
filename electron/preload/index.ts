import { ipcRenderer, contextBridge } from 'electron'
import { isAgentPage, isDownloadsPage, isHistoryPage, isSettingsPage, isShellViewPage, resolveDevServerOrigin } from './pageGuards'
import type { BrowserSettings } from '../../shared/contracts/browserSettings'
import type { DocumentConverterToolOption } from '../../shared/contracts/documentConverterTool'
import type { AgentSidebarResumeIntent } from '../../shared/agentPageContext'
import type { ToolCall } from '../main/agent-runtime/toolTypes'

const DEV_SERVER_ORIGIN = resolveDevServerOrigin(process.env.VITE_DEV_SERVER_URL)

function parseCurrentUrl() {
  try {
    return new URL(window.location.href)
  } catch {
    return null
  }
}

type Cleanup = () => void
type SidebarStatePayload = { open?: boolean }
type ShellLayoutMetrics = { headerHeight?: number; sidebarWidth?: number; sidebarOpen?: boolean }
type WindowMetricsPayload = { width?: number; height?: number }
type TabSyncPayload = { tabs?: unknown[]; activeTabId?: number | null }
type TabUpdatedPayload = { id: number; change: Record<string, unknown> }
type TabIdPayload = { id: number }
type OmniboxSelectPayload = { url?: string }
type BookmarkPayload = {
  id: string
  type: 'bookmark' | 'folder'
  title: string
  url?: string
  favicon?: string
  createdAt: number
  updatedAt: number
  children?: BookmarkPayload[]
}
type OverlayRect = { x: number; y: number; width: number; height: number }
type OmniboxSuggestion = {
  id: string
  kind: 'url' | 'search' | 'tab' | 'history'
  url: string
  label: string
  meta?: string
  score: number
  lastVisited?: number
}
type OmniboxOverlayPayload = {
  rect: OverlayRect
  suggestions: OmniboxSuggestion[]
  selectedIndex: number
}
type OmniboxEditMenuPayload = {
  rect: OverlayRect
  canCopy: boolean
}
type OmniboxEditActionPayload = {
  action?: 'copy' | 'paste'
}
type BookmarkOverlayItem = {
  id: string
  type: 'bookmark' | 'folder'
  title: string
  url?: string
  favicon?: string
  children?: BookmarkOverlayItem[]
}
type BookmarkOverlayPayload = {
  kind: 'context' | 'folder'
  rect: OverlayRect
  item?: BookmarkOverlayItem | null
  bookmarks?: BookmarkOverlayItem[]
  canAddCurrentPage?: boolean
  currentPage?: {
    title: string
    url: string
    favicon?: string
  } | null
  activeTabId?: number | null
}
type AppMenuPayload = {
  rect: OverlayRect
}
type SecurityIssuePayload = {
  title: string
  summary?: string
  description?: string
  severity?: 'secure' | 'info' | 'warning' | 'insecure'
}
type SiteSecurityInfoPayload = {
  state: 'secure' | 'neutral' | 'insecure' | 'internal' | 'unknown'
  summary: string
  issuer?: string
  subjectName?: string
  validFrom?: number
  validTo?: number
  protocol?: string
  cipher?: string
  certificateNetworkError?: string
  mixedContent?: 'none' | 'displayed' | 'ran' | 'unknown'
  issues?: SecurityIssuePayload[]
}
type SiteInfoOverlayPayload = {
  rect: OverlayRect
  title: string
  url: string
  securityLevel: 'secure' | 'insecure' | 'internal' | 'unknown'
  securityInfo?: SiteSecurityInfoPayload
}
type DownloadUiRecord = {
  id: string
  url: string
  filename: string
  savePath?: string
  fileExists?: boolean
  folderExists?: boolean
  state: 'in_progress' | 'paused' | 'completed' | 'cancelled' | 'interrupted'
  receivedBytes: number
  totalBytes: number
  startedAt: number
  completedAt?: number
  progress: number | null
}
type DownloadsOverlayPayload = {
  rect: OverlayRect
  state: {
    activeCount: number
    progress: number | null
    latest: DownloadUiRecord | null
    recent: DownloadUiRecord[]
  }
}
type AgentOSConnectionPayload = {
  status: 'connected' | 'reconnecting' | 'disconnected'
  attempt: number
  error?: string
}
type FindInPageOverlayPayload = {
  rect: OverlayRect
  query: string
  activeMatchOrdinal: number
  matches: number
}
type ChromeTransitionCoverPayload = {
  visible: boolean
  height: number
  color: string
}
type HistoryBucket = 'today' | 'week' | 'month' | 'older'
type HistoryQueryPayload = {
  bucket: HistoryBucket
  query?: string
  limit?: number
  offset?: number
}
type DownloadBucket = 'today' | 'week' | 'month' | 'older'
type DownloadQueryPayload = {
  bucket: DownloadBucket
  limit?: number
  offset?: number
}

function onIpcEvent<T>(channel: string, listener: (payload: T) => void): Cleanup {
  const subscription = (_event: Electron.IpcRendererEvent, payload: T) => listener(payload)
  ipcRenderer.on(channel, subscription)
  return () => {
    ipcRenderer.removeListener(channel, subscription)
  }
}

function onIpcSignal(channel: string, listener: () => void): Cleanup {
  const subscription = () => listener()
  ipcRenderer.on(channel, subscription)
  return () => {
    ipcRenderer.removeListener(channel, subscription)
  }
}

const browserBridge = {
  updateLayout: (metrics: ShellLayoutMetrics) => ipcRenderer.send('shell:layout:update', metrics),
  createTab: (url?: string) => ipcRenderer.send('shell:tabs:create', url),
  switchTab: (id: number) => ipcRenderer.send('shell:tabs:switch', { id }),
  closeTab: (id: number) => ipcRenderer.send('shell:tabs:close', { id }),
  windowControl: (action: string) => ipcRenderer.send(`window:${action}`),
  toggleSidebar: () => ipcRenderer.send('shell:sidebar:toggle'),
  focusTopView: () => ipcRenderer.send('shell:top:focus'),
  showOmnibox: (payload: OmniboxOverlayPayload) => ipcRenderer.send('shell:overlay:omnibox:show', payload),
  hideOmnibox: () => ipcRenderer.send('shell:overlay:omnibox:hide'),
  showOmniboxEditMenu: (payload: OmniboxEditMenuPayload) => ipcRenderer.send('shell:overlay:omnibox-edit-menu:show', payload),
  hideOmniboxEditMenu: () => ipcRenderer.send('shell:overlay:omnibox-edit-menu:hide'),
  setOverlayInteractive: (interactive: boolean) => ipcRenderer.send('shell:overlay:interactive', { interactive }),
  setOverlayBounds: (bounds: OverlayRect | null) => ipcRenderer.send('shell:overlay:bounds', bounds),
  requestOmniboxClose: () => ipcRenderer.send('shell:omnibox:request-close'),
  selectOmniboxSuggestion: (url: string) => ipcRenderer.send('shell:omnibox:select', { url }),
  performOmniboxEditAction: (action: 'copy' | 'paste') => ipcRenderer.send('shell:omnibox:edit-action', { action }),
  focusOmnibox: () => ipcRenderer.send('shell:omnibox:focus'),
  showBookmarksMenu: (payload: BookmarkOverlayPayload) => ipcRenderer.send('shell:overlay:bookmarks:show', payload),
  hideBookmarksMenu: () => ipcRenderer.send('shell:overlay:bookmarks:hide'),
  showAppMenu: (payload: AppMenuPayload) => ipcRenderer.send('shell:overlay:appmenu:show', payload),
  hideAppMenu: () => ipcRenderer.send('shell:overlay:appmenu:hide'),
  showSiteInfo: (payload: SiteInfoOverlayPayload) => ipcRenderer.send('shell:overlay:siteinfo:show', payload),
  hideSiteInfo: () => ipcRenderer.send('shell:overlay:siteinfo:hide'),
  showDownloadsOverlay: (payload: DownloadsOverlayPayload) => ipcRenderer.send('shell:overlay:downloads:show', payload),
  hideDownloadsOverlay: () => ipcRenderer.send('shell:overlay:downloads:hide'),
  requestAgentOSConnectionStatus: () => ipcRenderer.send('shell:agentos:status:request'),
  reconnectAgentOS: () => ipcRenderer.invoke('shell:agentos:reconnect'),
  showFindInPage: (payload?: { rect?: OverlayRect }) => ipcRenderer.send('shell:find:show', payload),
  hideFindInPage: () => ipcRenderer.send('shell:find:hide'),
  updateFindInPageQuery: (query: string) => ipcRenderer.send('shell:find:query', { query }),
  findInPageNext: () => ipcRenderer.send('shell:find:next'),
  findInPagePrevious: () => ipcRenderer.send('shell:find:previous'),
  openDownloadFile: (id: string) => ipcRenderer.invoke('browser:downloads:open', id),
  showDownloadInFolder: (id: string) => ipcRenderer.invoke('browser:downloads:show-in-folder', id),
  removeDownloadRecord: (id: string) => ipcRenderer.invoke('browser:downloads:remove', id),
  
  // Navigation
  navigate: (id: number, url: string) => ipcRenderer.send('shell:navigate', { id, url }),
  reload: (id: number) => ipcRenderer.send('shell:reload', { id }),
  stopLoading: (id: number) => ipcRenderer.send('shell:stopLoading', { id }),
  goBack: (id: number) => ipcRenderer.send('shell:goBack', { id }),
  goForward: (id: number) => ipcRenderer.send('shell:goForward', { id }),
  addBookmark: (payload: unknown) => ipcRenderer.invoke('browser:bookmarks:add', payload),
  addBookmarkFolder: (payload: unknown) => ipcRenderer.invoke('browser:bookmarks:add-folder', payload),
  updateBookmark: (id: string, patch: unknown) => ipcRenderer.invoke('browser:bookmarks:update', id, patch),
  moveBookmark: (id: string, target: unknown) => ipcRenderer.invoke('browser:bookmarks:move', id, target),
  deleteBookmark: (id: string) => ipcRenderer.invoke('browser:bookmarks:delete', id),
  toggleBookmark: (payload: unknown) => ipcRenderer.invoke('browser:bookmarks:toggle', payload),
  startBookmarkDrag: (id: string, point?: { x: number; y: number }) => ipcRenderer.send('shell:bookmarks:drag:start', { id, ...point }),
  updateBookmarkDrag: (id: string, point: { x: number; y: number }) => ipcRenderer.send('shell:bookmarks:drag:update', { id, ...point }),
  endBookmarkDrag: (id?: string, point?: { x: number; y: number }) => ipcRenderer.send('shell:bookmarks:drag:end', { id, ...point }),
  updateSettings: (patch: Partial<BrowserSettings>) => ipcRenderer.invoke('browser:settings:update', patch),
  listDocumentConverterTools: (): Promise<DocumentConverterToolOption[]> => ipcRenderer.invoke('browser:tools:document-converters:list'),
}

const shellEventBridge = {
  onSidebarToggle: (listener: () => void) => onIpcSignal('sidebar:toggle', listener),
  onSidebarSet: (listener: (payload: SidebarStatePayload) => void) => onIpcEvent('sidebar:set', listener),
  onAgentSidebarResume: (listener: (payload: AgentSidebarResumeIntent) => void) => onIpcEvent('agent:sidebar-resume', listener),
  requestSidebarState: () => ipcRenderer.send('shell:sidebar:state:request'),
  onWindowMetrics: (listener: (payload: WindowMetricsPayload) => void) => onIpcEvent('shell:window:metrics', listener),
  requestWindowMetrics: () => ipcRenderer.send('shell:window:metrics:request'),
  onOmniboxShow: (listener: (payload: unknown) => void) => onIpcEvent('overlay:omnibox:show', listener),
  onOmniboxUpdate: (listener: (payload: unknown) => void) => onIpcEvent('overlay:omnibox:update', listener),
  onOmniboxHide: (listener: () => void) => onIpcSignal('overlay:omnibox:hide', listener),
  onOmniboxEditMenuShow: (listener: (payload: OmniboxEditMenuPayload) => void) => onIpcEvent('overlay:omnibox-edit-menu:show', listener),
  onOmniboxEditMenuHide: (listener: () => void) => onIpcSignal('overlay:omnibox-edit-menu:hide', listener),
  onBookmarksMenuShow: (listener: (payload: BookmarkOverlayPayload) => void) => onIpcEvent('overlay:bookmarks:show', listener),
  onBookmarksMenuHide: (listener: () => void) => onIpcSignal('overlay:bookmarks:hide', listener),
  onAppMenuShow: (listener: (payload: AppMenuPayload) => void) => onIpcEvent('overlay:appmenu:show', listener),
  onAppMenuHide: (listener: () => void) => onIpcSignal('overlay:appmenu:hide', listener),
  onSiteInfoShow: (listener: (payload: SiteInfoOverlayPayload) => void) => onIpcEvent('overlay:siteinfo:show', listener),
  onSiteInfoHide: (listener: () => void) => onIpcSignal('overlay:siteinfo:hide', listener),
  onDownloadsOverlayShow: (listener: (payload: DownloadsOverlayPayload) => void) => onIpcEvent('overlay:downloads:show', listener),
  onDownloadsOverlayHide: (listener: () => void) => onIpcSignal('overlay:downloads:hide', listener),
  onAgentOSConnectionStatus: (listener: (payload: AgentOSConnectionPayload) => void) => onIpcEvent('agentos:connection:update', listener),
  onFindInPageShow: (listener: (payload: FindInPageOverlayPayload) => void) => onIpcEvent('overlay:find:show', listener),
  onFindInPageUpdate: (listener: (payload: FindInPageOverlayPayload) => void) => onIpcEvent('overlay:find:update', listener),
  onFindInPageHide: (listener: () => void) => onIpcSignal('overlay:find:hide', listener),
  onChromeCoverSet: (listener: (payload: ChromeTransitionCoverPayload) => void) => onIpcEvent('overlay:chrome-cover:set', listener),
  onFindInPageRequest: (listener: () => void) => onIpcSignal('find:request-open', listener),
  onTabCreated: (listener: (payload: unknown) => void) => onIpcEvent('tab:created', listener),
  onTabUpdated: (listener: (payload: TabUpdatedPayload) => void) => onIpcEvent('tab:updated', listener),
  onTabActive: (listener: (payload: TabIdPayload) => void) => onIpcEvent('tab:active', listener),
  onTabDestroyed: (listener: (payload: TabIdPayload) => void) => onIpcEvent('tab:destroyed', listener),
  onTabSync: (listener: (payload: TabSyncPayload) => void) => onIpcEvent('tab:sync', listener),
  requestTabsSync: () => ipcRenderer.send('shell:tabs:sync:request'),
  onNewTabDidFinishLoad: (listener: (payload: TabIdPayload) => void) => onIpcEvent('tab:new-tab:did-finish-load', listener),
  onHistoryUpdate: (listener: (payload: unknown) => void) => onIpcEvent('browser:history:update', listener),
  requestHistorySync: () => ipcRenderer.send('shell:history:sync:request'),
  onDownloadStateUpdate: (listener: (payload: unknown) => void) => onIpcEvent('browser:downloads:state-update', listener),
  requestDownloadStateSync: () => ipcRenderer.send('shell:downloads:state:sync:request'),
  onBookmarksUpdate: (listener: (payload: BookmarkPayload[]) => void) => onIpcEvent('browser:bookmarks:update', listener),
  requestBookmarksSync: () => ipcRenderer.send('shell:bookmarks:sync:request'),
  onBookmarkDragState: (listener: (payload: { dragging: boolean; id: string | null }) => void) => onIpcEvent('bookmarks:drag-state', listener),
  onSettingsUpdate: (listener: (payload: BrowserSettings) => void) => onIpcEvent('browser:settings:update', listener),
  requestSettingsSync: () => ipcRenderer.send('shell:settings:sync:request'),
  onOmniboxRequestClose: (listener: () => void) => onIpcSignal('omnibox:request-close', listener),
  onOmniboxSelect: (listener: (payload: OmniboxSelectPayload) => void) => onIpcEvent('omnibox:select', listener),
  onOmniboxEditAction: (listener: (payload: OmniboxEditActionPayload) => void) => onIpcEvent('omnibox:edit-action', listener),
  onOmniboxFocus: (listener: () => void) => onIpcSignal('omnibox:focus', listener),
}

const agentBridge = {
  readPage: () => ipcRenderer.invoke('agent:read-page'),
  executeTool: (toolCall: ToolCall) => ipcRenderer.invoke('agent:tool', toolCall),
  openUrlInNewTab: (url: string, options?: { openSidebar?: boolean }) => ipcRenderer.send('shell:tabs:create', url, options),
  createSession: (options?: { surface?: 'sidebar' | 'fullpage' }) => ipcRenderer.invoke('agent:session:create', options),
  listSessions: () => ipcRenderer.invoke('agent:session:list'),
  getSession: (sessionId: string) => ipcRenderer.invoke('agent:session:get', sessionId),
  resolveActiveSiteSession: () => ipcRenderer.invoke('agent:session:resolve-active-site'),
  resolveSessionForTab: (tabId: number) => ipcRenderer.invoke('agent:session:resolve-for-tab', tabId),
  bindSessionToActiveSite: (sessionId: string) => ipcRenderer.invoke('agent:session:bind-active-site', sessionId),
  bindSessionTab: (payload: { sessionId: string; tabId: number }) => ipcRenderer.invoke('agent:session:bind-tab', payload),
  getHistorySummary: (payload: { sessionId: string; page?: number; pageSize?: number }) => ipcRenderer.invoke('agent:session:history-summary', payload),
  getHistoryProcess: (payload: { sessionId: string; originalTaskId: string; page?: number; pageSize?: number }) => ipcRenderer.invoke('agent:session:history-process', payload),
  listModels: () => ipcRenderer.invoke('agent:model:list'),
  renameSession: (payload: { sessionId: string; title: string }) => ipcRenderer.invoke('agent:session:rename', payload),
  deleteSession: (sessionId: string) => ipcRenderer.invoke('agent:session:delete', sessionId),
  resumeSessionInSidebar: (payload: unknown) => ipcRenderer.invoke('agent:session:resume-sidebar', payload),
  startRun: (payload: unknown) => ipcRenderer.invoke('agent:run:start', payload),
  stopRun: (runId?: string) => ipcRenderer.invoke('agent:run:stop', runId),
  getRunSnapshot: (runId: string) => ipcRenderer.invoke('agent:run:snapshot', runId),
  onStreamEvent: (listener: (payload: unknown) => void) => onIpcEvent('agent:stream-event', listener),
  onTakeScreenshotPrompt: (listener: (payload: { requestId: string; dataUrl: string }) => void) =>
    onIpcEvent('agent:take-screenshot-prompt', listener),
  takeScreenshotPromptRespond: (payload: {
    requestId: string
    result: { choice: 'skip' | 'copy' | 'save' | 'cancel'; detail?: string; savedPath?: string }
  }) => ipcRenderer.invoke('agent:take-screenshot-prompt:result', payload),
  takeScreenshotCopyToClipboard: (dataUrl: string) => ipcRenderer.invoke('agent:take-screenshot:copy', dataUrl),
  takeScreenshotSaveAsFile: (dataUrl: string) => ipcRenderer.invoke('agent:take-screenshot:save', dataUrl),
}

const historyBridge = {
  queryHistory: (payload: HistoryQueryPayload) => ipcRenderer.invoke('browser:history:query', payload),
  clearHistory: () => ipcRenderer.invoke('browser:history:clear'),
  removeHistoryRecord: (id: string) => ipcRenderer.invoke('browser:history:remove', id),
}

const downloadsBridge = {
  queryDownloads: (payload: DownloadQueryPayload) => ipcRenderer.invoke('browser:downloads:query', payload),
  clearDownloads: () => ipcRenderer.invoke('browser:downloads:clear'),
  removeDownloadRecord: (id: string) => ipcRenderer.invoke('browser:downloads:remove', id),
  openDownloadFile: (id: string) => ipcRenderer.invoke('browser:downloads:open', id),
  showDownloadInFolder: (id: string) => ipcRenderer.invoke('browser:downloads:show-in-folder', id),
}

const platformBridge = {
  platform: process.platform as 'darwin' | 'win32' | 'linux',
}

const currentUrl = parseCurrentUrl()
const isShellPage = currentUrl ? isShellViewPage(currentUrl, DEV_SERVER_ORIGIN) : false
const isAgentViewPage = currentUrl ? isAgentPage(currentUrl, DEV_SERVER_ORIGIN) : false
const isSettingsViewPage = currentUrl ? isSettingsPage(currentUrl, DEV_SERVER_ORIGIN) : false

if (currentUrl && isShellPage) {
  contextBridge.exposeInMainWorld('shellEventAPI', shellEventBridge)
  contextBridge.exposeInMainWorld('browserAPI', browserBridge)
  contextBridge.exposeInMainWorld('agentAPI', agentBridge)
  contextBridge.exposeInMainWorld('platformAPI', platformBridge)
} else if (currentUrl && (currentUrl.protocol === 'file:' || isAgentViewPage || isSettingsViewPage)) {
  contextBridge.exposeInMainWorld('browserAPI', browserBridge)
  contextBridge.exposeInMainWorld('platformAPI', platformBridge)
  if (isHistoryPage(currentUrl)) {
    contextBridge.exposeInMainWorld('historyAPI', historyBridge)
  }
  if (isDownloadsPage(currentUrl)) {
    contextBridge.exposeInMainWorld('downloadsAPI', downloadsBridge)
  }
  if (isAgentViewPage) {
    contextBridge.exposeInMainWorld('agentAPI', agentBridge)
  }
}

if (!isShellPage && typeof window !== 'undefined' && typeof document !== 'undefined') {
  const notifyFullscreenChange = () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null
    }
    const fullscreen = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement)
    ipcRenderer.send('page:fullscreen-change', { fullscreen })
  }

  window.addEventListener('DOMContentLoaded', () => {
    notifyFullscreenChange()
    document.addEventListener('fullscreenchange', notifyFullscreenChange)
    document.addEventListener('webkitfullscreenchange', notifyFullscreenChange as EventListener)
  }, { once: true })
}
