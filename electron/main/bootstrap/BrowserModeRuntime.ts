import { PRELOAD_PATH, VITE_PUBLIC } from '../constants'
import { createDevToolsMenu } from '../menus/devtools.menu'
import { AgentExecutor } from '../managers/AgentExecutor'
import { AgentOSAppService } from '../managers/AgentOSAppService'
import { LocalAgentService } from '../managers/LocalAgentService'
import { RecordingCoordinator } from '../managers/RecordingCoordinator'
import { RecordingStatePublisher } from '../managers/RecordingStatePublisher'
import { ShellViewManager } from '../managers/ShellViewManager'
import { TabManager } from '../managers/TabManager'
import { ViewLayoutManager } from '../managers/ViewLayoutManager'
import { createBrowserShortcutActionContext } from '../shortcuts/browserShortcuts'
import type { ManagerContext } from '../types'
import type { AppRuntimeState } from './types'
import { Menu } from 'electron'

type BrowserModeRuntimeOptions = {
  getState: () => AppRuntimeState
  patchState: (patch: Partial<AppRuntimeState>) => void
  getManagerContext: () => ManagerContext
  getBackendBaseUrl: () => string
  getAgentOSAppService?: () => AgentOSAppService
}

export class BrowserModeRuntime {
  private readonly getState: () => AppRuntimeState
  private readonly patchState: (patch: Partial<AppRuntimeState>) => void
  private readonly getManagerContext: () => ManagerContext
  private readonly getBackendBaseUrl: () => string
  private readonly getAgentOSAppService: () => AgentOSAppService
  private readonly fallbackAgentOSAppService = new AgentOSAppService()

  constructor(options: BrowserModeRuntimeOptions) {
    this.getState = options.getState
    this.patchState = options.patchState
    this.getManagerContext = options.getManagerContext
    this.getBackendBaseUrl = options.getBackendBaseUrl
    this.getAgentOSAppService = options.getAgentOSAppService || (() => this.fallbackAgentOSAppService)
  }

  async enter(): Promise<void> {
    const { win, appWindow, authManager } = this.getState()
    if (!win || !appWindow) return

    await this.cleanupBrowserManagers()

    win.hide()
    win.setResizable(true)
    win.setMinimumSize(900, 700)
    win.setSize(1600, 1000, true)
    win.center()

    if (process.platform === 'darwin') {
      win.setWindowButtonVisibility(true)
    }

    const viewLayoutManager = new ViewLayoutManager(win)
    const shellViewManager = new ShellViewManager(
      win,
      viewLayoutManager,
      PRELOAD_PATH,
      appWindow.getRendererUrl.bind(appWindow),
    )
    shellViewManager.setBrowserShortcutActions(createBrowserShortcutActionContext(this.getManagerContext()))

    await shellViewManager.initialize()

    const [width, height] = win.getContentSize()
    shellViewManager.broadcast('shell:window:metrics', { width, height })

    const tabManager = new TabManager(
      win,
      viewLayoutManager,
      VITE_PUBLIC,
      shellViewManager.broadcast.bind(shellViewManager),
      this.getBackendBaseUrl,
      (settings) => {
        Menu.setApplicationMenu(createDevToolsMenu(this.getManagerContext(), settings.language))
      },
    )
    tabManager.setBrowserShortcutActions(createBrowserShortcutActionContext(this.getManagerContext()))
    Menu.setApplicationMenu(createDevToolsMenu(this.getManagerContext(), tabManager.getBrowserSettings().language))

    const agentExecutor = new AgentExecutor(tabManager, {
      sendToOverlay: (channel, payload) => {
        shellViewManager.sendToOverlay(channel, payload)
      },
      openUrlInSidebar: (url) => {
        tabManager.createTab(url)
        viewLayoutManager.updateMetrics({ sidebarOpen: true })
        shellViewManager.refreshLayout()
        shellViewManager.sendToSide('sidebar:set', { open: true })
        shellViewManager.sendToTop('sidebar:set', { open: true })
      },
    })

    const localAgentService = new LocalAgentService(agentExecutor, this.getAgentOSAppService().sdk)

    const recordingCoordinator = new RecordingCoordinator({
      getActiveTabUrl: () => tabManager.getActiveTab()?.url || '',
      getAgentExecutor: () => agentExecutor,
      pollIntervalMs: 800,
    })

    const recordingStatePublisher = new RecordingStatePublisher({
      getRecordingCoordinator: () => recordingCoordinator,
      sendToOverlay: (channel, payload) => shellViewManager.sendToOverlay(channel, payload),
      pollIntervalMs: 500,
    })

    recordingStatePublisher.start()

    this.patchState({
      viewLayoutManager,
      shellViewManager,
      tabManager,
      agentExecutor,
      backendBridge: null,
      recordingCoordinator,
      recordingStatePublisher,
      localAgentService,
    })

    shellViewManager.broadcast('browser:settings:update', tabManager.getBrowserSettings())
    shellViewManager.broadcast('agentos:connection:update', this.getAgentOSAppService().getConnectionSnapshot())

    appWindow.setupResizeHandler(this.getManagerContext())

    win.webContents.send('auth:state-changed', {
      state: 'authenticated',
      user: authManager?.getUser(),
    })

    win.show()
    tabManager.createTab()
  }

  async exit(): Promise<void> {
    const { win } = this.getState()
    if (!win) return

    win.hide()
    await this.cleanupBrowserManagers()
  }

  async cleanup(): Promise<void> {
    await this.cleanupBrowserManagers()
  }

  private async cleanupBrowserManagers(): Promise<void> {
    const {
      appWindow,
      recordingStatePublisher,
      recordingCoordinator,
      localAgentService,
      tabManager,
      shellViewManager,
    } = this.getState()

    appWindow?.clearResizeHandler()

    recordingStatePublisher?.stop()
    recordingCoordinator?.destroy()
    localAgentService?.stopRun()
    tabManager?.closeAllTabs()
    shellViewManager?.destroy()

    this.patchState({
      viewLayoutManager: null,
      tabManager: null,
      agentExecutor: null,
      shellViewManager: null,
      backendBridge: null,
      recordingCoordinator: null,
      recordingStatePublisher: null,
      localAgentService: null,
    })
  }
}
