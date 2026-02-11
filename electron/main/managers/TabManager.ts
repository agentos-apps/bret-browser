import { BrowserWindow, WebContentsView, Menu, MenuItem, shell, session } from 'electron'
import { ViewLayoutManager } from './ViewLayoutManager'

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

export class TabManager {
  private tabs: Map<number, Tab> = new Map()
  private activeTabId: number | null = null
  private window: BrowserWindow
  private layoutManager: ViewLayoutManager
  private nextTabId = 1
  private newTabUrl: string
  private broadcastToUI?: (channel: string, payload?: any) => void
  private consoleLogs: Map<number, ConsoleMessageEntry[]> = new Map()
  private networkLogs: Map<number, NetworkRequestEntry[]> = new Map()
  private webContentsIdToTabId: Map<number, number> = new Map()
  private networkHooked = false
  private readonly maxLogEntries = 200

  constructor(
    window: BrowserWindow,
    layoutManager: ViewLayoutManager,
    publicPath: string,
    broadcastToUI?: (channel: string, payload?: any) => void,
  ) {
    this.window = window
    this.layoutManager = layoutManager
    this.newTabUrl = `file://${publicPath}/new-tab.html`
    this.broadcastToUI = broadcastToUI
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
    const targetUrl = url || this.newTabUrl
    
    const view = new WebContentsView({
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      }
    })

    // Handle new windows
    view.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('http:') || url.startsWith('https:') || url.startsWith('file:')) {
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
      url: targetUrl
    }

    this.tabs.set(id, tab)
    this.consoleLogs.set(id, [])
    this.networkLogs.set(id, [])
    this.webContentsIdToTabId.set(view.webContents.id, id)
    this.ensureNetworkLogging()

    // Load URL
    view.webContents.loadURL(targetUrl)
    
    // Listen for title updates
    view.webContents.on('page-title-updated', (_, title) => {
      tab.title = title
      this.sendToUI('tab:updated', { id, change: { title } })
    })

    // Listen for URL updates (navigation)
    view.webContents.on('did-navigate', (_, newUrl) => {
      tab.url = newUrl
      this.sendToUI('tab:updated', { id, change: { url: newUrl } })
    })
    
    view.webContents.on('did-navigate-in-page', (_, newUrl) => {
      tab.url = newUrl
      this.sendToUI('tab:updated', { id, change: { url: newUrl } })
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
    
    // Ensure protocol
    if (!url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('file://')) {
      url = 'https://' + url
    }
    
    tab.view.webContents.loadURL(url)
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

  private pushNetworkLog(webContentsId: number, entry: NetworkRequestEntry) {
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
