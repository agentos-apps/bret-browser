import { app, dialog, Menu } from 'electron'
import path from 'node:path'
import { registerAllHandlers } from '../ipc'
import { createDevToolsMenu } from '../menus/devtools.menu'
import { AppWindow } from '../managers/AppWindow'
import { AuthManager } from '../managers/AuthManager'
import { BackendProcessManager } from '../managers/BackendProcessManager'
import type { ManagerContext } from '../types'
import { VITE_PUBLIC } from '../constants'
import { update } from '../update'
import { logMainError } from '../utils/logger'
import { AuthModeRuntime } from './AuthModeRuntime'
import { BrowserModeRuntime } from './BrowserModeRuntime'
import { registerAppLifecycleHandlers } from './lifecycle'
import type { AppRuntimeState } from './types'

const DEFAULT_BACKEND_BASE_URL = 'http://127.0.0.1:8080'

export class AppBootstrap {
  private state: AppRuntimeState = {
    win: null,
    authManager: null,
    viewLayoutManager: null,
    tabManager: null,
    agentExecutor: null,
    shellViewManager: null,
    backendBridge: null,
    backendProcessManager: null,
    recordingCoordinator: null,
    recordingStatePublisher: null,
    appWindow: null,
  }

  private readonly browserModeRuntime = new BrowserModeRuntime({
    getState: () => this.state,
    patchState: (patch) => {
      this.state = { ...this.state, ...patch }
    },
    getManagerContext: () => this.getManagerContext(),
    getBackendBaseUrl: () => this.getBackendBaseUrl(),
  })

  private readonly authModeRuntime = new AuthModeRuntime({
    getWindow: () => this.state.win,
    getAppWindow: () => this.state.appWindow,
    getAuthManager: () => this.state.authManager,
    enterBrowserMode: () => this.enterBrowserMode(),
  })

  async start(): Promise<void> {
    this.configureAppShell()
    this.registerLifecycleHandlers()
    await this.initializeBackend()
    this.initializeAuth()
    registerAllHandlers(this.getManagerContext())

    const appMenu = createDevToolsMenu(this.getManagerContext())
    Menu.setApplicationMenu(appMenu)

    await this.createWindow()
  }

  async createWindow(): Promise<void> {
    const appWindow = new AppWindow()
    const win = appWindow.create()

    this.patchState({ appWindow, win })
    update(win)

    win.webContents.once('did-finish-load', () => {
      void this.authModeRuntime.handleHostLoaded()
    })
  }

  async enterBrowserMode(): Promise<void> {
    await this.browserModeRuntime.enter()
  }

  async exitBrowserMode(): Promise<void> {
    await this.browserModeRuntime.exit()
    this.authModeRuntime.showNeedLogin()
  }

  async cleanup(): Promise<void> {
    await this.browserModeRuntime.cleanup()
    await this.state.backendProcessManager?.stop()
  }

  clearWindowReference(): void {
    this.patchState({ win: null, appWindow: null })
  }

  focusWindow(): void {
    const { win } = this.state
    if (!win) return

    if (win.isMinimized()) {
      win.restore()
    }
    win.focus()
  }

  private configureAppShell(): void {
    if (process.platform === 'darwin') {
      app.dock?.setIcon(path.join(VITE_PUBLIC, 'icon_mac.png'))
    }
  }

  private registerLifecycleHandlers(): void {
    registerAppLifecycleHandlers({
      createWindow: () => this.createWindow(),
      clearWindowReference: () => this.clearWindowReference(),
      focusWindow: () => this.focusWindow(),
      cleanup: () => this.cleanup(),
    })
  }

  private async initializeBackend(): Promise<void> {
    const backendProcessManager = new BackendProcessManager({
      defaultBaseUrl: this.getBackendBaseUrl(),
    })

    this.patchState({ backendProcessManager })

    try {
      await backendProcessManager.start()
    } catch (error) {
      logMainError('AppBootstrap', 'Backend 启动失败', error)
      dialog.showErrorBox('Bret 启动失败', error instanceof Error ? error.message : '内置 backend 启动失败。')
      app.quit()
      throw error
    }
  }

  private initializeAuth(): void {
    const backendURL = this.state.backendProcessManager?.getBaseUrl() || this.getBackendBaseUrl()
    const authManager = new AuthManager({ backendURL })
    this.patchState({ authManager })
  }

  private getBackendBaseUrl(): string {
    return this.state.backendProcessManager?.getBaseUrl()
      || process.env.BRET_BROWSER_BACKEND_URL
      || DEFAULT_BACKEND_BASE_URL
  }

  private getManagerContext(): ManagerContext {
    const getState = () => this.state

    return {
      get win() { return getState().win },
      get authManager() { return getState().authManager },
      get viewLayoutManager() { return getState().viewLayoutManager },
      get tabManager() { return getState().tabManager },
      get agentExecutor() { return getState().agentExecutor },
      get shellViewManager() { return getState().shellViewManager },
      get backendBridge() { return getState().backendBridge },
      get backendProcessManager() { return getState().backendProcessManager },
      get recordingCoordinator() { return getState().recordingCoordinator },
      get recordingStatePublisher() { return getState().recordingStatePublisher },
      enterBrowserMode: () => this.enterBrowserMode(),
      exitBrowserMode: () => this.exitBrowserMode(),
    }
  }

  private patchState(patch: Partial<AppRuntimeState>): void {
    this.state = { ...this.state, ...patch }
  }
}

const bootstrap = new AppBootstrap()

export function getAppBootstrap(): AppBootstrap {
  return bootstrap
}
