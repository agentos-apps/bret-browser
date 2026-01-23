import { BrowserWindow, WebContentsView, Menu, MenuItem, shell } from 'electron'
import { ViewLayoutManager } from './ViewLayoutManager'

export interface Tab {
  id: number
  view: WebContentsView
  title: string
  url: string
  favicon?: string
}

export class TabManager {
  private tabs: Map<number, Tab> = new Map()
  private activeTabId: number | null = null
  private window: BrowserWindow
  private layoutManager: ViewLayoutManager
  private nextTabId = 1
  private newTabUrl: string
  private broadcastToUI?: (channel: string, payload?: any) => void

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
}
