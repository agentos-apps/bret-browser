import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  let nextWebContentsId = 1
  const viewInstances: any[] = []

  const appGetPathMock = vi.fn(() => '/tmp/bret-tests')
  const shellOpenExternalMock = vi.fn(async () => {})
  const loadSettingsFromDiskMock = vi.fn(() => ({
    searchEngine: 'google',
    homePage: 'https://example.com',
    documentConverterToolId: null,
    askBeforeDownload: false,
    sendDoNotTrack: false,
    blockThirdPartyCookies: false,
    language: 'system',
    theme: 'system',
    bookmarksBarMode: 'always',
    newTabShortcuts: [],
  }))
  const saveSettingsToDiskMock = vi.fn()
  const loadHistoryFromDiskMock = vi.fn(() => [])
  const saveHistoryToDiskMock = vi.fn()
  const loadBookmarksFromDiskMock = vi.fn(() => [])
  const saveBookmarksToDiskMock = vi.fn()
  const loadDownloadsFromDiskMock = vi.fn(() => [])
  const saveDownloadsToDiskMock = vi.fn()
  const bindStandardEditShortcutsMock = vi.fn()
  const bindBrowserShortcutsMock = vi.fn()
  const prepareWillDownloadMock = vi.fn()
  const contextMenuShowMock = vi.fn()
  const renderNavigationErrorMock = vi.fn()
  const shouldRenderHttpStatusErrorMock = vi.fn(() => false)
  const extractHttpStatusTextMock = vi.fn(() => 'Bad Gateway')
  const sessionOnMock = vi.fn()
  const webRequestOnCompletedMock = vi.fn()
  const webRequestOnErrorOccurredMock = vi.fn()
  const nativeThemeHandlers = new Set<() => void>()
  const nativeThemeOnMock = vi.fn((event: string, handler: () => void) => {
    if (event === 'updated') nativeThemeHandlers.add(handler)
  })
  const nativeThemeOffMock = vi.fn((event: string, handler: () => void) => {
    if (event === 'updated') nativeThemeHandlers.delete(handler)
  })
  const emitNativeThemeUpdated = () => {
    for (const handler of nativeThemeHandlers) handler()
  }

  class MockWebContentsView {
    webContents: any
    options: any
    setBounds = vi.fn()
    setBackgroundColor = vi.fn()

    constructor(options?: any) {
      this.options = options
      const handlers = new Map<string, Function[]>()
      this.webContents = {
        id: nextWebContentsId++,
        loadURL: vi.fn(),
        on: vi.fn((event: string, handler: Function) => {
          const list = handlers.get(event) ?? []
          list.push(handler)
          handlers.set(event, list)
        }),
        once: vi.fn((event: string, handler: Function) => {
          const wrapped = (...args: unknown[]) => handler(...args)
          const list = handlers.get(event) ?? []
          list.push(wrapped)
          handlers.set(event, list)
        }),
        emit: (event: string, ...args: unknown[]) => {
          for (const handler of handlers.get(event) ?? []) {
            handler(...args)
          }
        },
        setWindowOpenHandler: vi.fn(),
        executeJavaScript: vi.fn().mockResolvedValue(undefined),
        reload: vi.fn(),
        goBack: vi.fn(),
        goForward: vi.fn(),
        navigationHistory: {
          canGoBack: vi.fn(() => false),
          canGoForward: vi.fn(() => false),
          goBack: vi.fn(),
          goForward: vi.fn(),
        },
        setAudioMuted: vi.fn(),
        stop: vi.fn(),
        close: vi.fn(),
        destroy: vi.fn(),
        isDestroyed: vi.fn(() => false),
        getURL: vi.fn(() => 'https://example.com'),
        send: vi.fn(),
      }
      viewInstances.push(this)
    }
  }

  return {
    viewInstances,
    appGetPathMock,
    shellOpenExternalMock,
    loadSettingsFromDiskMock,
    saveSettingsToDiskMock,
    loadHistoryFromDiskMock,
    saveHistoryToDiskMock,
    loadBookmarksFromDiskMock,
    saveBookmarksToDiskMock,
    loadDownloadsFromDiskMock,
    saveDownloadsToDiskMock,
    bindStandardEditShortcutsMock,
    bindBrowserShortcutsMock,
    prepareWillDownloadMock,
    contextMenuShowMock,
    renderNavigationErrorMock,
    shouldRenderHttpStatusErrorMock,
    extractHttpStatusTextMock,
    sessionOnMock,
    webRequestOnCompletedMock,
    webRequestOnErrorOccurredMock,
    nativeThemeHandlers,
    nativeThemeOnMock,
    nativeThemeOffMock,
    emitNativeThemeUpdated,
    MockWebContentsView,
  }
})

vi.mock('electron', async () => {
  const actual = await vi.importActual<typeof import('electron')>('electron')
  return {
    ...actual,
    app: {
      getPath: mocks.appGetPathMock,
      getLocale: vi.fn(() => 'en-US'),
    },
    shell: {
      openExternal: mocks.shellOpenExternalMock,
    },
    session: {
      defaultSession: {
        on: mocks.sessionOnMock,
        webRequest: {
          onCompleted: mocks.webRequestOnCompletedMock,
          onErrorOccurred: mocks.webRequestOnErrorOccurredMock,
        },
      },
    },
    nativeTheme: {
      themeSource: 'system',
      shouldUseDarkColors: false,
      on: mocks.nativeThemeOnMock,
      off: mocks.nativeThemeOffMock,
    },
    WebContentsView: mocks.MockWebContentsView,
  }
})

vi.mock('../../main/shortcuts/editShortcuts', () => ({
  bindStandardEditShortcuts: mocks.bindStandardEditShortcutsMock,
}))

vi.mock('../../main/shortcuts/browserShortcuts', () => ({
  bindBrowserShortcuts: mocks.bindBrowserShortcutsMock,
}))

vi.mock('../../main/managers/tab-manager/browserSettings', () => ({
  DEFAULT_BROWSER_SETTINGS: {
    searchEngine: 'google',
    homePage: 'https://example.com',
    documentConverterToolId: null,
    askBeforeDownload: false,
    sendDoNotTrack: false,
    blockThirdPartyCookies: false,
    language: 'system',
    theme: 'system',
    bookmarksBarMode: 'always',
    newTabShortcuts: [],
  },
  isBrowserLanguage: vi.fn((value: string | null) => value === 'system' || value === 'en' || value === 'zh-CN'),
  isBrowserTheme: vi.fn((value: string | null) => value === 'system' || value === 'light' || value === 'dark'),
  isSearchEngineKey: vi.fn(() => true),
  loadSettingsFromDisk: mocks.loadSettingsFromDiskMock,
  parseBooleanParam: vi.fn((_value: string | null, fallback: boolean) => fallback),
  saveSettingsToDisk: mocks.saveSettingsToDiskMock,
}))

vi.mock('../../main/managers/tab-manager/persistence', () => ({
  loadBookmarksFromDisk: mocks.loadBookmarksFromDiskMock,
  loadDownloadsFromDisk: mocks.loadDownloadsFromDiskMock,
  loadHistoryFromDisk: mocks.loadHistoryFromDiskMock,
  saveBookmarksToDisk: mocks.saveBookmarksToDiskMock,
  saveDownloadsToDisk: mocks.saveDownloadsToDiskMock,
  saveHistoryToDisk: mocks.saveHistoryToDiskMock,
}))

vi.mock('../../main/managers/tab-manager/TabContextMenuService', () => ({
  TabContextMenuService: class {
    show = mocks.contextMenuShowMock
    prepareWillDownload = mocks.prepareWillDownloadMock
  },
}))

vi.mock('../../main/managers/tab-manager/NavigationErrorRenderer', () => ({
  NavigationErrorRenderer: class {
    render = mocks.renderNavigationErrorMock
    shouldRenderHttpStatusError = mocks.shouldRenderHttpStatusErrorMock
    extractHttpStatusText = mocks.extractHttpStatusTextMock
  },
}))

vi.mock('../../main/managers/HistoryDatabase', () => ({
  HistoryDatabase: class {
    listRecent = vi.fn(() => [])
    query = vi.fn(() => ({ bucket: 'today', records: [], total: 0, hasMore: false }))
    upsertVisit = vi.fn()
    updateByUrl = vi.fn(() => false)
    remove = vi.fn(() => false)
    clear = vi.fn()
  },
}))

vi.mock('../../main/managers/DownloadDatabase', () => ({
  DownloadDatabase: class {
    listAll = vi.fn(() => [])
    listRecent = vi.fn(() => [])
    query = vi.fn(() => ({ bucket: 'today', records: [], total: 0, hasMore: false }))
    upsert = vi.fn()
    remove = vi.fn(() => false)
    clear = vi.fn()
  },
}))

import { nativeTheme } from 'electron'
import { TabManager } from '../../main/managers/TabManager'

describe('TabManager', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.viewInstances.length = 0
    mocks.nativeThemeHandlers.clear()
    ;(nativeTheme as typeof nativeTheme & { shouldUseDarkColors: boolean }).shouldUseDarkColors = false
    vi.useRealTimers()
  })

  function createManager() {
    const metrics = { chromeHidden: false, headerHeight: 105 }
    const window = {
      isDestroyed: vi.fn(() => false),
      contentView: {
        addChildView: vi.fn(),
        removeChildView: vi.fn(),
      },
      webContents: {
        send: vi.fn(),
      },
      close: vi.fn(),
      getContentSize: vi.fn(() => [1280, 720]),
      setBackgroundColor: vi.fn(),
      setContentSize: vi.fn(),
    }

    const layoutManager = {
      applyToPageView: vi.fn(),
      refreshWindowSize: vi.fn(),
      getMetrics: vi.fn(() => ({ ...metrics })),
      updateMetrics: vi.fn((patch: { chromeHidden?: boolean; headerHeight?: number }) => {
        Object.assign(metrics, patch)
      }),
    }

    const broadcastToUI = vi.fn()
    const setChromeTransitionCover = vi.fn()
    const manager = new TabManager(
      window as never,
      layoutManager as never,
      '/Users/shui/WebstormProjects/bret-browser/public',
      broadcastToUI,
      () => 'http://127.0.0.1:8080',
      setChromeTransitionCover,
    )

    return { manager, window, layoutManager, broadcastToUI, setChromeTransitionCover }
  }

  it('创建标签页时自动激活并广播状态', () => {
    const { manager, window, layoutManager, broadcastToUI } = createManager()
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

    const tab = manager.createTab('example.com')

    expect(tab.id).toBe(1)
    expect(tab.url).toBe('https://example.com')
    expect(tab.view.webContents.loadURL).toHaveBeenCalledWith('https://example.com')
    expect(layoutManager.applyToPageView).toHaveBeenCalledWith(tab.view)
    expect(window.contentView.addChildView).toHaveBeenCalledWith(tab.view, 0)
    expect(mocks.bindBrowserShortcutsMock).toHaveBeenCalledWith(tab.view.webContents, expect.any(Object))
    expect(manager.getActiveTabId()).toBe(1)
    expect(manager.getActiveTab()).toBe(tab)
    expect(manager.listTabs()).toEqual([
      expect.objectContaining({
        id: 1,
        title: '新标签页',
        url: 'https://example.com',
        hoveredLinkUrl: '',
        favicon: undefined,
        loadingState: 'loading',
        active: true,
      }),
    ])
    expect(broadcastToUI).toHaveBeenCalledWith('tab:created', expect.objectContaining({ id: 1 }))
    expect(broadcastToUI).toHaveBeenCalledWith('tab:active', { id: 1 })
  })

  it('未指定地址时打开设置里的主页', () => {
    const { manager } = createManager()

    const tab = manager.createTab()

    expect(tab.url).toBe('https://example.com')
    expect(tab.view.webContents.loadURL).toHaveBeenCalledWith('https://example.com')
  })

  it('主页设为 bret://newtab 时打开内置新标签页', () => {
    const { manager } = createManager()
    manager.updateBrowserSettings({ homePage: 'bret://newtab' })

    const tab = manager.createTab()

    expect(tab.url).toMatch(/\/new-tab\.html$/)
    expect(tab.view.webContents.loadURL).toHaveBeenCalledWith(expect.stringMatching(/\/new-tab\.html$/))

    manager.loadURL(tab.id, 'bret://newtab')
    expect(tab.url).toMatch(/\/new-tab\.html$/)
  })

  it('按标签页隔离并在切换时恢复侧边栏状态', () => {
    const { manager } = createManager()
    const onActiveTabChanged = vi.fn()
    manager.setActiveTabChangedHandler(onActiveTabChanged)

    const first = manager.createTab('https://first.example')
    manager.setSidebarOpenForTab(first.id, true)
    const second = manager.createTab('https://second.example')

    expect(manager.getSidebarOpenForTab(first.id)).toBe(true)
    expect(manager.getSidebarOpenForTab(second.id)).toBe(false)
    expect(onActiveTabChanged).toHaveBeenLastCalledWith(second, false)

    manager.setActiveTab(first.id)
    expect(onActiveTabChanged).toHaveBeenLastCalledWith(first, true)
  })

  it('同一标签页导航时保留侧边栏状态并通知新的页面上下文', () => {
    const { manager } = createManager()
    const onActiveTabChanged = vi.fn()
    manager.setActiveTabChangedHandler(onActiveTabChanged)
    const tab = manager.createTab('https://first.example')
    manager.setSidebarOpenForTab(tab.id, true)

    manager.loadURL(tab.id, 'https://second.example/path')

    expect(manager.getSidebarOpenForTab(tab.id)).toBe(true)
    expect(onActiveTabChanged).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: tab.id, url: 'https://second.example/path' }),
      true,
    )
  })

  it('开发模式下从 Vite 服务器加载 bret agent React 入口', () => {
    const previousDevServerUrl = process.env.VITE_DEV_SERVER_URL
    process.env.VITE_DEV_SERVER_URL = 'http://127.0.0.1:7777/'

    try {
      const { manager } = createManager()
      const tab = manager.createTab('bret://agent?surface=fullpage')

      expect(tab.url).toBe('bret://agent?surface=fullpage')
      expect(tab.view.webContents.loadURL).toHaveBeenCalledWith(
        'http://127.0.0.1:7777/bret-agent.html?surface=fullpage',
      )

      tab.view.webContents.emit(
        'did-navigate',
        {},
        'http://127.0.0.1:7777/bret-agent.html?surface=fullpage',
      )
      expect(manager.listTabs()[0]?.url).toBe('bret://agent?surface=fullpage')
    } finally {
      if (previousDevServerUrl === undefined) {
        delete process.env.VITE_DEV_SERVER_URL
      } else {
        process.env.VITE_DEV_SERVER_URL = previousDevServerUrl
      }
    }
  })

  it('内置 AgentOS 快捷入口不会被页面 favicon 更新', () => {
    const { manager } = createManager()
    manager.updateBrowserSettings({
      newTabShortcuts: [{ id: 'agentos', name: 'AgentOS', url: 'https://www.agent-os.net' }],
    })
    const tab = manager.createTab('https://www.agent-os.net')

    tab.view.webContents.emit('page-favicon-updated', {}, ['file:///tmp/logo_pure.png'])

    expect(manager.getBrowserSettings().newTabShortcuts[0]).toEqual({
      id: 'agentos',
      name: 'AgentOS',
      url: 'https://www.agent-os.net',
    })
  })

  it('系统主题变化时向 Bret Agent 重发当前解析主题', () => {
    const { manager, window } = createManager()
    const tab = manager.createTab('bret://agent')
    tab.view.webContents.emit('did-finish-load')
    vi.clearAllMocks()

    ;(nativeTheme as typeof nativeTheme & { shouldUseDarkColors: boolean }).shouldUseDarkColors = true
    mocks.emitNativeThemeUpdated()

    expect(window.setBackgroundColor).toHaveBeenCalledWith('#1a1a1a')
    expect(tab.view.setBackgroundColor).toHaveBeenCalledWith('#1a1a1a')
    expect(tab.view.webContents.executeJavaScript).toHaveBeenCalledWith(
      expect.stringContaining('"resolvedTheme":"dark"'),
      true,
    )

    manager.closeAllTabs()
    expect(mocks.nativeThemeOffMock).toHaveBeenCalledWith('updated', expect.any(Function))
  })

  it('Bret Agent 标签切到后台后仍继续处理流事件', () => {
    const { manager } = createManager()

    manager.createTab('bret://agent')
    manager.createTab('https://example.com')

    expect(mocks.viewInstances[0].options.webPreferences.backgroundThrottling).toBe(false)
    expect(mocks.viewInstances[1].options.webPreferences.backgroundThrottling).toBe(true)
  })

  it('重复打开 Bret Agent 时复用并激活已有标签页', () => {
    const { manager } = createManager()
    const first = manager.createTab('bret://agent')
    manager.createTab('https://example.com')

    const reused = manager.createTab('bret://agent?surface=fullpage')

    expect(reused).toBe(first)
    expect(manager.listTabs()).toHaveLength(2)
    expect(manager.getActiveTabId()).toBe(first.id)
    expect(first.view.webContents.loadURL).toHaveBeenCalledTimes(1)
  })

  it('导航到 Bret Agent 时复用已有标签页并把启动指令交给该实例', () => {
    const { manager } = createManager()
    const agentTab = manager.createTab('bret://agent')
    const sourceTab = manager.createTab('https://example.com')
    const promptUrl = 'bret://agent?prompt=hello&newSession=0&autoSend=1'

    manager.loadURL(sourceTab.id, promptUrl)

    expect(manager.listTabs()).toHaveLength(2)
    expect(manager.getActiveTabId()).toBe(agentTab.id)
    expect(sourceTab.url).toBe('https://example.com')
    expect(agentTab.url).toBe(promptUrl)
    expect(agentTab.view.webContents.loadURL).toHaveBeenLastCalledWith(
      expect.stringContaining('bret-agent.html?prompt=hello&newSession=0&autoSend=1'),
    )
  })

  it('主文档加载失败后不会被 did-stop-loading 覆盖成 idle', () => {
    const { manager } = createManager()
    const tab = manager.createTab('https://offline.example')

    tab.view.webContents.emit(
      'did-fail-load',
      {},
      -105,
      'NAME_NOT_RESOLVED',
      'https://offline.example/',
      true,
    )
    tab.view.webContents.emit('did-stop-loading')

    expect(manager.listTabs()[0]?.loadingState).toBe('failed')
  })

  it('证书错误页直接提供一次性继续访问入口，并仅放行匹配的站点和证书', () => {
    const { manager } = createManager()
    const tab = manager.createTab('https://expired.example/path')
    const certificate = {
      fingerprint: 'AA:BB:CC',
      data: 'test-certificate',
    }
    const firstCertificateEvent = { preventDefault: vi.fn() }
    const rejectCertificate = vi.fn()

    tab.view.webContents.emit(
      'certificate-error',
      firstCertificateEvent,
      'https://expired.example/path',
      'net::ERR_CERT_DATE_INVALID',
      certificate,
      rejectCertificate,
      true,
    )

    expect(firstCertificateEvent.preventDefault).not.toHaveBeenCalled()
    expect(rejectCertificate).toHaveBeenCalledWith(false)

    tab.view.webContents.emit(
      'did-fail-load',
      {},
      -201,
      'ERR_CERT_DATE_INVALID',
      'https://expired.example/path',
      true,
    )

    const errorPayload = mocks.renderNavigationErrorMock.mock.calls.at(-1)?.[1]
    expect(errorPayload).toEqual(expect.objectContaining({
      errorCode: -201,
      certificateProceedUrl: expect.stringMatching(/^bret:\/\/certificate-error\/proceed\?token=/),
    }))

    const actionEvent = { preventDefault: vi.fn() }
    tab.view.webContents.emit('will-navigate', actionEvent, errorPayload.certificateProceedUrl)

    expect(actionEvent.preventDefault).toHaveBeenCalled()
    expect(tab.view.webContents.loadURL).toHaveBeenLastCalledWith('https://expired.example/path')

    const allowedCertificateEvent = { preventDefault: vi.fn() }
    const allowCertificate = vi.fn()
    tab.view.webContents.emit(
      'certificate-error',
      allowedCertificateEvent,
      'https://expired.example/path',
      'net::ERR_CERT_DATE_INVALID',
      certificate,
      allowCertificate,
      true,
    )

    expect(allowedCertificateEvent.preventDefault).toHaveBeenCalled()
    expect(allowCertificate).toHaveBeenCalledWith(true)
    expect(manager.listTabs()[0]).toEqual(expect.objectContaining({ securityLevel: 'insecure' }))
  })

  it('证书例外不会放行不同证书', () => {
    const { manager } = createManager()
    const tab = manager.createTab('https://expired.example')
    const certificate = { fingerprint: 'AA:BB:CC', data: 'first-certificate' }

    tab.view.webContents.emit(
      'certificate-error',
      { preventDefault: vi.fn() },
      'https://expired.example/',
      'net::ERR_CERT_AUTHORITY_INVALID',
      certificate,
      vi.fn(),
      true,
    )
    tab.view.webContents.emit(
      'did-fail-load',
      {},
      -202,
      'ERR_CERT_AUTHORITY_INVALID',
      'https://expired.example/',
      true,
    )
    const actionUrl = mocks.renderNavigationErrorMock.mock.calls.at(-1)?.[1]?.certificateProceedUrl
    tab.view.webContents.emit('will-navigate', { preventDefault: vi.fn() }, actionUrl)

    const rejectChangedCertificate = vi.fn()
    tab.view.webContents.emit(
      'certificate-error',
      { preventDefault: vi.fn() },
      'https://expired.example/',
      'net::ERR_CERT_AUTHORITY_INVALID',
      { fingerprint: 'DD:EE:FF', data: 'changed-certificate' },
      rejectChangedCertificate,
      true,
    )

    expect(rejectChangedCertificate).toHaveBeenCalledWith(false)
  })

  it('站点请求弹窗窗口时仍统一改为新标签页打开', () => {
    const { manager } = createManager()

    const firstTab = manager.createTab('https://origin.example')
    const openHandler = (firstTab.view.webContents.setWindowOpenHandler as any).mock.calls[0]?.[0]
    expect(typeof openHandler).toBe('function')

    const result = openHandler({
      url: 'https://login.example/oauth',
      disposition: 'new-window',
      features: 'popup=yes,width=720,height=640',
    })

    expect(result).toEqual(expect.objectContaining({ action: 'allow', outlivesOpener: true }))
    const childWebContents = result.createWindow({
      webPreferences: {
        sandbox: false,
      },
    })
    expect(childWebContents).toBeTruthy()
    expect(manager.listTabs()).toHaveLength(2)
    expect(manager.listTabs()[1]).toEqual(expect.objectContaining({
      url: 'https://login.example/oauth',
    }))
    expect(manager.getActiveTabId()).toBe(2)
  })

  it('外部协议仍交给系统处理而不是在应用内开标签页', () => {
    const { manager } = createManager()

    const firstTab = manager.createTab('https://origin.example')
    const openHandler = (firstTab.view.webContents.setWindowOpenHandler as any).mock.calls[0]?.[0]
    expect(typeof openHandler).toBe('function')

    const result = openHandler({
      url: 'mailto:test@example.com',
      disposition: 'new-window',
      features: 'popup=yes,width=720,height=640',
    })

    expect(result).toEqual({ action: 'deny' })
    expect(mocks.shellOpenExternalMock).toHaveBeenCalledWith('mailto:test@example.com')
    expect(manager.listTabs()).toHaveLength(1)
  })

  it('子窗口自关闭后会同步移除对应标签页，避免切换到已销毁视图', () => {
    const { manager } = createManager()

    const firstTab = manager.createTab('https://origin.example')
    const openHandler = (firstTab.view.webContents.setWindowOpenHandler as any).mock.calls[0]?.[0]
    const popupResult = openHandler({
      url: 'https://login.example/oauth',
      disposition: 'new-window',
      features: 'popup=yes,width=720,height=640',
    })
    popupResult.createWindow({ webPreferences: {} })

    expect(manager.listTabs()).toHaveLength(2)
    const popupTab = manager.listTabs()[1]
    const popupView = mocks.viewInstances[1]
    popupView.webContents.isDestroyed.mockReturnValue(true)
    popupView.webContents.emit('destroyed')

    expect(manager.listTabs()).toHaveLength(1)
    expect(manager.getActiveTabId()).toBe(1)
    expect(manager.listTabs()[0]).toEqual(expect.objectContaining({ url: 'https://origin.example' }))
    expect(() => manager.setActiveTab(1)).not.toThrow()
  })

  it('切换活动标签页时移除旧视图并应用新布局', () => {
    const { manager, window, layoutManager, broadcastToUI } = createManager()

    const first = manager.createTab('https://one.example')
    const second = manager.createTab('https://two.example')
    vi.clearAllMocks()

    manager.setActiveTab(first.id)

    expect(window.contentView.removeChildView).toHaveBeenCalledWith(second.view)
    expect(window.contentView.addChildView).toHaveBeenCalledWith(first.view, 0)
    expect(layoutManager.applyToPageView).toHaveBeenCalledWith(first.view)
    expect(manager.getActiveTabId()).toBe(first.id)
    expect(broadcastToUI).toHaveBeenCalledWith('tab:active', { id: first.id })
  })

  it('关闭活动标签页时切换到剩余标签页，关闭最后一个标签页时关闭窗口', () => {
    const { manager, window, broadcastToUI } = createManager()

    const first = manager.createTab('https://one.example')
    const second = manager.createTab('https://two.example')
    vi.clearAllMocks()

    manager.closeTab(second.id)

    expect(window.contentView.removeChildView).toHaveBeenCalledWith(second.view)
    expect(second.view.webContents.setAudioMuted).toHaveBeenCalledWith(true)
    expect(second.view.webContents.stop).toHaveBeenCalled()
    expect(second.view.webContents.close).toHaveBeenCalledWith({ waitForBeforeUnload: false })
    expect(manager.getActiveTabId()).toBe(first.id)
    expect(manager.getActiveTab()).toBe(first)
    expect(broadcastToUI).toHaveBeenCalledWith('tab:destroyed', { id: second.id })

    vi.clearAllMocks()
    manager.closeTab(first.id)

    expect(first.view.webContents.setAudioMuted).toHaveBeenCalledWith(true)
    expect(first.view.webContents.stop).toHaveBeenCalled()
    expect(first.view.webContents.close).toHaveBeenCalledWith({ waitForBeforeUnload: false })
    expect(window.close).toHaveBeenCalled()
    expect(manager.getActiveTab()).toBeUndefined()
    expect(broadcastToUI).toHaveBeenCalledWith('tab:destroyed', { id: first.id })
  })

  it('关闭全部标签页时清空状态并移除所有视图', () => {
    const { manager, window } = createManager()

    const first = manager.createTab('https://one.example')
    const second = manager.createTab('https://two.example')
    vi.clearAllMocks()

    manager.closeAllTabs()

    expect(window.contentView.removeChildView).toHaveBeenCalledWith(first.view)
    expect(window.contentView.removeChildView).toHaveBeenCalledWith(second.view)
    expect(first.view.webContents.close).toHaveBeenCalledWith({ waitForBeforeUnload: false })
    expect(second.view.webContents.close).toHaveBeenCalledWith({ waitForBeforeUnload: false })
    expect(manager.listTabs()).toEqual([])
    expect(manager.getActiveTab()).toBeUndefined()
    expect(manager.getActiveTabId()).toBeNull()
  })

  it('窗口已销毁时关闭全部标签页不会再访问 contentView', () => {
    const { manager, window } = createManager()

    manager.createTab('https://one.example')
    manager.createTab('https://two.example')
    window.isDestroyed.mockReturnValue(true)
    vi.clearAllMocks()

    manager.closeAllTabs()

    expect(window.contentView.removeChildView).not.toHaveBeenCalled()
    expect(manager.listTabs()).toEqual([])
    expect(manager.getActiveTabId()).toBeNull()
  })

  it('页面进入和退出 html 全屏时隐藏并恢复 chrome', () => {
    vi.useFakeTimers()
    const { manager, layoutManager, setChromeTransitionCover, window: appWindow } = createManager()

    const tab = manager.createTab('https://video.example')
    vi.clearAllMocks()

    tab.view.webContents.emit('enter-html-full-screen')
    expect(layoutManager.updateMetrics).toHaveBeenCalledWith({ chromeHidden: true })
    expect(layoutManager.applyToPageView).toHaveBeenCalledWith(tab.view)
    expect(appWindow.setBackgroundColor).toHaveBeenCalledWith('#000000')

    vi.clearAllMocks()
    tab.view.webContents.emit('leave-html-full-screen')
    expect(layoutManager.updateMetrics).toHaveBeenCalledWith({ chromeHidden: false })
    expect(setChromeTransitionCover).toHaveBeenCalledWith({
      visible: true,
      height: 105,
      color: '#000000',
    })
    expect(layoutManager.applyToPageView).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(layoutManager.applyToPageView).toHaveBeenCalledWith(tab.view)
    expect(setChromeTransitionCover).toHaveBeenLastCalledWith(null)
    expect(appWindow.setBackgroundColor).toHaveBeenLastCalledWith('#f8fafc')
  })

  it('导航加载过程中同步 loadingState，成功后恢复为空闲，失败后标记失败', () => {
    const { manager, broadcastToUI } = createManager()

    const tab = manager.createTab('https://state.example')
    vi.clearAllMocks()

    tab.view.webContents.emit('did-start-loading')
    expect(broadcastToUI).not.toHaveBeenCalled()

    tab.view.webContents.emit('did-stop-loading')
    expect(broadcastToUI).toHaveBeenCalledWith('tab:updated', { id: tab.id, change: { loadingState: 'idle' } })
    expect(manager.listTabs()[0]?.loadingState).toBe('idle')

    vi.clearAllMocks()
    tab.view.webContents.emit('did-start-loading')
    expect(broadcastToUI).toHaveBeenCalledWith('tab:updated', { id: tab.id, change: { loadingState: 'loading' } })
    expect(manager.listTabs()[0]?.loadingState).toBe('loading')

    vi.clearAllMocks()
    tab.view.webContents.emit('did-finish-load')
    expect(broadcastToUI).not.toHaveBeenCalledWith('tab:updated', { id: tab.id, change: { loadingState: 'idle' } })
    expect(manager.listTabs()[0]?.loadingState).toBe('loading')

    vi.clearAllMocks()
    tab.view.webContents.emit('did-fail-load', {}, -105, 'NAME_NOT_RESOLVED', 'https://state.example', true)
    expect(broadcastToUI).toHaveBeenCalledWith(
      'tab:updated',
      expect.objectContaining({
        id: tab.id,
        change: expect.objectContaining({ loadingState: 'failed' }),
      }),
    )
    expect(manager.listTabs()[0]?.loadingState).toBe('failed')
  })

  it('hover 链接时同步底部状态栏所需的目标地址，离开后清空', () => {
    const { manager, broadcastToUI } = createManager()

    const tab = manager.createTab('https://hover.example')
    vi.clearAllMocks()

    tab.view.webContents.emit('update-target-url', {}, 'https://download.agent-os.net/agentos/desktop/AgentOSDesktop_Windows_x64_v0.3.1.exe')
    expect(manager.listTabs()[0]?.hoveredLinkUrl).toBe('https://download.agent-os.net/agentos/desktop/AgentOSDesktop_Windows_x64_v0.3.1.exe')
    expect(broadcastToUI).toHaveBeenCalledWith('tab:updated', {
      id: tab.id,
      change: { hoveredLinkUrl: 'https://download.agent-os.net/agentos/desktop/AgentOSDesktop_Windows_x64_v0.3.1.exe' },
    })

    vi.clearAllMocks()
    tab.view.webContents.emit('update-target-url', {}, '')
    expect(manager.listTabs()[0]?.hoveredLinkUrl).toBe('')
    expect(broadcastToUI).toHaveBeenCalledWith('tab:updated', {
      id: tab.id,
      change: { hoveredLinkUrl: '' },
    })
  })

  it('openOrActivateAssistantPageTab 复用 URL 相同的普通网页标签', () => {
    const { manager } = createManager()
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

    const first = manager.createTab('https://example.com/last')
    const loadCallsAfterCreate = first.view.webContents.loadURL.mock.calls.length

    const reused = manager.openOrActivateAssistantPageTab('https://example.com/last')

    expect(reused.id).toBe(first.id)
    expect(manager.getActiveTabId()).toBe(first.id)
    expect(manager.listTabs()).toHaveLength(1)
    expect(first.view.webContents.loadURL.mock.calls.length).toBe(loadCallsAfterCreate)
  })

  it('openAssistantPageTabForSession 不复用仅 URL 相同的其它标签', () => {
    const { manager } = createManager()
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

    const first = manager.createTab('https://example.com/a')
    const second = manager.openAssistantPageTabForSession('https://example.com/a')

    expect(manager.listTabs()).toHaveLength(2)
    expect(second.id).not.toBe(first.id)
  })

  it('openAssistantPageTabForSession 优先激活已绑定会话的标签', () => {
    const { manager } = createManager()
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

    const bound = manager.createTab('https://example.com/a')
    const reused = manager.openAssistantPageTabForSession('https://example.com/b', bound.id)

    expect(reused.id).toBe(bound.id)
    expect(manager.getActiveTabId()).toBe(bound.id)
    expect(manager.listTabs()).toHaveLength(1)
  })

  it('openOrActivateAssistantPageTab 在无匹配 URL 时创建新标签', () => {
    const { manager } = createManager()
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

    manager.createTab('https://example.com/a')
    const second = manager.openOrActivateAssistantPageTab('https://example.com/b')

    expect(manager.listTabs()).toHaveLength(2)
    expect(second.url).toBe('https://example.com/b')
    expect(manager.getActiveTabId()).toBe(second.id)
  })
})
