import { app, BrowserWindow, shell, ipcMain, session, Notification } from 'electron'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import os from 'node:os'
import { update } from './update'
import { ViewLayoutManager } from './ViewLayoutManager'
import { TabManager } from './TabManager'
import { AgentExecutor } from './AgentExecutor'
import { ShellViewManager } from './ShellViewManager'
import { BackendBridge } from './backend-bridge'

const require = createRequire(import.meta.url)
const __dirname = path.dirname(fileURLToPath(import.meta.url))

process.env.APP_ROOT = path.join(__dirname, '../..')

export const MAIN_DIST = path.join(process.env.APP_ROOT, 'dist-electron')
export const RENDERER_DIST = path.join(process.env.APP_ROOT, 'dist')
export const VITE_DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL

process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL
  ? path.join(process.env.APP_ROOT, 'public')
  : RENDERER_DIST

// Disable GPU Acceleration for Windows 7
if (os.release().startsWith('6.1')) app.disableHardwareAcceleration()

// Set application name for Windows 10+ notifications
if (process.platform === 'win32') app.setAppUserModelId(app.getName())

if (!app.requestSingleInstanceLock()) {
  app.quit()
  process.exit(0)
}

let win: BrowserWindow | null = null
let viewLayoutManager: ViewLayoutManager | null = null
let tabManager: TabManager | null = null
let agentExecutor: AgentExecutor | null = null
let shellViewManager: ShellViewManager | null = null
let backendBridge: BackendBridge | null = null

const preload = path.join(__dirname, '../preload/index.mjs')
const indexHtml = path.join(RENDERER_DIST, 'index.html')
const getRendererUrl = (view: 'host' | 'top' | 'side' | 'overlay') => {
  if (VITE_DEV_SERVER_URL) {
    return `${VITE_DEV_SERVER_URL}?view=${view}`
  }
  const url = pathToFileURL(indexHtml)
  url.searchParams.set('view', view)
  return url.toString()
}

async function createWindow() {
  win = new BrowserWindow({
    title: 'Bret 浏览器',
    icon: path.join(process.env.VITE_PUBLIC, 'icon.png'),
    width: 1600,
    height: 1000,
    minWidth: 900,
    minHeight: 700,
    webPreferences: {
      preload,
      // Secure defaults
      nodeIntegration: false,
      contextIsolation: true,
    },
    titleBarStyle: 'hidden', // Hide standard title bar
    trafficLightPosition: { x: 20, y: 15 }, // Native controls positioned as per Figma
  })

  // Initialize Managers
  viewLayoutManager = new ViewLayoutManager(win)
  shellViewManager = new ShellViewManager(win, viewLayoutManager, preload, getRendererUrl)
  shellViewManager.initialize()
  {
    const [width, height] = win.getContentSize()
    shellViewManager.broadcast('shell:window:metrics', { width, height })
  }
  tabManager = new TabManager(
    win,
    viewLayoutManager,
    process.env.VITE_PUBLIC!,
    shellViewManager.broadcast.bind(shellViewManager),
  )
  agentExecutor = new AgentExecutor(tabManager)
  backendBridge = new BackendBridge(agentExecutor, {
    backendURL: process.env.BRET_BROWSER_BACKEND_URL || 'http://127.0.0.1:8080',
  })
  // 延迟到真正需要时再注册后端，避免影响窗口启动

  if (VITE_DEV_SERVER_URL) {
    win.loadURL(getRendererUrl('host'))
    win.webContents.openDevTools({ mode: 'detach' })
  } else {
    win.loadURL(getRendererUrl('host'))
  }

  // Handle Downloads
  session.defaultSession.on('will-download', (event, item, webContents) => {
    // Set the save path, making Electron not to prompt a save dialog.
    // item.setSavePath('/tmp/save.pdf')

    item.on('updated', (event, state) => {
      if (state === 'interrupted') {
        console.log('Download is interrupted but can be resumed')
      } else if (state === 'progressing') {
        if (item.isPaused()) {
          console.log('Download is paused')
        } else {
          console.log(`Received bytes: ${item.getReceivedBytes()}`)
          // Update dock badge for progress on macOS
          if (process.platform === 'darwin') {
            app.dock?.setBadge(`${Math.round((item.getReceivedBytes() / item.getTotalBytes()) * 100)}%`)
          }
        }
      }
    })
    item.once('done', (event, state) => {
      if (process.platform === 'darwin') {
        app.dock?.setBadge('')
      }
      if (state === 'completed') {
        console.log('Download successfully')
        new Notification({
          title: 'Download Complete',
          body: `${item.getFilename()} has been saved.`
        }).show()
      } else {
        console.log(`Download failed: ${state}`)
      }
    })
  })

  // Initial Tab - 打开新标签页
  win.webContents.once('did-finish-load', () => {
    tabManager?.createTab()
  })

  // Handle Window Resize
  win.on('resize', () => {
    viewLayoutManager?.refreshWindowSize()
    tabManager?.refreshLayout()
    shellViewManager?.refreshLayout()
    if (win && shellViewManager) {
      const [width, height] = win.getContentSize()
      shellViewManager.broadcast('shell:window:metrics', { width, height })
    }
  })

  // Make all links open with the browser, not with the application
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https:')) shell.openExternal(url)
    return { action: 'deny' }
  })

  // Auto update
  update(win)
}

app.whenReady().then(() => {
  if (process.platform === 'darwin') {
    app.dock?.setIcon(path.join(process.env.VITE_PUBLIC, 'icon_mac.png'))
  }
  createWindow()
})

app.on('before-quit', () => {
  backendBridge?.stop().catch((error) => {
    console.error('Backend bridge 关闭失败:', error)
  })
})

app.on('window-all-closed', () => {
  win = null
  if (process.platform !== 'darwin') app.quit()
})

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore()
    win.focus()
  }
})

app.on('activate', () => {
  const allWindows = BrowserWindow.getAllWindows()
  if (allWindows.length) {
    allWindows[0].focus()
  } else {
    createWindow()
  }
})

// --- IPC Handlers ---

// Window Controls
ipcMain.on('window:close', () => win?.close())
ipcMain.on('window:minimize', () => win?.minimize())
ipcMain.on('window:maximize', () => {
  if (win?.isMaximized()) {
    win.unmaximize()
  } else {
    win?.maximize()
  }
})

// Renderer -> Main: Layout Updates
ipcMain.on('shell:layout:update', (_, metrics) => {
  if (viewLayoutManager && tabManager) {
    viewLayoutManager.updateMetrics(metrics)
    tabManager.refreshLayout()
    shellViewManager?.refreshLayout()
  }
})

ipcMain.on('shell:tabs:sync:request', (event) => {
  if (!tabManager) return
  event.sender.send('tab:sync', {
    tabs: tabManager.listTabs().map((tab) => ({
      id: tab.id,
      title: tab.title,
      url: tab.url,
      favicon: tab.favicon,
    })),
    activeTabId: tabManager.getActiveTabId(),
  })
})

ipcMain.on('shell:window:metrics:request', (event) => {
  if (!win) return
  const [width, height] = win.getContentSize()
  event.sender.send('shell:window:metrics', { width, height })
})

// Renderer -> Main: Create Tab
ipcMain.on('shell:tabs:create', (_, url) => {
  tabManager?.createTab(url)
})

// Renderer -> Main: Switch Tab
ipcMain.on('shell:tabs:switch', (_, { id }) => {
  tabManager?.setActiveTab(id)
})

// Renderer -> Main: Close Tab
ipcMain.on('shell:tabs:close', (_, { id }) => {
  tabManager?.closeTab(id)
})

// Renderer -> Main: Navigation
ipcMain.on('shell:navigate', (_, { id, url }) => {
  tabManager?.loadURL(id, url)
})

ipcMain.on('shell:reload', (_, { id }) => {
  tabManager?.reload(id)
})

ipcMain.on('shell:goBack', (_, { id }) => {
  tabManager?.goBack(id)
})

ipcMain.on('shell:goForward', (_, { id }) => {
  tabManager?.goForward(id)
})

ipcMain.on('shell:overlay:tooltip:show', (_event, payload) => {
  shellViewManager?.sendToOverlay('overlay:tooltip:show', payload)
})

ipcMain.on('shell:overlay:tooltip:hide', () => {
  shellViewManager?.sendToOverlay('overlay:tooltip:hide')
})

ipcMain.on('shell:overlay:omnibox:show', (_event, payload) => {
  shellViewManager?.sendToOverlay('overlay:omnibox:show', payload)
})

ipcMain.on('shell:overlay:omnibox:update', (_event, payload) => {
  shellViewManager?.sendToOverlay('overlay:omnibox:update', payload)
})

ipcMain.on('shell:overlay:omnibox:hide', () => {
  shellViewManager?.sendToOverlay('overlay:omnibox:hide')
})

ipcMain.on('shell:overlay:interactive', (_event, { interactive }) => {
  shellViewManager?.setOverlayInteractive(Boolean(interactive))
})

ipcMain.on('shell:overlay:bounds', (_event, bounds) => {
  if (!shellViewManager) return
  if (!bounds) {
    shellViewManager.setOverlayBounds(null)
    return
  }
  shellViewManager.setOverlayBounds(bounds)
})

ipcMain.on('shell:omnibox:request-close', () => {
  shellViewManager?.sendToTop('omnibox:request-close')
})

ipcMain.on('shell:omnibox:select', (_event, { url }) => {
  shellViewManager?.sendToTop('omnibox:select', { url })
})

ipcMain.on('shell:sidebar:toggle', () => {
  if (!viewLayoutManager) {
    shellViewManager?.sendToSide('sidebar:toggle')
    return
  }
  const metrics = viewLayoutManager.getMetrics()
  const nextOpen = !metrics.sidebarOpen
  viewLayoutManager.updateMetrics({ sidebarOpen: nextOpen })
  tabManager?.refreshLayout()
  shellViewManager?.refreshLayout()
  shellViewManager?.sendToSide('sidebar:set', { open: nextOpen })
})

// Agent Handlers
ipcMain.handle('agent:read-page', async () => {
  return await agentExecutor?.readPage()
})

ipcMain.handle('agent:tool', async (_, toolCall) => {
  return await agentExecutor?.executeTool(toolCall)
})

ipcMain.handle('agent:client-id', async () => {
  return backendBridge?.getClientId() || null
})

ipcMain.handle('agent:ensure-bridge', async () => {
  if (!backendBridge) return false
  await backendBridge.ensureRegistered()
  return true
})
