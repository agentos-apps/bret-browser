import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const initializeShellViewManagerMock = vi.fn()
  const broadcastShellViewManagerMock = vi.fn()
  const sendToOverlayMock = vi.fn()
  const destroyShellViewManagerMock = vi.fn()
  const setBrowserShortcutActionsShellViewManagerMock = vi.fn()
  const setChromeTransitionCoverShellViewManagerMock = vi.fn()
  const createTabMock = vi.fn()
  const closeAllTabsMock = vi.fn()
  const getActiveTabMock = vi.fn()
  const setActiveTabChangedHandlerMock = vi.fn()
  const setBrowserShortcutActionsTabManagerMock = vi.fn()
  const agentOSStartMock = vi.fn(async () => undefined)

  return {
    initializeShellViewManagerMock,
    broadcastShellViewManagerMock,
    sendToOverlayMock,
    destroyShellViewManagerMock,
    setBrowserShortcutActionsShellViewManagerMock,
    setChromeTransitionCoverShellViewManagerMock,
    createTabMock,
    closeAllTabsMock,
    getActiveTabMock,
    setActiveTabChangedHandlerMock,
    setBrowserShortcutActionsTabManagerMock,
    agentOSStartMock,
    shellViewManagerInstance: {
      initialize: initializeShellViewManagerMock,
      broadcast: broadcastShellViewManagerMock,
      sendToOverlay: sendToOverlayMock,
      destroy: destroyShellViewManagerMock,
      setBrowserShortcutActions: setBrowserShortcutActionsShellViewManagerMock,
      setChromeTransitionCover: setChromeTransitionCoverShellViewManagerMock,
    },
    tabManagerInstance: {
      createTab: createTabMock,
      closeAllTabs: closeAllTabsMock,
      getActiveTab: getActiveTabMock,
      setActiveTabChangedHandler: setActiveTabChangedHandlerMock,
      setBrowserShortcutActions: setBrowserShortcutActionsTabManagerMock,
      getBrowserSettings: vi.fn(() => ({ language: 'system' })),
    },
  }
})

vi.mock('electron', async () => {
  const actual = await vi.importActual<typeof import('electron')>('electron')
  return {
    ...actual,
    app: {
      getLocale: vi.fn(() => 'en-US'),
    },
    Menu: {
      buildFromTemplate: vi.fn(() => ({})),
      setApplicationMenu: vi.fn(),
    },
  }
})

vi.mock('../../main/managers/ViewLayoutManager', () => ({
  ViewLayoutManager: class {
    kind = 'layout'
  },
}))

vi.mock('../../main/managers/ShellViewManager', () => ({
  ShellViewManager: class {
    initialize = mocks.initializeShellViewManagerMock
    broadcast = mocks.broadcastShellViewManagerMock
    sendToOverlay = mocks.sendToOverlayMock
    destroy = mocks.destroyShellViewManagerMock
    setBrowserShortcutActions = mocks.setBrowserShortcutActionsShellViewManagerMock
    setChromeTransitionCover = mocks.setChromeTransitionCoverShellViewManagerMock
  },
}))

vi.mock('../../main/managers/TabManager', () => ({
  TabManager: class {
    createTab = mocks.createTabMock
    closeAllTabs = mocks.closeAllTabsMock
    getActiveTab = mocks.getActiveTabMock
    setActiveTabChangedHandler = mocks.setActiveTabChangedHandlerMock
    setBrowserShortcutActions = mocks.setBrowserShortcutActionsTabManagerMock
    getBrowserSettings = mocks.tabManagerInstance.getBrowserSettings
  },
}))

vi.mock('../../main/managers/AgentExecutor', () => ({
  AgentExecutor: class {
    kind = 'executor'
  },
}))

vi.mock('../../main/managers/LocalAgentService', () => ({
  LocalAgentService: class {
    stopRun = vi.fn()
  },
}))

import { BrowserModeRuntime } from '../../main/bootstrap/BrowserModeRuntime'

describe('BrowserModeRuntime', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  function createState() {
    const win = {
      hide: vi.fn(),
      setResizable: vi.fn(),
      setMinimumSize: vi.fn(),
      setSize: vi.fn(),
      center: vi.fn(),
      setWindowButtonVisibility: vi.fn(),
      getContentSize: vi.fn(() => [1440, 900]),
      show: vi.fn(),
      webContents: {
        send: vi.fn(),
      },
    }

    const appWindow = {
      getRendererUrl: vi.fn(() => 'http://127.0.0.1:7777/index.html'),
      setupResizeHandler: vi.fn(),
      clearResizeHandler: vi.fn(),
    }

    const state = {
      win,
      appWindow,
      viewLayoutManager: null,
      tabManager: null,
      agentExecutor: null,
      shellViewManager: null,
      localAgentService: null,
    }

    const patchState = vi.fn((patch: Record<string, unknown>) => {
      Object.assign(state, patch)
    })

    return { state, patchState, win, appWindow }
  }

  it('进入浏览器模式时完成 manager 初始化并创建首个标签页', async () => {
    const { state, patchState, win, appWindow } = createState()
    const runtime = new BrowserModeRuntime({
      getState: () => state as never,
      patchState,
      getManagerContext: () => ({ tabManager: state.tabManager } as never),
      getAgentOSAppService: () => ({
        start: mocks.agentOSStartMock,
        getConnectionSnapshot: () => ({ status: 'reconnecting', attempt: 0 }),
        sdk: {},
      } as never),
    })

    await runtime.enter()

    expect(win.hide).toHaveBeenCalled()
    expect(win.setResizable).toHaveBeenCalledWith(true)
    expect(mocks.initializeShellViewManagerMock).toHaveBeenCalled()
    expect(mocks.broadcastShellViewManagerMock).toHaveBeenCalledWith('shell:window:metrics', { width: 1440, height: 900 })
    expect(mocks.agentOSStartMock).toHaveBeenCalled()
    expect(mocks.broadcastShellViewManagerMock).toHaveBeenCalledWith('agentos:connection:update', { status: 'reconnecting', attempt: 0 })
    expect(appWindow.setupResizeHandler).toHaveBeenCalled()
    expect(win.show).toHaveBeenCalled()
    expect(mocks.createTabMock).toHaveBeenCalled()
    expect(patchState).toHaveBeenCalled()
  })

  it('退出时清理已有 browser managers', async () => {
    const { state, patchState, win, appWindow } = createState()
    state.tabManager = {
      createTab: mocks.createTabMock,
      closeAllTabs: mocks.closeAllTabsMock,
      getActiveTab: mocks.getActiveTabMock,
      setBrowserShortcutActions: mocks.setBrowserShortcutActionsTabManagerMock,
    } as never
    state.shellViewManager = {
      initialize: mocks.initializeShellViewManagerMock,
      broadcast: mocks.broadcastShellViewManagerMock,
      sendToOverlay: mocks.sendToOverlayMock,
      destroy: mocks.destroyShellViewManagerMock,
      setBrowserShortcutActions: mocks.setBrowserShortcutActionsShellViewManagerMock,
      setChromeTransitionCover: mocks.setChromeTransitionCoverShellViewManagerMock,
    } as never

    const runtime = new BrowserModeRuntime({
      getState: () => state as never,
      patchState,
      getManagerContext: () => ({}) as never,
    })

    await runtime.exit()

    expect(win.hide).toHaveBeenCalled()
    expect(appWindow.clearResizeHandler).toHaveBeenCalled()
    expect(mocks.closeAllTabsMock).toHaveBeenCalled()
    expect(mocks.destroyShellViewManagerMock).toHaveBeenCalled()
    expect(patchState).toHaveBeenCalledWith({
      viewLayoutManager: null,
      tabManager: null,
      agentExecutor: null,
      shellViewManager: null,
      localAgentService: null,
    })
  })
})
