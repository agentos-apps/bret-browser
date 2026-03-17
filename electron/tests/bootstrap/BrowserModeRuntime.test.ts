import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const initializeShellViewManagerMock = vi.fn()
  const broadcastShellViewManagerMock = vi.fn()
  const sendToOverlayMock = vi.fn()
  const destroyShellViewManagerMock = vi.fn()
  const setBrowserShortcutActionsShellViewManagerMock = vi.fn()
  const createTabMock = vi.fn()
  const closeAllTabsMock = vi.fn()
  const getActiveTabMock = vi.fn()
  const setBrowserShortcutActionsTabManagerMock = vi.fn()
  const backendBridgeStopMock = vi.fn()
  const recordingPublisherStartMock = vi.fn()
  const recordingPublisherStopMock = vi.fn()
  const recordingCoordinatorDestroyMock = vi.fn()

  return {
    initializeShellViewManagerMock,
    broadcastShellViewManagerMock,
    sendToOverlayMock,
    destroyShellViewManagerMock,
    setBrowserShortcutActionsShellViewManagerMock,
    createTabMock,
    closeAllTabsMock,
    getActiveTabMock,
    setBrowserShortcutActionsTabManagerMock,
    backendBridgeStopMock,
    recordingPublisherStartMock,
    recordingPublisherStopMock,
    recordingCoordinatorDestroyMock,
    shellViewManagerInstance: {
      initialize: initializeShellViewManagerMock,
      broadcast: broadcastShellViewManagerMock,
      sendToOverlay: sendToOverlayMock,
      destroy: destroyShellViewManagerMock,
      setBrowserShortcutActions: setBrowserShortcutActionsShellViewManagerMock,
    },
    tabManagerInstance: {
      createTab: createTabMock,
      closeAllTabs: closeAllTabsMock,
      getActiveTab: getActiveTabMock,
      setBrowserShortcutActions: setBrowserShortcutActionsTabManagerMock,
    },
    backendBridgeInstance: {
      stop: backendBridgeStopMock,
    },
    recordingStatePublisherInstance: {
      start: recordingPublisherStartMock,
      stop: recordingPublisherStopMock,
    },
    recordingCoordinatorInstance: {
      destroy: recordingCoordinatorDestroyMock,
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
  },
}))

vi.mock('../../main/managers/TabManager', () => ({
  TabManager: class {
    createTab = mocks.createTabMock
    closeAllTabs = mocks.closeAllTabsMock
    getActiveTab = mocks.getActiveTabMock
    setBrowserShortcutActions = mocks.setBrowserShortcutActionsTabManagerMock
  },
}))

vi.mock('../../main/managers/AgentExecutor', () => ({
  AgentExecutor: class {
    kind = 'executor'
  },
}))

vi.mock('../../main/managers/BackendBridge', () => ({
  BackendBridge: class {
    stop = mocks.backendBridgeStopMock
  },
}))

vi.mock('../../main/managers/RecordingCoordinator', () => ({
  RecordingCoordinator: class {
    destroy = mocks.recordingCoordinatorDestroyMock
  },
}))

vi.mock('../../main/managers/RecordingStatePublisher', () => ({
  RecordingStatePublisher: class {
    start = mocks.recordingPublisherStartMock
    stop = mocks.recordingPublisherStopMock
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

    const authManager = {
      getUser: vi.fn(() => ({ id: 'user-1', username: 'alice' })),
    }

    const state = {
      win,
      appWindow,
      authManager,
      viewLayoutManager: null,
      tabManager: null,
      agentExecutor: null,
      shellViewManager: null,
      backendBridge: null,
      backendProcessManager: null,
      recordingCoordinator: null,
      recordingStatePublisher: null,
    }

    const patchState = vi.fn((patch: Record<string, unknown>) => {
      Object.assign(state, patch)
    })

    return { state, patchState, win, appWindow, authManager }
  }

  it('进入浏览器模式时完成 manager 初始化并创建首个标签页', async () => {
    const { state, patchState, win, appWindow, authManager } = createState()
    const runtime = new BrowserModeRuntime({
      getState: () => state as never,
      patchState,
      getManagerContext: () => ({ tabManager: state.tabManager } as never),
      getBackendBaseUrl: () => 'http://127.0.0.1:8080',
    })

    await runtime.enter()

    expect(win.hide).toHaveBeenCalled()
    expect(win.setResizable).toHaveBeenCalledWith(true)
    expect(mocks.initializeShellViewManagerMock).toHaveBeenCalled()
    expect(mocks.broadcastShellViewManagerMock).toHaveBeenCalledWith('shell:window:metrics', { width: 1440, height: 900 })
    expect(mocks.recordingPublisherStartMock).toHaveBeenCalled()
    expect(appWindow.setupResizeHandler).toHaveBeenCalled()
    expect(win.webContents.send).toHaveBeenCalledWith('auth:state-changed', {
      state: 'authenticated',
      user: authManager.getUser(),
    })
    expect(win.show).toHaveBeenCalled()
    expect(mocks.createTabMock).toHaveBeenCalled()
    expect(patchState).toHaveBeenCalled()
  })

  it('退出时清理已有 browser managers', async () => {
    const { state, patchState, win, appWindow } = createState()
    state.backendBridge = { stop: mocks.backendBridgeStopMock } as never
    state.recordingStatePublisher = {
      start: mocks.recordingPublisherStartMock,
      stop: mocks.recordingPublisherStopMock,
    } as never
    state.recordingCoordinator = { destroy: mocks.recordingCoordinatorDestroyMock } as never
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
    } as never

    const runtime = new BrowserModeRuntime({
      getState: () => state as never,
      patchState,
      getManagerContext: () => ({}) as never,
      getBackendBaseUrl: () => 'http://127.0.0.1:8080',
    })

    await runtime.exit()

    expect(win.hide).toHaveBeenCalled()
    expect(appWindow.clearResizeHandler).toHaveBeenCalled()
    expect(mocks.backendBridgeStopMock).toHaveBeenCalled()
    expect(mocks.recordingPublisherStopMock).toHaveBeenCalled()
    expect(mocks.recordingCoordinatorDestroyMock).toHaveBeenCalled()
    expect(mocks.closeAllTabsMock).toHaveBeenCalled()
    expect(mocks.destroyShellViewManagerMock).toHaveBeenCalled()
    expect(patchState).toHaveBeenCalledWith({
      viewLayoutManager: null,
      tabManager: null,
      agentExecutor: null,
      shellViewManager: null,
      backendBridge: null,
      recordingCoordinator: null,
      recordingStatePublisher: null,
    })
  })
})
