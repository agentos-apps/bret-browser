import { PRELOAD_PATH, VITE_PUBLIC } from '../constants'
import { createDevToolsMenu } from '../menus/devtools.menu'
import { AgentExecutor } from '../managers/AgentExecutor'
import { AgentOSAppService } from '../managers/AgentOSAppService'
import { LocalAgentService } from '../managers/LocalAgentService'
import { promptTakeScreenshotInUi } from '../ipc/takeScreenshotPromptBridge'
import { ShellViewManager } from '../managers/ShellViewManager'
import { TabManager } from '../managers/TabManager'
import { ViewLayoutManager } from '../managers/ViewLayoutManager'
import { createBrowserShortcutActionContext } from '../shortcuts/browserShortcuts'
import type { ManagerContext } from '../types'
import { isAssistantSidebarAvailable } from '../utils/assistantSidebar'
import type { AppRuntimeState } from './types'
import { Menu } from 'electron'

type BrowserModeRuntimeOptions = {
  getState: () => AppRuntimeState
  patchState: (patch: Partial<AppRuntimeState>) => void
  getManagerContext: () => ManagerContext
  getAgentOSAppService?: () => AgentOSAppService
}

export class BrowserModeRuntime {
  private readonly getState: () => AppRuntimeState
  private readonly patchState: (patch: Partial<AppRuntimeState>) => void
  private readonly getManagerContext: () => ManagerContext
  private readonly getAgentOSAppService: () => AgentOSAppService
  private readonly fallbackAgentOSAppService = new AgentOSAppService()

  constructor(options: BrowserModeRuntimeOptions) {
    this.getState = options.getState
    this.patchState = options.patchState
    this.getManagerContext = options.getManagerContext
    this.getAgentOSAppService = options.getAgentOSAppService || (() => this.fallbackAgentOSAppService)
  }

  async enter(): Promise<void> {
    const { win, appWindow } = this.getState()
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
      (settings) => {
        Menu.setApplicationMenu(createDevToolsMenu(this.getManagerContext(), settings.language))
      },
      shellViewManager.setChromeTransitionCover.bind(shellViewManager),
    )
    tabManager.setActiveTabChangedHandler((tab, requestedOpen) => {
      const open = requestedOpen && isAssistantSidebarAvailable(tab.url)
      viewLayoutManager.updateMetrics({ sidebarOpen: open })
      tabManager.refreshLayout()
      shellViewManager.refreshLayout()
      shellViewManager.sendToSide('sidebar:set', { open })
      shellViewManager.sendToTop('sidebar:set', { open })
    })
    tabManager.setBrowserShortcutActions(createBrowserShortcutActionContext(this.getManagerContext()))
    Menu.setApplicationMenu(createDevToolsMenu(this.getManagerContext(), tabManager.getBrowserSettings().language))

    const agentExecutor = new AgentExecutor(tabManager, {
      sendToOverlay: (channel, payload) => {
        shellViewManager.sendToOverlay(channel, payload)
      },
      openUrlInNewTab: (url) => {
        tabManager.createTab(url)
      },
      openUrlInSidebar: (url) => {
        const tab = tabManager.createTab(url)
        tabManager.setSidebarOpenForTab(tab.id, true)
      },
    })

    const agentOSAppService = this.getAgentOSAppService()
    const localAgentService = new LocalAgentService(agentExecutor, agentOSAppService.sdk, {
      getBrowserSettings: () => tabManager.getBrowserSettings(),
      documentConverterToolkit: agentOSAppService,
      promptTakeScreenshotAction: promptTakeScreenshotInUi,
    })

    this.patchState({
      viewLayoutManager,
      shellViewManager,
      tabManager,
      agentExecutor,
      localAgentService,
    })

    void this.getAgentOSAppService().start().catch((error) => {
      console.error('[AgentOS appkit] failed to auto-start on browser mode enter', error)
    })

    shellViewManager.broadcast('browser:settings:update', tabManager.getBrowserSettings())
    shellViewManager.broadcast('agentos:connection:update', this.getAgentOSAppService().getConnectionSnapshot())

    appWindow.setupResizeHandler(this.getManagerContext())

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
      localAgentService,
      tabManager,
      shellViewManager,
    } = this.getState()

    appWindow?.clearResizeHandler()

    localAgentService?.stopRun()
    tabManager?.closeAllTabs()
    shellViewManager?.destroy()

    this.patchState({
      viewLayoutManager: null,
      tabManager: null,
      agentExecutor: null,
      shellViewManager: null,
      localAgentService: null,
    })
  }
}
