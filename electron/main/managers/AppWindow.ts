import { BrowserWindow, shell, session, Notification, app, nativeTheme } from 'electron'
import { pathToFileURL } from 'node:url'
import path from 'node:path'
import { 
  VITE_DEV_SERVER_URL, 
  VITE_PUBLIC, 
  PRELOAD_PATH, 
  INDEX_HTML_PATH 
} from '../constants'
import type { ManagerContext } from '../types'
import { bindStandardEditShortcuts } from '../shortcuts/editShortcuts'

/**
 * 应用窗口管理器
 * 负责创建和管理主窗口，处理窗口相关事件
 */
export class AppWindow {
  private win: BrowserWindow | null = null
  private readonly shouldOpenDevTools = process.env.BRET_OPEN_DEVTOOLS === '1'
  private resizeHandler: (() => void) | null = null

  /**
   * 创建主窗口
   */
  create(): BrowserWindow {
    this.win = new BrowserWindow({
      title: 'Bret',
      icon: path.join(VITE_PUBLIC, 'logo.png'),
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#1a1a1a' : '#f8fafc',
      width: 480,
      height: 640,
      minWidth: 400,
      minHeight: 500,
      resizable: false, // 登录时不可调整大小
      webPreferences: {
        preload: PRELOAD_PATH,
        // 安全默认配置
        nodeIntegration: false,
        contextIsolation: true,
      },
      titleBarStyle: 'hidden', // 隐藏标准标题栏
      trafficLightPosition: { x: 20, y: 15 }, // 原生控制按钮位置
      fullscreenable: true,
      simpleFullscreen: false,
      show: false, // 先隐藏，等加载好再显示
    })

    if (process.platform === 'darwin') {
      this.win.setWindowButtonVisibility(false)
    }

    // 显式设置窗口标题，确保显示正确的应用名称
    this.win.setTitle('Bret')

    bindStandardEditShortcuts(this.win.webContents)

    // 注意：不在 ready-to-show 时自动显示窗口
    // 而是根据认证状态决定何时显示（未认证显示小窗口，已认证显示大窗口）

    // 设置窗口事件处理器
    this.setupDownloadHandler()
    this.setupLinkHandler()

    // 加载 Host 视图（用于显示认证 UI）
    if (VITE_DEV_SERVER_URL) {
      this.win.loadURL(this.getRendererUrl('host'))
      if (this.shouldOpenDevTools) {
        this.win.webContents.openDevTools({ mode: 'detach' })
      }
    } else {
      this.win.loadURL(this.getRendererUrl('host'))
    }

    return this.win
  }

  /**
   * 设置窗口调整大小事件处理器
   */
  setupResizeHandler(context: ManagerContext) {
    if (!this.win) return

    this.clearResizeHandler()

    this.resizeHandler = () => {
      context.viewLayoutManager?.refreshWindowSize()
      context.tabManager?.refreshLayout()
      context.shellViewManager?.refreshLayout()
      
      if (this.win && context.shellViewManager) {
        const [width, height] = this.win.getContentSize()
        context.shellViewManager.broadcast('shell:window:metrics', { width, height })
      }
    }

    this.win.on('resize', this.resizeHandler)
  }

  clearResizeHandler() {
    if (!this.win || !this.resizeHandler) return
    this.win.removeListener('resize', this.resizeHandler)
    this.resizeHandler = null
  }

  /**
   * 设置下载事件处理器
   */
  private setupDownloadHandler() {
    session.defaultSession.on('will-download', (_event, item, _webContents) => {
      item.on('updated', (_event, state) => {
        if (state === 'interrupted') {
          console.log('下载已中断，但可以恢复')
        } else if (state === 'progressing') {
          if (item.isPaused()) {
            console.log('下载已暂停')
          } else {
            console.log(`已接收字节数: ${item.getReceivedBytes()}`)
            if (process.platform === 'darwin') {
              app.dock?.setBadge(`${Math.round((item.getReceivedBytes() / item.getTotalBytes()) * 100)}%`)
            }
          }
        }
      })

      item.once('done', (_event, state) => {
        if (process.platform === 'darwin') {
          app.dock?.setBadge('')
        }
        if (state === 'completed') {
          console.log('下载成功')
          new Notification({
            title: '下载完成',
            body: `${item.getFilename()} 已保存。`
          }).show()
        } else {
          console.log(`下载失败: ${state}`)
        }
      })
    })
  }

  /**
   * 设置链接打开处理器
   * 所有外部链接使用系统浏览器打开，而不是在应用内打开
   */
  private setupLinkHandler() {
    if (!this.win) return

    this.win.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https:')) shell.openExternal(url)
      return { action: 'deny' }
    })
  }

  /**
   * 生成渲染进程 URL
   */
  getRendererUrl(view: 'host' | 'top' | 'side' | 'overlay'): string {
    if (VITE_DEV_SERVER_URL) {
      return `${VITE_DEV_SERVER_URL}?view=${view}`
    }
    const url = pathToFileURL(INDEX_HTML_PATH)
    url.searchParams.set('view', view)
    return url.toString()
  }

  /**
   * 获取窗口实例
   */
  getWindow(): BrowserWindow | null {
    return this.win
  }
}
