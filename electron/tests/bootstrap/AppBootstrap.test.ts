import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const registerAllHandlersMock = vi.fn()
  const createDevToolsMenuMock = vi.fn(() => ({ id: 'menu' }))
  const registerAppLifecycleHandlersMock = vi.fn()
  const updateMock = vi.fn()
  const backendStartMock = vi.fn().mockResolvedValue(undefined)
  const backendStopMock = vi.fn().mockResolvedValue(undefined)
  const backendGetBaseUrlMock = vi.fn(() => 'http://127.0.0.1:19090')
  const browserModeEnterMock = vi.fn().mockResolvedValue(undefined)
  const browserModeExitMock = vi.fn().mockResolvedValue(undefined)
  const browserModeCleanupMock = vi.fn().mockResolvedValue(undefined)
  const authCheckAuthMock = vi.fn()
  const appQuitMock = vi.fn()
  const dialogShowErrorBoxMock = vi.fn()
  const menuSetApplicationMenuMock = vi.fn()
  const appDockSetIconMock = vi.fn()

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
    backendStartMock,
    backendStopMock,
    backendGetBaseUrlMock,
    browserModeEnterMock,
    browserModeExitMock,
    browserModeCleanupMock,
    authCheckAuthMock,
    appQuitMock,
    dialogShowErrorBoxMock,
    menuSetApplicationMenuMock,
    appDockSetIconMock,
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

vi.mock('../../main/managers/AuthManager', () => ({
  AuthManager: class {
    checkAuth = mocks.authCheckAuthMock
    getUser = vi.fn(() => ({ id: 'user-1', username: 'alice' }))
  },
}))

vi.mock('../../main/managers/BackendProcessManager', () => ({
  BackendProcessManager: class {
    start = mocks.backendStartMock
    stop = mocks.backendStopMock
    getBaseUrl = mocks.backendGetBaseUrlMock
    getConfig = vi.fn(() => ({ baseUrl: mocks.backendGetBaseUrlMock(), managed: true, pid: 1 }))
  },
}))

vi.mock('../../main/bootstrap/BrowserModeRuntime', () => ({
  BrowserModeRuntime: class {
    enter = mocks.browserModeEnterMock
    exit = mocks.browserModeExitMock
    cleanup = mocks.browserModeCleanupMock
  },
}))

import { AppBootstrap } from '../../main/bootstrap/AppBootstrap'

describe('AppBootstrap smoke', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.resetWindow()
  })

  it('启动后在 host 加载完成且认证通过时进入浏览器模式', async () => {
    mocks.authCheckAuthMock.mockResolvedValue({ state: 'authenticated', user: { id: 'user-1' } })
    const bootstrap = new AppBootstrap()

    await bootstrap.start()

    expect(mocks.backendStartMock).toHaveBeenCalled()
    expect(mocks.registerAllHandlersMock).toHaveBeenCalled()
    expect(mocks.createDevToolsMenuMock).toHaveBeenCalled()
    expect(mocks.menuSetApplicationMenuMock).toHaveBeenCalledWith({ id: 'menu' })
    expect(mocks.updateMock).toHaveBeenCalledWith(mocks.getWindow())

    mocks.getWindow().webContents.__emitOnce('did-finish-load')
    await vi.waitFor(() => {
      expect(mocks.authCheckAuthMock).toHaveBeenCalled()
      expect(mocks.browserModeEnterMock).toHaveBeenCalled()
    })
  })

  it('启动后在认证未通过时停留登录态', async () => {
    mocks.authCheckAuthMock.mockResolvedValue({ state: 'need_login' })
    const bootstrap = new AppBootstrap()

    await bootstrap.start()
    mocks.getWindow().webContents.__emitOnce('did-finish-load')

    await vi.waitFor(() => {
      expect(mocks.authCheckAuthMock).toHaveBeenCalled()
    })

    expect(mocks.browserModeEnterMock).not.toHaveBeenCalled()
    expect(mocks.getWindow().webContents.send).toHaveBeenCalledWith('auth:state-changed', { state: 'need_login' })
    expect(mocks.getWindow().show).toHaveBeenCalled()
  })
})
