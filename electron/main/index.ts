import { app, BrowserWindow, Menu, dialog } from 'electron'
import path from 'node:path'
import os from 'node:os'
import { update } from './update'
import { ViewLayoutManager } from './managers/ViewLayoutManager'
import { TabManager } from './managers/TabManager'
import { AgentExecutor } from './managers/AgentExecutor'
import { ShellViewManager } from './managers/ShellViewManager'
import { BackendBridge } from './managers/BackendBridge'
import { BackendProcessManager } from './managers/BackendProcessManager'
import { AuthManager } from './managers/AuthManager'
import { AppWindow } from './managers/AppWindow'
import { RecordingStatePublisher } from './managers/RecordingStatePublisher'
import { RecordingCoordinator } from './managers/RecordingCoordinator'
import { registerAllHandlers } from './ipc'
import { createDevToolsMenu } from './menus/devtools.menu'
import { VITE_PUBLIC, PRELOAD_PATH } from './constants'
import type { ManagerContext } from './types'

// Disable GPU Acceleration for Windows 7
if (os.release().startsWith('6.1')) app.disableHardwareAcceleration()

// 明确设置应用名，避免 macOS 开发环境菜单首项回退为 Electron
// 必须在 app.ready() 之前调用
app.setName('Bret')

// Set application name for Windows 10+ notifications
if (process.platform === 'win32') app.setAppUserModelId(app.getName())

if (!app.requestSingleInstanceLock()) {
  app.quit()
  process.exit(0)
}

// 全局状态管理
let win: BrowserWindow | null = null
let authManager: AuthManager | null = null
let viewLayoutManager: ViewLayoutManager | null = null
let tabManager: TabManager | null = null
let agentExecutor: AgentExecutor | null = null
let shellViewManager: ShellViewManager | null = null
let backendBridge: BackendBridge | null = null
let backendProcessManager: BackendProcessManager | null = null
let recordingCoordinator: RecordingCoordinator | null = null
let recordingStatePublisher: RecordingStatePublisher | null = null
let appWindow: AppWindow | null = null
const DEV_RESTART_MESSAGE = 'bret-browser:dev-restart'

/**
 * 创建应用主窗口
 */
async function createWindow() {
  // 创建窗口管理器
  appWindow = new AppWindow()
  win = appWindow.create()

  // 等待 host 页面加载完成后再检查认证
  win.webContents.once('did-finish-load', async () => {
    try {
      const authResult = await authManager!.checkAuth()

      if (authResult.state === 'authenticated') {
        // 无需登录，直接进入浏览器模式（enterBrowserMode 会显示大窗口）
        await enterBrowserMode()
      } else {
        // 需要登录，先显示小窗口，再通知 renderer
        win?.show()
        win?.webContents.send('auth:state-changed', authResult)
      }
    } catch (error) {
      console.error('启动阶段认证检查失败:', error)
      win?.show()
      win?.webContents.send('auth:state-changed', { state: 'need_login' })
    }
  })

  // 自动更新
  update(win)
}

/**
 * 进入浏览器模式 (Phase 2)
 * 
 * 优化说明：
 * 1. 先隐藏窗口，避免用户看到窗口属性变化的中间状态
 * 2. 批量设置所有窗口属性，减少重绘次数
 * 3. 等待关键 views 加载完成后再显示窗口
 * 4. 确保用户看到的是"已就绪"的浏览器界面，消除"跳舞"效果
 */
async function enterBrowserMode() {
  if (!win || !appWindow) return
  
  // ===== Phase 2: 浏览器阶段 =====
  
  // 步骤 1: 隐藏窗口，创建视觉盲区
  win.hide()
  
  // 步骤 2: 批量设置窗口属性（在隐藏状态下完成，避免可见的重绘）
  win.setResizable(true)
  win.setMinimumSize(900, 700)
  win.setSize(1600, 1000, true)
  win.center()
  
  if (process.platform === 'darwin') {
    win.setWindowButtonVisibility(true)
  }

  // 步骤 3-5: 初始化所有 Manager 并等待关键内容加载
  viewLayoutManager = new ViewLayoutManager(win)
  shellViewManager = new ShellViewManager(
    win, 
    viewLayoutManager, 
    PRELOAD_PATH,
    appWindow.getRendererUrl.bind(appWindow)
  )
  
  // 等待 shellViewManager 初始化完成（关键 views 加载完成）
  await shellViewManager.initialize()
  
  // 步骤 6: 广播窗口尺寸
  {
    const [width, height] = win.getContentSize()
    shellViewManager.broadcast('shell:window:metrics', { width, height })
  }
  
  // 步骤 7: 初始化其他 Manager
  tabManager = new TabManager(
    win,
    viewLayoutManager,
    VITE_PUBLIC,
    shellViewManager.broadcast.bind(shellViewManager),
    () => backendProcessManager?.getBaseUrl() || process.env.BRET_BROWSER_BACKEND_URL || 'http://127.0.0.1:8080',
  )
  
  agentExecutor = new AgentExecutor(tabManager, {
    sendToOverlay: (channel, payload) => {
      shellViewManager?.sendToOverlay(channel, payload)
    },
  })
  
  backendBridge = new BackendBridge(agentExecutor, {
    backendURL: backendProcessManager?.getBaseUrl() || process.env.BRET_BROWSER_BACKEND_URL || 'http://127.0.0.1:8080',
  })
  recordingCoordinator = new RecordingCoordinator({
    getActiveTabUrl: () => tabManager?.getActiveTab()?.url || '',
    getAgentExecutor: () => agentExecutor,
    pollIntervalMs: 800,
  })
  recordingStatePublisher = new RecordingStatePublisher({
    getRecordingCoordinator: () => recordingCoordinator,
    sendToOverlay: (channel, payload) => shellViewManager?.sendToOverlay(channel, payload),
    pollIntervalMs: 500,
  })
  recordingStatePublisher.start()
  
  // 步骤 8: 设置窗口调整大小事件处理器
  const context = getManagerContext()
  appWindow.setupResizeHandler(context)
  
  // 步骤 9: 通知 HostViewApp 切换到透明模式
  win.webContents.send('auth:state-changed', {
    state: 'authenticated',
    user: authManager?.getUser(),
  })
  
  // 步骤 10: 显示窗口（此时所有内容已准备就绪）
  win.show()
  
  // 步骤 11: 创建第一个标签页
  tabManager.createTab()
}

/**
 * 退出浏览器模式 (回到登录页)
 * 
 * 清理步骤:
 * 1. 隐藏窗口
 * 2. 停止 BackendBridge
 * 3. 关闭所有标签页
 * 4. 销毁所有 Shell 视图
 * 5. 重置所有 Manager 引用
 * 6. 恢复窗口到登录页状态
 * 7. 通知 HostViewApp 切换到 need_login 状态
 * 8. 显示窗口
 */
async function exitBrowserMode() {
  console.log('[exitBrowserMode] 开始退出浏览器模式')
  
  if (!win) {
    console.log('[exitBrowserMode] 窗口不存在，退出')
    return
  }
  
  // 步骤 1: 隐藏窗口
  console.log('[exitBrowserMode] 步骤 1: 隐藏窗口')
  win.hide()
  
  // 步骤 2: 停止 BackendBridge
  console.log('[exitBrowserMode] 步骤 2: 停止 BackendBridge')
  if (backendBridge) {
    await backendBridge.stop()
    backendBridge = null
  }
  
  if (recordingStatePublisher) {
    recordingStatePublisher.stop()
    recordingStatePublisher = null
  }

  if (recordingCoordinator) {
    recordingCoordinator.destroy()
    recordingCoordinator = null
  }
  
  // 步骤 3: 关闭所有标签页
  console.log('[exitBrowserMode] 步骤 3: 关闭所有标签页')
  if (tabManager) {
    tabManager.closeAllTabs()
    tabManager = null
  }
  
  // 步骤 4: 销毁所有 Shell 视图
  console.log('[exitBrowserMode] 步骤 4: 销毁所有 Shell 视图')
  if (shellViewManager) {
    shellViewManager.destroy()
    shellViewManager = null
  }
  
  // 步骤 5: 重置所有 Manager 引用
  console.log('[exitBrowserMode] 步骤 5: 重置所有 Manager 引用')
  viewLayoutManager = null
  agentExecutor = null
  
  // 步骤 6: 恢复窗口到登录页状态
  console.log('[exitBrowserMode] 步骤 6: 恢复窗口属性')
  win.setResizable(false)
  win.setMinimumSize(400, 500)
  win.setSize(480, 640, true)
  win.center()
  
  if (process.platform === 'darwin') {
    win.setWindowButtonVisibility(false)
  }
  
  // 步骤 7: 通知 HostViewApp 切换到 need_login 状态
  console.log('[exitBrowserMode] 步骤 7: 通知 HostViewApp 切换状态')
  win.webContents.send('auth:state-changed', { state: 'need_login' })
  
  // 步骤 8: 显示窗口
  console.log('[exitBrowserMode] 步骤 8: 显示窗口')
  win.show()
  
  console.log('[exitBrowserMode] 退出浏览器模式完成')
}

/**
 * 获取 Manager 上下文（使用 getter 动态访问全局变量）
 */
function getManagerContext(): ManagerContext {
  return {
    get win() { return win },
    get authManager() { return authManager },
    get viewLayoutManager() { return viewLayoutManager },
    get tabManager() { return tabManager },
    get agentExecutor() { return agentExecutor },
    get shellViewManager() { return shellViewManager },
    get backendBridge() { return backendBridge },
    get backendProcessManager() { return backendProcessManager },
    get recordingCoordinator() { return recordingCoordinator },
    get recordingStatePublisher() { return recordingStatePublisher },
    enterBrowserMode,
    exitBrowserMode,
  }
}

app.whenReady().then(async () => {
  if (process.platform === 'darwin') {
    app.dock?.setIcon(path.join(VITE_PUBLIC, 'icon_mac.png'))
  }

  backendProcessManager = new BackendProcessManager({
    defaultBaseUrl: process.env.BRET_BROWSER_BACKEND_URL || 'http://127.0.0.1:8080',
  })

  try {
    await backendProcessManager.start()
  } catch (error: any) {
    console.error('Backend 启动失败:', error)
    dialog.showErrorBox('Bret 启动失败', error?.message || '内置 backend 启动失败。')
    app.quit()
    return
  }
  
  // 初始化 AuthManager（必须在注册 IPC 处理器之前）
  authManager = new AuthManager({
    backendURL: backendProcessManager.getBaseUrl(),
  })
  
  // 注册所有 IPC 处理器
  registerAllHandlers(getManagerContext())
  
  // 始终设置应用菜单，确保编辑快捷键可用；开发模式额外显示 DevTools 菜单
  const appMenu = createDevToolsMenu(getManagerContext())
  Menu.setApplicationMenu(appMenu)
  
  // 创建主窗口
  createWindow()
})

if (import.meta.env.DEV) {
  process.on('message', (message) => {
    if (message === DEV_RESTART_MESSAGE) {
      app.quit()
    }
  })
}

process.on('uncaughtException', (error) => {
  console.error('主进程未捕获异常:', error)
})

process.on('unhandledRejection', (reason) => {
  console.error('主进程未处理 Promise 拒绝:', reason)
})

app.on('before-quit', () => {
  backendProcessManager?.stop().catch((error) => {
    console.error('Backend process 关闭失败:', error)
  })
  backendBridge?.stop().catch((error) => {
    console.error('Backend bridge 关闭失败:', error)
  })
  recordingStatePublisher?.stop()
  recordingCoordinator?.destroy()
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
