import { app, BrowserWindow, DownloadItem, WebContentsView, Menu, MenuItem, shell, session } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { ViewLayoutManager } from './ViewLayoutManager'
import { bindStandardEditShortcuts } from '../shortcuts/editShortcuts'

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

type InternalPageName = 'downloads' | 'settings' | 'history'

type DownloadRecordState = 'in_progress' | 'paused' | 'completed' | 'cancelled' | 'interrupted'

type DownloadRecord = {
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

type HistoryRecord = {
  id: string
  url: string
  title: string
  lastVisited: number
  visitCount: number
}

type SearchEngineKey = 'google' | 'bing' | 'baidu'

type BrowserSettings = {
  searchEngine: SearchEngineKey
  homePage: string
  askBeforeDownload: boolean
  sendDoNotTrack: boolean
  blockThirdPartyCookies: boolean
}

type NavigationErrorPayload = {
  kind: 'http' | 'network'
  url: string
  statusCode?: number
  statusText?: string
  errorCode?: number
  errorDescription?: string
  serverMessage?: string
}

const INTERNAL_PAGE_FILE_MAP: Record<InternalPageName, string> = {
  downloads: 'bret-downloads.html',
  settings: 'bret-settings.html',
  history: 'bret-history.html',
}

const DEFAULT_BROWSER_SETTINGS: BrowserSettings = {
  searchEngine: 'google',
  homePage: 'bret://newtab',
  askBeforeDownload: false,
  sendDoNotTrack: true,
  blockThirdPartyCookies: false,
}

export class TabManager {
  private tabs: Map<number, Tab> = new Map()
  private activeTabId: number | null = null
  private window: BrowserWindow
  private layoutManager: ViewLayoutManager
  private publicPath: string
  private nextTabId = 1
  private newTabUrl: string
  private broadcastToUI?: (channel: string, payload?: any) => void
  private consoleLogs: Map<number, ConsoleMessageEntry[]> = new Map()
  private networkLogs: Map<number, NetworkRequestEntry[]> = new Map()
  private webContentsIdToTabId: Map<number, number> = new Map()
  private downloadRecords: DownloadRecord[] = []
  private historyRecords: HistoryRecord[] = []
  private nextDownloadRecordId = 1
  private nextHistoryRecordId = 1
  private networkHooked = false
  private downloadsHooked = false
  private settingsStoragePath: string
  private browserSettings: BrowserSettings
  private navigationErrorTemplateCache: string | null = null
  private readonly maxLogEntries = 200
  private readonly maxDownloadRecords = 200
  private readonly maxHistoryRecords = 500

  constructor(
    window: BrowserWindow,
    layoutManager: ViewLayoutManager,
    publicPath: string,
    broadcastToUI?: (channel: string, payload?: any) => void,
  ) {
    this.window = window
    this.layoutManager = layoutManager
    this.publicPath = publicPath
    this.newTabUrl = this.resolvePublicFileUrl('new-tab.html')
    this.broadcastToUI = broadcastToUI
    this.settingsStoragePath = path.join(app.getPath('userData'), 'browser-settings.json')
    this.browserSettings = this.loadSettingsFromDisk()
    this.ensureDownloadTracking()
  }

  private sendToUI(channel: string, payload?: any) {
    if (this.broadcastToUI) {
      this.broadcastToUI(channel, payload)
    } else {
      this.window.webContents.send(channel, payload)
    }
  }

  createTab(url?: string) {
    // 默认打开新标签页
    const resolvedTarget = this.resolveTargetUrl(url || this.newTabUrl)
    
    const view = new WebContentsView({
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      }
    })
    bindStandardEditShortcuts(view.webContents)

    // Handle new windows
    view.webContents.setWindowOpenHandler(({ url }) => {
      if (this.isSupportedNavigationUrl(url)) {
        this.createTab(url)
      } else {
        // External protocols (mailto, tel, etc.)
        shell.openExternal(url)
      }
      return { action: 'deny' }
    })

    const id = this.nextTabId++
    const tab: Tab = {
      id,
      view,
      title: '新标签页',
      url: resolvedTarget.displayUrl
    }

    this.tabs.set(id, tab)
    this.consoleLogs.set(id, [])
    this.networkLogs.set(id, [])
    this.webContentsIdToTabId.set(view.webContents.id, id)
    this.ensureNetworkLogging()

    // 在页面内跳转 bret:// 时转到内部页面
    view.webContents.on('will-navigate', (event, navigationUrl) => {
      if (!this.isBretInternalUrl(navigationUrl)) return
      event.preventDefault()
      this.loadURL(id, navigationUrl)
    })

    // Load URL
    view.webContents.loadURL(resolvedTarget.loadUrl)
    
    // Listen for title updates
    view.webContents.on('page-title-updated', (_, title) => {
      tab.title = title
      this.sendToUI('tab:updated', { id, change: { title } })
      this.updateHistoryTitle(tab.url, title)
    })

    // Listen for URL updates (navigation)
    view.webContents.on('did-navigate', (_, newUrl) => {
      const displayUrl = this.toDisplayUrl(newUrl)
      tab.url = displayUrl
      this.sendToUI('tab:updated', { id, change: { url: displayUrl } })
      this.recordHistoryEntry(displayUrl, tab.title)
    })
    
    view.webContents.on('did-navigate-in-page', (_, newUrl) => {
      const displayUrl = this.toDisplayUrl(newUrl)
      tab.url = displayUrl
      this.sendToUI('tab:updated', { id, change: { url: displayUrl } })
      this.recordHistoryEntry(displayUrl, tab.title)
    })

    view.webContents.on('did-finish-load', () => {
      this.syncDownloadsToTab(tab)
      this.syncHistoryToTab(tab)
      this.syncSettingsToTab(tab)
    })

    view.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame) return
      if (errorCode === -3) return
      if (!this.isHttpLikeUrl(validatedURL)) return

      const displayUrl = this.toDisplayUrl(validatedURL)
      tab.url = displayUrl
      tab.title = '无法访问此网站'
      this.sendToUI('tab:updated', { id, change: { url: displayUrl, title: tab.title } })
      this.recordHistoryEntry(displayUrl, tab.title)

      void this.renderNavigationError(tab, {
        kind: 'network',
        url: validatedURL,
        errorCode,
        errorDescription,
      })
    })

    // Context Menu
    view.webContents.on('context-menu', (event, params) => {
      const menu = new Menu()
      
      // Navigation
      menu.append(new MenuItem({ 
        label: 'Back',
        enabled: view.webContents.canGoBack(),
        click: () => view.webContents.goBack() 
      }))
      menu.append(new MenuItem({ 
        label: 'Forward',
        enabled: view.webContents.canGoForward(),
        click: () => view.webContents.goForward() 
      }))
      menu.append(new MenuItem({ 
        label: 'Reload',
        click: () => view.webContents.reload() 
      }))
      
      menu.append(new MenuItem({ type: 'separator' }))
      
      // Link operations
      if (params.linkURL) {
        menu.append(new MenuItem({ 
            label: 'Open Link in New Tab', 
            click: () => this.createTab(params.linkURL)
        }))
        menu.append(new MenuItem({ type: 'separator' }))
      }

      // Copy/Paste
      menu.append(new MenuItem({ role: 'cut' }))
      menu.append(new MenuItem({ role: 'copy' }))
      menu.append(new MenuItem({ role: 'paste' }))
      menu.append(new MenuItem({ role: 'selectAll' }))
      
      // Inspect
      menu.append(new MenuItem({ type: 'separator' }))
      menu.append(new MenuItem({ 
        label: 'Inspect Element', 
        click: () => view.webContents.inspectElement(params.x, params.y) 
      }))

      menu.popup()
    })

    // Listen for favicons
    view.webContents.on('page-favicon-updated', (_, favicons) => {
      // favicons 是一个数组，通常取第一个（最高分辨率的）
      if (favicons && favicons.length > 0) {
        tab.favicon = favicons[0]
        this.sendToUI('tab:updated', { id, change: { favicon: favicons[0] } })
      }
    })

    // Console messages
    view.webContents.on('console-message', (event: any) => {
      const payload = event && typeof event === 'object' ? event : {}
      const resolvedMessage = payload?.message ?? ''
      if (!resolvedMessage) return
      const rawLevel = payload?.level ?? 1
      const resolvedLevel = this.normalizeConsoleLevel(rawLevel)
      const entry: ConsoleMessageEntry = {
        level: resolvedLevel,
        message: String(resolvedMessage),
        lineNumber: payload?.lineNumber ?? undefined,
        sourceId: payload?.sourceId ?? undefined,
        timestamp: Date.now(),
      }
      this.pushConsoleLog(id, entry)
    })

    // 通知 Renderer 创建了新标签页
    this.sendToUI('tab:created', { id, title: tab.title, url: tab.url, favicon: tab.favicon })
    
    // 始终激活新创建的标签页
    this.setActiveTab(id)
    
    return tab
  }

  setActiveTab(id: number) {
    if (!this.tabs.has(id)) return

    const previousTabId = this.activeTabId
    const newTab = this.tabs.get(id)!

    // 1. Remove previous view from window (if any)
    // Note: In Electron's WebContentsView API, we manage visibility or add/remove from contentView
    if (previousTabId !== null && previousTabId !== id) {
      const prevTab = this.tabs.get(previousTabId)
      if (prevTab) {
        this.window.contentView.removeChildView(prevTab.view)
      }
    }

    // 2. Add new view below the main renderer layer
    this.window.contentView.addChildView(newTab.view, 0)
    
    // 3. Update bounds
    this.layoutManager.applyToPageView(newTab.view)

    this.activeTabId = id
    this.sendToUI('tab:active', { id })
  }

  getActiveTab(): Tab | undefined {
    if (this.activeTabId === null) return undefined
    return this.tabs.get(this.activeTabId)
  }

  getActiveTabId(): number | null {
    return this.activeTabId
  }

  getTab(id: number): Tab | undefined {
    return this.tabs.get(id)
  }

  listTabs(): Array<{ id: number; title: string; url: string; favicon?: string; active: boolean }> {
    return Array.from(this.tabs.values()).map((tab) => ({
      id: tab.id,
      title: tab.title,
      url: tab.url,
      favicon: tab.favicon,
      active: tab.id === this.activeTabId,
    }))
  }

  // Navigation Methods
  loadURL(id: number, url: string) {
    const tab = this.tabs.get(id)
    if (!tab) return

    const resolved = this.resolveTargetUrl(url)
    tab.url = resolved.displayUrl
    this.sendToUI('tab:updated', { id, change: { url: resolved.displayUrl } })
    tab.view.webContents.loadURL(resolved.loadUrl)
  }

  closeTab(id: number) {
    if (!this.tabs.has(id)) return

    const tabToClose = this.tabs.get(id)!
    
    // 1. Remove view from window if it's currently showing
    // (Actually, we might just want to remove it regardless, but specifically if it's active)
    if (this.activeTabId === id) {
      this.window.contentView.removeChildView(tabToClose.view)
      this.activeTabId = null
    }

    // 2. Destroy the WebContents (important for memory)
    // WebContentsView doesn't have a simple 'destroy', but we can close the webContents?
    // Actually, just dropping references might be enough in JS, but let's be safe.
    // Electron docs say: "When a WebContentsView is garbage collected, the associated WebContents is also destroyed unless it is shared."
    // So removing it from our map and the window should be sufficient.
    
    this.tabs.delete(id)
    this.consoleLogs.delete(id)
    this.networkLogs.delete(id)
    this.webContentsIdToTabId.delete(tabToClose.view.webContents.id)

    if (this.tabs.size === 0) {
      this.sendToUI('tab:destroyed', { id })
      this.window.close()
      return
    }
    
    // 3. Determine new active tab if we closed the active one
    if (this.activeTabId === null && this.tabs.size > 0) {
      // Logic: Switch to the right neighbor, or left if it was the last one.
      // Since Map preserves insertion order usually, we can iterate.
      // Better: find the tab that was "after" or "before" the closed one.
      // For MVP, just pick the last one in the list or the one with the highest ID? 
      // Let's pick the last available one for simplicity or similar behavior to Chrome.
      const remainingIds = Array.from(this.tabs.keys())
      const lastId = remainingIds[remainingIds.length - 1]
      this.setActiveTab(lastId)
    }

    // 4. Notify Renderer
    this.sendToUI('tab:destroyed', { id })
  }

  /**
   * 关闭所有标签页
   * 用于退出浏览器模式时清理资源
   */
  closeAllTabs() {
    // 复制标签页 IDs 以避免在迭代中修改 Map
    const tabIds = Array.from(this.tabs.keys())
    
    // 从窗口中移除所有标签页视图
    for (const id of tabIds) {
      const tab = this.tabs.get(id)
      if (tab && this.window.contentView) {
        this.window.contentView.removeChildView(tab.view)
      }
    }
    
    // 清空所有数据结构
    this.tabs.clear()
    this.consoleLogs.clear()
    this.networkLogs.clear()
    this.webContentsIdToTabId.clear()
    this.activeTabId = null
  }

  reload(id: number) {
    this.tabs.get(id)?.view.webContents.reload()
  }

  goBack(id: number) {
    this.tabs.get(id)?.view.webContents.goBack()
  }

  goForward(id: number) {
    this.tabs.get(id)?.view.webContents.goForward()
  }

  // Called when layout metrics change (window resize, sidebar toggle)
  refreshLayout() {
    const activeTab = this.getActiveTab()
    if (activeTab) {
      this.layoutManager.applyToPageView(activeTab.view)
    }
  }

  handleWindowResize() {
    this.layoutManager.refreshWindowSize()
    this.refreshLayout()
  }

  resizeWindow(width: number, height: number) {
    if (!Number.isFinite(width) || !Number.isFinite(height)) return
    const safeWidth = Math.max(320, Math.round(width))
    const safeHeight = Math.max(240, Math.round(height))
    this.window.setContentSize(safeWidth, safeHeight)
  }

  getConsoleMessages(tabId?: number, limit = 50): ConsoleMessageEntry[] {
    const targetId = tabId ?? this.activeTabId ?? -1
    const list = this.consoleLogs.get(targetId) ?? []
    return list.slice(-Math.max(1, limit))
  }

  getNetworkRequests(tabId?: number, limit = 50): NetworkRequestEntry[] {
    const targetId = tabId ?? this.activeTabId ?? -1
    const list = this.networkLogs.get(targetId) ?? []
    return list.slice(-Math.max(1, limit))
  }

  getBrowserSettings(): BrowserSettings {
    return { ...this.browserSettings }
  }

  private resolvePublicFileUrl(fileName: string) {
    const filePath = this.resolveAssetFilePath(fileName)
    return pathToFileURL(filePath).toString()
  }

  private resolveAssetFilePath(fileName: string) {
    const candidates: string[] = []
    const appRoot = process.env.APP_ROOT
    if (appRoot) {
      candidates.push(path.join(appRoot, 'public', fileName))
    }
    candidates.push(path.join(this.publicPath, fileName))
    if (appRoot) {
      candidates.push(path.join(appRoot, 'dist', fileName))
    }

    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return candidate
      }
    }

    return candidates[0]
  }

  private isSupportedNavigationUrl(url: string) {
    const lower = url.toLowerCase()
    return (
      lower.startsWith('http:') ||
      lower.startsWith('https:') ||
      lower.startsWith('file:') ||
      lower.startsWith('bret://')
    )
  }

  private isBretInternalUrl(url: string) {
    return url.toLowerCase().startsWith('bret://')
  }

  private isDownloadsPageUrl(url: string) {
    return url.toLowerCase().startsWith('bret://downloads')
  }

  private isHistoryPageUrl(url: string) {
    return url.toLowerCase().startsWith('bret://history')
  }

  private isSettingsPageUrl(url: string) {
    return url.toLowerCase().startsWith('bret://settings')
  }

  private isNewTabPageUrl(url: string) {
    return url.toLowerCase().endsWith('/new-tab.html') || url.toLowerCase().startsWith('bret://newtab')
  }

  private isHttpLikeUrl(url: string) {
    if (!url) return false
    const lower = url.toLowerCase()
    return lower.startsWith('http://') || lower.startsWith('https://')
  }

  private resolveTargetUrl(inputUrl: string): { loadUrl: string; displayUrl: string } {
    const internal = this.resolveInternalPageUrl(inputUrl)
    if (internal) {
      return internal
    }

    if (!/^(https?:\/\/|file:\/\/|bret:\/\/)/i.test(inputUrl)) {
      const normalized = `https://${inputUrl}`
      return { loadUrl: normalized, displayUrl: normalized }
    }

    return { loadUrl: inputUrl, displayUrl: inputUrl }
  }

  private resolveInternalPageUrl(url: string): { loadUrl: string; displayUrl: string } | null {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return null
    }

    if (parsed.protocol.toLowerCase() !== 'bret:') {
      return null
    }

    const page = parsed.hostname.toLowerCase() as InternalPageName
    if (!INTERNAL_PAGE_FILE_MAP[page]) {
      return null
    }

    const params = new URLSearchParams(parsed.searchParams)
    if (page === 'downloads') {
      this.applyDownloadsAction(params)
    }
    if (page === 'history') {
      this.applyHistoryAction(params)
    }
    if (page === 'settings') {
      this.applySettingsAction(params)
    }

    const normalizedSearch = params.toString()
    const search = normalizedSearch ? `?${normalizedSearch}` : ''
    const displayUrl = `bret://${page}${search}${parsed.hash || ''}`
    const loadUrl = `${this.resolvePublicFileUrl(INTERNAL_PAGE_FILE_MAP[page])}${search}${parsed.hash || ''}`
    return { loadUrl, displayUrl }
  }

  private applyDownloadsAction(params: URLSearchParams) {
    const action = params.get('action')
    if (!action) return

    if (action === 'clear') {
      this.downloadRecords = []
    }

    if (action === 'remove') {
      const recordId = params.get('id')
      if (recordId) {
        this.downloadRecords = this.downloadRecords.filter((item) => item.id !== recordId)
      }
    }

    params.delete('action')
    params.delete('id')
    this.broadcastDownloadsUpdate()
  }

  private applyHistoryAction(params: URLSearchParams) {
    const action = params.get('action')
    if (!action) return

    if (action === 'clear') {
      this.historyRecords = []
    }

    if (action === 'remove') {
      const recordId = params.get('id')
      if (recordId) {
        this.historyRecords = this.historyRecords.filter((item) => item.id !== recordId)
      }
    }

    params.delete('action')
    params.delete('id')
    this.broadcastHistoryUpdate()
  }

  private applySettingsAction(params: URLSearchParams) {
    const action = params.get('action')
    if (!action) return

    if (action === 'reset') {
      this.browserSettings = { ...DEFAULT_BROWSER_SETTINGS }
      this.saveSettingsToDisk()
      this.broadcastSettingsUpdate()
    }

    if (action === 'set') {
      const next: BrowserSettings = { ...this.browserSettings }
      const searchEngine = params.get('searchEngine')
      if (this.isSearchEngineKey(searchEngine)) {
        next.searchEngine = searchEngine
      }

      const homePage = params.get('homePage')
      if (typeof homePage === 'string') {
        const trimmed = homePage.trim()
        next.homePage = trimmed || DEFAULT_BROWSER_SETTINGS.homePage
      }

      next.askBeforeDownload = this.parseBooleanParam(params.get('askBeforeDownload'), next.askBeforeDownload)
      next.sendDoNotTrack = this.parseBooleanParam(params.get('sendDoNotTrack'), next.sendDoNotTrack)
      next.blockThirdPartyCookies = this.parseBooleanParam(
        params.get('blockThirdPartyCookies'),
        next.blockThirdPartyCookies,
      )

      this.browserSettings = next
      this.saveSettingsToDisk()
      this.broadcastSettingsUpdate()
    }

    params.delete('action')
    params.delete('searchEngine')
    params.delete('homePage')
    params.delete('askBeforeDownload')
    params.delete('sendDoNotTrack')
    params.delete('blockThirdPartyCookies')
  }

  private recordHistoryEntry(url: string, title?: string) {
    if (!this.shouldTrackHistory(url)) return

    const now = Date.now()
    const normalizedUrl = String(url)
    const existing = this.historyRecords.find((item) => item.url === normalizedUrl)

    if (existing) {
      existing.lastVisited = now
      existing.visitCount += 1
      if (title) {
        existing.title = title
      }
      this.historyRecords = [
        existing,
        ...this.historyRecords.filter((item) => item.id !== existing.id),
      ]
      this.broadcastHistoryUpdate()
      return
    }

    const record: HistoryRecord = {
      id: `history-${this.nextHistoryRecordId++}`,
      url: normalizedUrl,
      title: title || normalizedUrl,
      lastVisited: now,
      visitCount: 1,
    }

    this.historyRecords.unshift(record)
    if (this.historyRecords.length > this.maxHistoryRecords) {
      this.historyRecords = this.historyRecords.slice(0, this.maxHistoryRecords)
    }
    this.broadcastHistoryUpdate()
  }

  private updateHistoryTitle(url: string, title: string) {
    if (!title || !this.shouldTrackHistory(url)) return
    const existing = this.historyRecords.find((item) => item.url === url)
    if (!existing) return
    existing.title = title
    this.broadcastHistoryUpdate()
  }

  private shouldTrackHistory(url: string) {
    if (!url) return false
    const lower = url.toLowerCase()
    if (lower.startsWith('bret://')) return false
    if (lower === 'about:blank') return false
    if (lower.startsWith('devtools://')) return false
    if (lower.startsWith('chrome://')) return false
    if (lower.endsWith('/new-tab.html')) return false
    return true
  }

  private isSearchEngineKey(value: string | null): value is SearchEngineKey {
    return value === 'google' || value === 'bing' || value === 'baidu'
  }

  private parseBooleanParam(value: string | null, fallback: boolean) {
    if (value === '1' || value === 'true') return true
    if (value === '0' || value === 'false') return false
    return fallback
  }

  private loadSettingsFromDisk(): BrowserSettings {
    try {
      const raw = fs.readFileSync(this.settingsStoragePath, 'utf-8')
      const parsed = JSON.parse(raw) as Partial<BrowserSettings>
      const parsedSearchEngine = parsed.searchEngine ?? null
      return {
        searchEngine: this.isSearchEngineKey(parsedSearchEngine)
          ? parsedSearchEngine
          : DEFAULT_BROWSER_SETTINGS.searchEngine,
        homePage: typeof parsed.homePage === 'string' && parsed.homePage.trim()
          ? parsed.homePage.trim()
          : DEFAULT_BROWSER_SETTINGS.homePage,
        askBeforeDownload: typeof parsed.askBeforeDownload === 'boolean'
          ? parsed.askBeforeDownload
          : DEFAULT_BROWSER_SETTINGS.askBeforeDownload,
        sendDoNotTrack: typeof parsed.sendDoNotTrack === 'boolean'
          ? parsed.sendDoNotTrack
          : DEFAULT_BROWSER_SETTINGS.sendDoNotTrack,
        blockThirdPartyCookies: typeof parsed.blockThirdPartyCookies === 'boolean'
          ? parsed.blockThirdPartyCookies
          : DEFAULT_BROWSER_SETTINGS.blockThirdPartyCookies,
      }
    } catch {
      return { ...DEFAULT_BROWSER_SETTINGS }
    }
  }

  private saveSettingsToDisk() {
    try {
      fs.writeFileSync(this.settingsStoragePath, JSON.stringify(this.browserSettings, null, 2), 'utf-8')
    } catch {
      // 忽略写入失败，保持运行时可用
    }
  }

  private toDisplayUrl(rawUrl: string) {
    const internalUrl = this.fromInternalFileUrl(rawUrl)
    return internalUrl ?? rawUrl
  }

  private fromInternalFileUrl(rawUrl: string): string | null {
    let parsed: URL
    try {
      parsed = new URL(rawUrl)
    } catch {
      return null
    }

    if (parsed.protocol !== 'file:') return null

    let filePath = ''
    try {
      filePath = path.resolve(fileURLToPath(parsed))
    } catch {
      return null
    }

    for (const [page, fileName] of Object.entries(INTERNAL_PAGE_FILE_MAP)) {
      const internalPath = path.resolve(this.resolveAssetFilePath(fileName))
      if (filePath === internalPath) {
        return `bret://${page}${parsed.search}${parsed.hash}`
      }
    }
    return null
  }

  private getTabByWebContentsId(webContentsId: number | undefined) {
    if (typeof webContentsId !== 'number') return undefined
    const tabId = this.webContentsIdToTabId.get(webContentsId)
    if (!tabId) return undefined
    return this.tabs.get(tabId)
  }

  private shouldRenderHttpStatusError(statusCode: number) {
    return statusCode >= 400
  }

  private extractHttpStatusText(statusCode: number, statusLine?: string) {
    if (statusLine) {
      const fromHttpLine = statusLine.match(/^HTTP\/\d(?:\.\d)?\s+\d+\s*(.*)$/i)
      if (fromHttpLine && fromHttpLine[1]) {
        return fromHttpLine[1].trim()
      }
      const fromPlainLine = statusLine.match(/^\d+\s+(.*)$/)
      if (fromPlainLine && fromPlainLine[1]) {
        return fromPlainLine[1].trim()
      }
    }

    const commonMap: Record<number, string> = {
      400: 'Bad Request',
      401: 'Unauthorized',
      403: 'Forbidden',
      404: 'Not Found',
      408: 'Request Timeout',
      429: 'Too Many Requests',
      500: 'Internal Server Error',
      502: 'Bad Gateway',
      503: 'Service Unavailable',
      504: 'Gateway Timeout',
    }
    return commonMap[statusCode] || ''
  }

  private escapeHtml(value: string) {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
  }

  private normalizeErrorDescription(value: string) {
    return value.replace(/^net::/i, '').replace(/_/g, ' ').trim()
  }

  private resolveHost(url: string) {
    try {
      return new URL(url).host || url
    } catch {
      return url
    }
  }

  private getNavigationErrorTemplate() {
    if (this.navigationErrorTemplateCache !== null) {
      return this.navigationErrorTemplateCache
    }

    const filePath = this.resolveAssetFilePath('bret-error.html')
    try {
      this.navigationErrorTemplateCache = fs.readFileSync(filePath, 'utf-8')
    } catch {
      this.navigationErrorTemplateCache = ''
    }

    return this.navigationErrorTemplateCache
  }

  private replaceTemplateToken(template: string, token: string, value: string) {
    return template.split(token).join(value)
  }

  private buildNavigationErrorHtml(payload: NavigationErrorPayload) {
    const host = this.resolveHost(payload.url)
    const escapedRetryUrl = this.escapeHtml(payload.url)

    const title = payload.kind === 'http' ? '该网页无法正常运作' : '无法访问此网站'
    const subtitle = payload.kind === 'http'
      ? `${host} 目前无法处理此请求。`
      : `无法连接到 ${host}。`

    const statusLine = payload.kind === 'http' && typeof payload.statusCode === 'number'
      ? `HTTP ERROR ${payload.statusCode}`
      : typeof payload.errorCode === 'number'
        ? `错误代码：${payload.errorCode}`
        : '网络连接失败'

    const details: string[] = []
    if (payload.statusText) details.push(payload.statusText)
    if (payload.errorDescription) details.push(this.normalizeErrorDescription(payload.errorDescription))
    if (payload.serverMessage) details.push(payload.serverMessage)

    const detailItems = details
      .filter(Boolean)
      .map((item) => `<li>${this.escapeHtml(item)}</li>`)
      .join('')

    let template = this.getNavigationErrorTemplate()
    if (!template) {
      return ''
    }
    template = this.replaceTemplateToken(template, '{{PAGE_TITLE}}', this.escapeHtml(title))
    template = this.replaceTemplateToken(template, '{{TITLE}}', this.escapeHtml(title))
    template = this.replaceTemplateToken(template, '{{SUBTITLE}}', this.escapeHtml(subtitle))
    template = this.replaceTemplateToken(template, '{{STATUS_LINE}}', this.escapeHtml(statusLine))
    template = this.replaceTemplateToken(
      template,
      '{{DETAILS_BLOCK}}',
      detailItems ? `<ul class="details">${detailItems}</ul>` : '',
    )
    template = this.replaceTemplateToken(template, '{{RETRY_URL}}', escapedRetryUrl)
    return template
  }

  private async getCurrentPageTextSnippet(tab: Tab) {
    try {
      const text = await tab.view.webContents.executeJavaScript(
        `
          (() => {
            const value = (document.body?.innerText || '').replace(/\\s+/g, ' ').trim();
            return value.slice(0, 180);
          })();
        `,
        true,
      )
      return typeof text === 'string' ? text : ''
    } catch {
      return ''
    }
  }

  private shouldOverrideHttpErrorPage(snippet: string) {
    const normalized = snippet.trim().toLowerCase()
    if (!normalized) return true
    if (normalized.length <= 220) {
      return (
        normalized === 'not found' ||
        normalized.includes('domain not configured') ||
        normalized.includes('bad gateway') ||
        normalized.includes('gateway timeout') ||
        normalized.includes('service unavailable') ||
        normalized.includes('http error') ||
        normalized.includes('404') ||
        normalized.includes('502') ||
        normalized.includes('503') ||
        normalized.includes('504')
      )
    }
    return false
  }

  private async renderNavigationError(tab: Tab, payload: NavigationErrorPayload) {
    if (tab.view.webContents.isDestroyed()) return

    const finalPayload: NavigationErrorPayload = { ...payload }
    if (payload.kind === 'http') {
      const snippet = await this.getCurrentPageTextSnippet(tab)
      if (!this.shouldOverrideHttpErrorPage(snippet)) return
      if (snippet) {
        finalPayload.serverMessage = `服务器返回：${snippet}`
      }
    }

    const html = this.buildNavigationErrorHtml(finalPayload)
    if (!html) return
    const script = `
      (() => {
        const html = ${JSON.stringify(html).replace(/</g, '\\u003c')};
        document.open();
        document.write(html);
        document.close();
      })();
    `
    await tab.view.webContents.executeJavaScript(script, true).catch(() => {
      // 保持原始 URL，不做额外处理，避免地址栏被重置
    })
  }

  private ensureDownloadTracking() {
    if (this.downloadsHooked) return
    this.downloadsHooked = true

    session.defaultSession.on('will-download', (_event, item) => {
      this.trackDownloadItem(item)
    })
  }

  private trackDownloadItem(item: DownloadItem) {
    const record: DownloadRecord = {
      id: `download-${this.nextDownloadRecordId++}`,
      url: item.getURL(),
      filename: item.getFilename(),
      savePath: item.getSavePath() || undefined,
      state: item.isPaused() ? 'paused' : 'in_progress',
      receivedBytes: item.getReceivedBytes(),
      totalBytes: item.getTotalBytes(),
      startedAt: Date.now(),
    }

    this.downloadRecords.unshift(record)
    if (this.downloadRecords.length > this.maxDownloadRecords) {
      this.downloadRecords = this.downloadRecords.slice(0, this.maxDownloadRecords)
    }
    this.broadcastDownloadsUpdate()

    item.on('updated', (_, state) => {
      record.receivedBytes = item.getReceivedBytes()
      record.totalBytes = item.getTotalBytes()
      record.state = state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'in_progress'
      this.broadcastDownloadsUpdate()
    })

    item.once('done', (_, state) => {
      record.receivedBytes = item.getReceivedBytes()
      record.totalBytes = item.getTotalBytes()
      record.savePath = item.getSavePath() || record.savePath
      record.completedAt = Date.now()
      if (state === 'completed') record.state = 'completed'
      if (state === 'cancelled') record.state = 'cancelled'
      if (state === 'interrupted') record.state = 'interrupted'
      this.broadcastDownloadsUpdate()
    })
  }

  private broadcastDownloadsUpdate() {
    for (const tab of this.tabs.values()) {
      this.syncDownloadsToTab(tab)
    }
  }

  private syncDownloadsToTab(tab: Tab) {
    if (!this.isDownloadsPageUrl(tab.url)) return

    const payload = JSON.stringify(this.downloadRecords).replace(/</g, '\\u003c')
    const script = `
      window.__BRET_DOWNLOADS__ = ${payload};
      window.dispatchEvent(new CustomEvent('bret:downloads:update', { detail: window.__BRET_DOWNLOADS__ }));
    `

    tab.view.webContents.executeJavaScript(script, true).catch(() => {
      // 忽略页面尚未就绪导致的注入失败
    })
  }

  private broadcastHistoryUpdate() {
    for (const tab of this.tabs.values()) {
      this.syncHistoryToTab(tab)
    }
  }

  private syncHistoryToTab(tab: Tab) {
    if (!this.isHistoryPageUrl(tab.url)) return

    const payload = JSON.stringify(this.historyRecords).replace(/</g, '\\u003c')
    const script = `
      window.__BRET_HISTORY__ = ${payload};
      window.dispatchEvent(new CustomEvent('bret:history:update', { detail: window.__BRET_HISTORY__ }));
    `

    tab.view.webContents.executeJavaScript(script, true).catch(() => {
      // 忽略页面尚未就绪导致的注入失败
    })
  }

  private broadcastSettingsUpdate() {
    this.sendToUI('browser:settings:update', this.browserSettings)
    for (const tab of this.tabs.values()) {
      this.syncSettingsToTab(tab)
    }
  }

  private syncSettingsToTab(tab: Tab) {
    if (!this.isSettingsPageUrl(tab.url) && !this.isNewTabPageUrl(tab.url)) return

    const payload = JSON.stringify(this.browserSettings).replace(/</g, '\\u003c')
    const script = `
      window.__BRET_SETTINGS__ = ${payload};
      window.dispatchEvent(new CustomEvent('bret:settings:update', { detail: window.__BRET_SETTINGS__ }));
    `

    tab.view.webContents.executeJavaScript(script, true).catch(() => {
      // 忽略页面尚未就绪导致的注入失败
    })
  }

  private ensureNetworkLogging() {
    if (this.networkHooked) return
    this.networkHooked = true
    const webRequest = session.defaultSession.webRequest
    webRequest.onCompleted((details) => {
      this.pushNetworkLog(details.webContentsId, {
        url: details.url,
        method: details.method,
        statusCode: details.statusCode,
        resourceType: details.resourceType,
        fromCache: details.fromCache,
        timestamp: Date.now(),
      })

      if (
        details.resourceType === 'mainFrame' &&
        this.isHttpLikeUrl(details.url) &&
        this.shouldRenderHttpStatusError(details.statusCode)
      ) {
        const tab = this.getTabByWebContentsId(details.webContentsId)
        if (!tab) return
        if (tab.view.webContents.isDestroyed()) return
        if (tab.view.webContents.getURL() !== details.url) return

        const statusText = this.extractHttpStatusText(
          details.statusCode,
          typeof (details as { statusLine?: unknown }).statusLine === 'string'
            ? (details as { statusLine?: string }).statusLine
            : undefined,
        )

        tab.title = `HTTP ${details.statusCode}`
        const displayUrl = this.toDisplayUrl(details.url)
        tab.url = displayUrl
        this.sendToUI('tab:updated', { id: tab.id, change: { title: tab.title, url: displayUrl } })

        void this.renderNavigationError(tab, {
          kind: 'http',
          url: details.url,
          statusCode: details.statusCode,
          statusText,
        })
      }
    })
    webRequest.onErrorOccurred((details) => {
      this.pushNetworkLog(details.webContentsId, {
        url: details.url,
        method: details.method,
        error: details.error,
        resourceType: details.resourceType,
        fromCache: details.fromCache,
        timestamp: Date.now(),
      })
    })
  }

  private pushConsoleLog(tabId: number, entry: ConsoleMessageEntry) {
    const list = this.consoleLogs.get(tabId)
    if (!list) return
    list.push(entry)
    if (list.length > this.maxLogEntries) {
      list.splice(0, list.length - this.maxLogEntries)
    }
  }

  private pushNetworkLog(webContentsId: number | undefined, entry: NetworkRequestEntry) {
    if (typeof webContentsId !== 'number') return
    const tabId = this.webContentsIdToTabId.get(webContentsId)
    if (!tabId) return
    const list = this.networkLogs.get(tabId)
    if (!list) return
    list.push(entry)
    if (list.length > this.maxLogEntries) {
      list.splice(0, list.length - this.maxLogEntries)
    }
  }

  private normalizeConsoleLevel(level: number | string): ConsoleMessageEntry['level'] {
    if (typeof level === 'string') {
      const lower = level.toLowerCase()
      if (lower === 'warning') return 'warning'
      if (lower === 'error') return 'error'
      if (lower === 'debug') return 'debug'
      return 'info'
    }
    if (level === 0) return 'debug'
    if (level === 2) return 'warning'
    if (level === 3) return 'error'
    return 'info'
  }
}
