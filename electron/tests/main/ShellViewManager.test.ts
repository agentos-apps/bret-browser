import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const bindStandardEditShortcutsMock = vi.fn()
  const bindBrowserShortcutsMock = vi.fn()
  const viewInstances: any[] = []

  class MockWebContentsView {
    webContents: any
    setBounds = vi.fn()
    setBackgroundColor = vi.fn()
    setIgnoreMouseEvents = vi.fn()

    constructor() {
      const onceHandlers = new Map<string, Function>()
      this.webContents = {
        loadURL: vi.fn((url: string) => {
          this.webContents.__loadedUrl = url
        }),
        once: vi.fn((event: string, handler: Function) => {
          onceHandlers.set(event, handler)
        }),
        send: vi.fn(),
        focus: vi.fn(),
        openDevTools: vi.fn(),
        setBackgroundColor: vi.fn(),
        __emitOnce: (event: string) => {
          const handler = onceHandlers.get(event)
          if (handler) handler()
        },
      }
      viewInstances.push(this)
    }
  }

  return {
    bindStandardEditShortcutsMock,
    bindBrowserShortcutsMock,
    viewInstances,
    MockWebContentsView,
  }
})

vi.mock('electron', async () => {
  const actual = await vi.importActual<typeof import('electron')>('electron')
  return {
    ...actual,
    WebContentsView: mocks.MockWebContentsView,
  }
})

vi.mock('../../main/shortcuts/editShortcuts', () => ({
  bindStandardEditShortcuts: mocks.bindStandardEditShortcutsMock,
}))

vi.mock('../../main/shortcuts/browserShortcuts', () => ({
  bindBrowserShortcuts: mocks.bindBrowserShortcutsMock,
}))

import { ShellViewManager } from '../../main/managers/ShellViewManager'

describe('ShellViewManager', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.viewInstances.length = 0
  })

  function createManager() {
    const window = {
      isDestroyed: vi.fn(() => false),
      contentView: {
        addChildView: vi.fn(),
        removeChildView: vi.fn(),
      },
    }
    const layoutManager = {
      applyToSideView: vi.fn(),
      applyToTopView: vi.fn(),
      getOverlayBounds: vi.fn(() => ({ x: 0, y: 0, width: 1280, height: 720 })),
    }
    const resolveUrl = vi.fn((view: string) => `https://app.local/${view}.html`)
    const manager = new ShellViewManager(
      window as never,
      layoutManager as never,
      '/preload.js',
      resolveUrl,
    )

    return { manager, window, layoutManager, resolveUrl }
  }

  it('initialize 会创建 top/side/overlay 视图并应用布局', async () => {
    const { manager, window, layoutManager, resolveUrl } = createManager()
    manager.setBrowserShortcutActions({
      createTab: vi.fn(),
      closeActiveTab: vi.fn(),
      toggleActiveTabBookmark: vi.fn(),
      showFindInPage: vi.fn(),
      focusOmnibox: vi.fn(),
      goBackActiveTab: vi.fn(),
      goForwardActiveTab: vi.fn(),
      reloadActiveTab: vi.fn(),
      forceReloadActiveTab: vi.fn(),
      switchToLastTab: vi.fn(),
      switchToTabByIndex: vi.fn(),
    })
    const initPromise = manager.initialize()

    expect(mocks.viewInstances).toHaveLength(3)
    expect(resolveUrl).toHaveBeenNthCalledWith(1, 'side')
    expect(resolveUrl).toHaveBeenNthCalledWith(2, 'top')
    expect(resolveUrl).toHaveBeenNthCalledWith(3, 'overlay')
    expect(window.contentView.addChildView).toHaveBeenCalledTimes(3)
    expect(layoutManager.applyToSideView).toHaveBeenCalledWith(mocks.viewInstances[0])
    expect(layoutManager.applyToTopView).toHaveBeenCalledWith(mocks.viewInstances[1])
    expect(mocks.viewInstances[2].setBounds).toHaveBeenCalledWith({ x: 0, y: 0, width: 0, height: 0 })

    mocks.viewInstances[1].webContents.__emitOnce('did-finish-load')
    mocks.viewInstances[0].webContents.__emitOnce('did-finish-load')
    await initPromise

    expect(mocks.bindStandardEditShortcutsMock).toHaveBeenCalledTimes(3)
    expect(mocks.bindBrowserShortcutsMock).toHaveBeenCalledTimes(3)
  })

  it('支持 overlay bounds、交互切换与广播', async () => {
    const { manager } = createManager()
    const initPromise = manager.initialize()
    mocks.viewInstances[1].webContents.__emitOnce('did-finish-load')
    mocks.viewInstances[0].webContents.__emitOnce('did-finish-load')
    await initPromise

    manager.setOverlayBounds({ x: 1, y: 2, width: 3, height: 4 })
    manager.setOverlayInteractive(true)
    manager.sendToOverlay('overlay:test', { ok: true })
    manager.sendToTop('top:test', 1)
    manager.sendToSide('side:test', 2)
    manager.broadcast('all:test', { all: true })
    manager.focusTopView()
    manager.focusOmnibox()
    manager.openTopDevTools()
    manager.openSideDevTools()
    manager.openOverlayDevTools()

    expect(mocks.viewInstances[2].setBounds).toHaveBeenLastCalledWith({ x: 1, y: 2, width: 3, height: 4 })
    expect(mocks.viewInstances[2].setIgnoreMouseEvents).toHaveBeenCalledWith(false, { forward: true })
    expect(mocks.viewInstances[2].webContents.send).toHaveBeenCalledWith('overlay:test', { ok: true })
    expect(mocks.viewInstances[1].webContents.send).toHaveBeenCalledWith('top:test', 1)
    expect(mocks.viewInstances[0].webContents.send).toHaveBeenCalledWith('side:test', 2)
    expect(mocks.viewInstances[1].webContents.send).toHaveBeenCalledWith('all:test', { all: true })
    expect(mocks.viewInstances[0].webContents.send).toHaveBeenCalledWith('all:test', { all: true })
    expect(mocks.viewInstances[2].webContents.send).toHaveBeenCalledWith('all:test', { all: true })
    expect(mocks.viewInstances[1].webContents.focus).toHaveBeenCalled()
    expect(mocks.viewInstances[1].webContents.send).toHaveBeenLastCalledWith('omnibox:focus')
    expect(mocks.viewInstances[1].webContents.openDevTools).toHaveBeenCalledWith({ mode: 'detach' })
    expect(mocks.viewInstances[0].webContents.openDevTools).toHaveBeenCalledWith({ mode: 'detach' })
    expect(mocks.viewInstances[2].webContents.openDevTools).toHaveBeenCalledWith({ mode: 'detach' })
  })

  it('chrome transition cover 会将 overlay 扩展到全窗口且保持鼠标穿透', async () => {
    const { manager } = createManager()
    const initPromise = manager.initialize()
    mocks.viewInstances[1].webContents.__emitOnce('did-finish-load')
    mocks.viewInstances[0].webContents.__emitOnce('did-finish-load')
    await initPromise

    manager.setOverlayBounds({ x: 1, y: 2, width: 3, height: 4 })
    manager.setOverlayInteractive(true)
    vi.clearAllMocks()

    manager.setChromeTransitionCover({ visible: true, height: 105, color: '#f8fafc' })

    expect(mocks.viewInstances[2].webContents.send).toHaveBeenCalledWith('overlay:chrome-cover:set', {
      visible: true,
      height: 105,
      color: '#f8fafc',
    })
    expect(mocks.viewInstances[2].setBackgroundColor).toHaveBeenCalledWith('#f8fafc')
    expect(mocks.viewInstances[2].setBounds).toHaveBeenCalledWith({ x: 0, y: 0, width: 1280, height: 105 })
    expect(mocks.viewInstances[2].setIgnoreMouseEvents).toHaveBeenCalledWith(true, { forward: true })
  })

  it('destroy 会移除所有视图并清空内部引用', async () => {
    const { manager, window, layoutManager } = createManager()
    const initPromise = manager.initialize()
    mocks.viewInstances[1].webContents.__emitOnce('did-finish-load')
    mocks.viewInstances[0].webContents.__emitOnce('did-finish-load')
    await initPromise

    vi.clearAllMocks()
    manager.refreshLayout()
    expect(layoutManager.applyToTopView).toHaveBeenCalled()
    expect(layoutManager.applyToSideView).toHaveBeenCalled()

    vi.clearAllMocks()
    manager.destroy()

    expect(window.contentView.removeChildView).toHaveBeenCalledTimes(3)
    manager.refreshLayout()
    manager.sendToOverlay('after:destroy')
    expect(window.contentView.removeChildView).toHaveBeenCalledWith(mocks.viewInstances[1])
    expect(window.contentView.removeChildView).toHaveBeenCalledWith(mocks.viewInstances[0])
    expect(window.contentView.removeChildView).toHaveBeenCalledWith(mocks.viewInstances[2])
  })

  it('窗口已销毁时 destroy 不再访问 contentView', async () => {
    const { manager, window } = createManager()
    const initPromise = manager.initialize()
    mocks.viewInstances[1].webContents.__emitOnce('did-finish-load')
    mocks.viewInstances[0].webContents.__emitOnce('did-finish-load')
    await initPromise

    window.isDestroyed.mockReturnValue(true)
    vi.clearAllMocks()

    manager.destroy()

    expect(window.contentView.removeChildView).not.toHaveBeenCalled()
  })
})
