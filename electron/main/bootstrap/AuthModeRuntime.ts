import type { BrowserWindow } from 'electron'
import type { AppWindow } from '../managers/AppWindow'
import type { AuthManager } from '../managers/AuthManager'
import { logMainError } from '../utils/logger'

type AuthModeRuntimeOptions = {
  getWindow: () => BrowserWindow | null
  getAppWindow: () => AppWindow | null
  getAuthManager: () => AuthManager | null
  enterBrowserMode: () => Promise<void>
}

export class AuthModeRuntime {
  private readonly getWindow: () => BrowserWindow | null
  private readonly getAppWindow: () => AppWindow | null
  private readonly getAuthManager: () => AuthManager | null
  private readonly enterBrowserMode: () => Promise<void>

  constructor(options: AuthModeRuntimeOptions) {
    this.getWindow = options.getWindow
    this.getAppWindow = options.getAppWindow
    this.getAuthManager = options.getAuthManager
    this.enterBrowserMode = options.enterBrowserMode
  }

  async handleHostLoaded(): Promise<void> {
    const win = this.getWindow()
    const authManager = this.getAuthManager()
    if (!win || !authManager) return

    try {
      const authResult = await authManager.checkAuth()
      if (authResult.state === 'authenticated') {
        await this.enterBrowserMode()
        return
      }

      this.showNeedLogin(authResult)
    } catch (error) {
      logMainError('AuthModeRuntime', '启动阶段认证检查失败', error)
      this.showNeedLogin({ state: 'need_login' })
    }
  }

  showNeedLogin(payload: unknown = { state: 'need_login' }): void {
    const win = this.getWindow()
    if (!win) return

    this.applyAuthWindowState(win)
    win.webContents.send('auth:state-changed', payload)
    win.show()
  }

  private applyAuthWindowState(win: BrowserWindow): void {
    this.getAppWindow()?.clearResizeHandler()
    win.setResizable(false)
    win.setMinimumSize(400, 500)
    win.setSize(480, 640, true)
    win.center()

    if (process.platform === 'darwin') {
      win.setWindowButtonVisibility(false)
    }
  }
}
