import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const registerAllHandlersMock = vi.fn()
  const createDevToolsMenuMock = vi.fn(() => ({ id: 'menu' }))
  const registerAppLifecycleHandlersMock = vi.fn()
  const updateMock = vi.fn()
  const browserModeEnterMock = vi.fn().mockResolvedValue(undefined)
  const browserModeExitMock = vi.fn().mockResolvedValue(undefined)
  const browserModeCleanupMock = vi.fn().mockResolvedValue(undefined)
  const appQuitMock = vi.fn()
  const dialogShowErrorBoxMock = vi.fn()
  const menuSetApplicationMenuMock = vi.fn()
  const appDockSetIconMock = vi.fn()
  const appOnMock = vi.fn()
  const appRemoveListenerMock = vi.fn()

  function createWindow() {
    const onceHandlers = new Map<string, Function>()
    return {
      isMinimized: vi.fn(() => false),
      restore: vi.fn(),
      focus: vi.fn(),
      webContents: {
        once: vi.fn((event: string, handler: Function) => {
          onceHandlers.set(event, handler)
        }),
        send: vi.fn(),
        __emitOnce: (event: string) => {
          const handler = onceHandlers.get(event)
          if (handler) handler()
        },
      },
      show: vi.fn(),
      setResizable: vi.fn(),
      setMinimumSize: vi.fn(),
      setSize: vi.fn(),
      center: vi.fn(),
      setWindowButtonVisibility: vi.fn(),
    }
  }

  let currentWindow = createWindow()

  class MockAppWindow {
    create = vi.fn(() => currentWindow)
    getRendererUrl = vi.fn(() => 'http://127.0.0.1:7777/index.html?view=host')
    clearResizeHandler = vi.fn()
    setupResizeHandler = vi.fn()
  }

  return {
    registerAllHandlersMock,
    createDevToolsMenuMock,
    registerAppLifecycleHandlersMock,
    updateMock,
    browserModeEnterMock,
    browserModeExitMock,
    browserModeCleanupMock,
    appQuitMock,
    dialogShowErrorBoxMock,
    menuSetApplicationMenuMock,
    appDockSetIconMock,
    appOnMock,
    appRemoveListenerMock,
    MockAppWindow,
    getWindow: () => currentWindow,
    resetWindow: () => {
      currentWindow = createWindow()
    },
  }
})

vi.mock('electron', async () => {
  const actual = await vi.importActual<typeof import('electron')>('electron')
  return {
    ...actual,
    app: {
      dock: { setIcon: mocks.appDockSetIconMock },
      quit: mocks.appQuitMock,
      on: mocks.appOnMock,
      removeListener: mocks.appRemoveListenerMock,
    },
    dialog: {
      showErrorBox: mocks.dialogShowErrorBoxMock,
    },
    Menu: {
      setApplicationMenu: mocks.menuSetApplicationMenuMock,
    },
  }
})

vi.mock('../../main/ipc', () => ({
  registerAllHandlers: mocks.registerAllHandlersMock,
}))

vi.mock('../../main/menus/devtools.menu', () => ({
  createDevToolsMenu: mocks.createDevToolsMenuMock,
}))

vi.mock('../../main/bootstrap/lifecycle', () => ({
  registerAppLifecycleHandlers: mocks.registerAppLifecycleHandlersMock,
}))

vi.mock('../../main/update', () => ({
  update: mocks.updateMock,
}))

vi.mock('../../main/managers/AppWindow', () => ({
  AppWindow: mocks.MockAppWindow,
}))

vi.mock('../../main/bootstrap/BrowserModeRuntime', () => ({
  BrowserModeRuntime: class {
    enter = mocks.browserModeEnterMock
    exit = mocks.browserModeExitMock
    cleanup = mocks.browserModeCleanupMock
  },
}))

vi.mock('../../main/managers/AgentOSAppService', () => ({
  AgentOSAppService: class {
    sdk = {}
    start = vi.fn().mockResolvedValue(undefined)
    stop = vi.fn().mockResolvedValue(undefined)
    onConnectionSnapshot = vi.fn()
    getConnectionSnapshot = vi.fn(() => ({ status: 'connected', attempt: 0 }))
  },
}))

import { AppBootstrap } from '../../main/bootstrap/AppBootstrap'

describe('AppBootstrap smoke', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.resetWindow()
  })

  it('启动后在 host 加载完成时进入浏览器模式', async () => {
    const bootstrap = new AppBootstrap()

    await bootstrap.start()

    expect(mocks.registerAllHandlersMock).toHaveBeenCalled()
    expect(mocks.createDevToolsMenuMock).toHaveBeenCalled()
    expect(mocks.menuSetApplicationMenuMock).toHaveBeenCalledWith({ id: 'menu' })
    expect(mocks.updateMock).toHaveBeenCalledWith(mocks.getWindow())
    expect(mocks.appOnMock).toHaveBeenCalledWith('login', expect.any(Function))

    mocks.getWindow().webContents.__emitOnce('did-finish-load')
    await vi.waitFor(() => {
      expect(mocks.browserModeEnterMock).toHaveBeenCalled()
    })

    await bootstrap.cleanup()
    expect(mocks.appRemoveListenerMock).toHaveBeenCalledWith('login', expect.any(Function))
  })
})
