import { app, Menu } from 'electron'
import path from 'node:path'
import { registerHttpAuthHandler } from '../auth/HttpAuthHandler'
import { registerAllHandlers } from '../ipc'
import { createDevToolsMenu } from '../menus/devtools.menu'
import { AgentOSAppService } from '../managers/AgentOSAppService'
import { AppWindow } from '../managers/AppWindow'
import type { ManagerContext } from '../types'
import { VITE_PUBLIC } from '../constants'
import { update } from '../update'
import { BrowserModeRuntime } from './BrowserModeRuntime'
import { registerAppLifecycleHandlers } from './lifecycle'
import type { AppRuntimeState } from './types'

export class AppBootstrap {
  private unregisterHttpAuthHandler: (() => void) | null = null

  private state: AppRuntimeState = {
    win: null,
    viewLayoutManager: null,
    tabManager: null,
    agentExecutor: null,
    shellViewManager: null,
    localAgentService: null,
    appWindow: null,
  }

  private readonly browserModeRuntime = new BrowserModeRuntime({
    getState: () => this.state,
    patchState: (patch) => {
      this.state = { ...this.state, ...patch }
    },
    getManagerContext: () => this.getManagerContext(),
    getAgentOSAppService: () => this.agentOSAppService,
  })

  private readonly agentOSAppService = new AgentOSAppService()

  async start(): Promise<void> {
    this.configureAppShell()
    this.registerLifecycleHandlers()
    registerAllHandlers(this.getManagerContext())
    this.agentOSAppService.onConnectionSnapshot((snapshot) => {
      this.state.shellViewManager?.broadcast('agentos:connection:update', snapshot)
    })

    const appMenu = createDevToolsMenu(this.getManagerContext())
    Menu.setApplicationMenu(appMenu)

    await this.agentOSAppService.start()
    await this.createWindow()
  }

  async createWindow(): Promise<void> {
    if (!this.unregisterHttpAuthHandler) {
      this.unregisterHttpAuthHandler = registerHttpAuthHandler(() => this.state.win)
    }

    const appWindow = new AppWindow()
    const win = appWindow.create()

    this.patchState({ appWindow, win })
    update(win)

    win.webContents.once('did-finish-load', () => {
      void this.enterBrowserMode()
    })
  }

  async enterBrowserMode(): Promise<void> {
    await this.browserModeRuntime.enter()
  }

  async exitBrowserMode(): Promise<void> {
    await this.browserModeRuntime.exit()
    await this.enterBrowserMode()
  }

  async cleanup(): Promise<void> {
    await this.browserModeRuntime.cleanup()
    await this.agentOSAppService.stop()
    this.unregisterHttpAuthHandler?.()
    this.unregisterHttpAuthHandler = null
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
      app.dock?.setIcon(path.join(VITE_PUBLIC, 'logo.png'))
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

  private getManagerContext(): ManagerContext {
    const getState = () => this.state
    const agentOSAppService = this.agentOSAppService

    return {
      get win() { return getState().win },
      get viewLayoutManager() { return getState().viewLayoutManager },
      get tabManager() { return getState().tabManager },
      get agentExecutor() { return getState().agentExecutor },
      get shellViewManager() { return getState().shellViewManager },
      get localAgentService() { return getState().localAgentService },
      get agentOSAppService() { return agentOSAppService },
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
