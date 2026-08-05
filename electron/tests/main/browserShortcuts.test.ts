import type { MenuItemConstructorOptions } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  bindBrowserShortcuts,
  createBrowserShortcutActionContext,
  createBrowserMenu,
} from '../../main/shortcuts/browserShortcuts'

describe('browserShortcuts', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  function createWebContents() {
    const handlers = new Map<string, (event: { preventDefault: ReturnType<typeof vi.fn> }, input: any) => void>()
    return {
      on: vi.fn((event: string, handler: (event: { preventDefault: ReturnType<typeof vi.fn> }, input: any) => void) => {
        handlers.set(event, handler)
      }),
      emitBeforeInput(input: Record<string, unknown>) {
        const preventDefault = vi.fn()
        handlers.get('before-input-event')?.({ preventDefault }, input as never)
        return { preventDefault }
      },
    }
  }

  function createActions() {
    return {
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
    }
  }

  it('映射主快捷键到浏览器动作', () => {
    const webContents = createWebContents()
    const actions = createActions()
    const primaryInput = process.platform === 'darwin'
      ? { control: false, meta: true, alt: false, shift: false }
      : { control: true, meta: false, alt: false, shift: false }
    bindBrowserShortcuts(webContents as never, actions)

    webContents.emitBeforeInput({ type: 'keyDown', key: 'l', ...primaryInput })
    webContents.emitBeforeInput({ type: 'keyDown', key: 'f', ...primaryInput })
    webContents.emitBeforeInput({ type: 'keyDown', key: 'd', ...primaryInput })
    webContents.emitBeforeInput({ type: 'keyDown', key: 't', ...primaryInput })
    webContents.emitBeforeInput({ type: 'keyDown', key: 'w', ...primaryInput })
    webContents.emitBeforeInput({ type: 'keyDown', key: '1', ...primaryInput })
    webContents.emitBeforeInput({ type: 'keyDown', key: '9', ...primaryInput })

    if (process.platform === 'darwin') {
      webContents.emitBeforeInput({ type: 'keyDown', key: 'r', control: false, meta: true, alt: false, shift: false })
      webContents.emitBeforeInput({ type: 'keyDown', key: 'r', control: false, meta: true, alt: false, shift: true })
    } else {
      webContents.emitBeforeInput({ type: 'keyDown', key: 'F5', control: false, meta: false, alt: false, shift: false })
      webContents.emitBeforeInput({ type: 'keyDown', key: 'F5', control: false, meta: false, alt: false, shift: true })
    }

    if (process.platform === 'darwin') {
      webContents.emitBeforeInput({ type: 'keyDown', key: '[', control: false, meta: true, alt: false, shift: false })
      webContents.emitBeforeInput({ type: 'keyDown', key: ']', control: false, meta: true, alt: false, shift: false })
    } else {
      webContents.emitBeforeInput({ type: 'keyDown', key: 'ArrowLeft', control: false, meta: false, alt: true, shift: false })
      webContents.emitBeforeInput({ type: 'keyDown', key: 'ArrowRight', control: false, meta: false, alt: true, shift: false })
    }

    expect(actions.focusOmnibox).toHaveBeenCalledTimes(1)
    expect(actions.reloadActiveTab).toHaveBeenCalledTimes(1)
    expect(actions.forceReloadActiveTab).toHaveBeenCalledTimes(1)
    expect(actions.showFindInPage).toHaveBeenCalledTimes(1)
    expect(actions.toggleActiveTabBookmark).toHaveBeenCalledTimes(1)
    expect(actions.createTab).toHaveBeenCalledTimes(1)
    expect(actions.closeActiveTab).toHaveBeenCalledTimes(1)
    expect(actions.switchToTabByIndex).toHaveBeenCalledWith(0)
    expect(actions.switchToLastTab).toHaveBeenCalledTimes(1)
    expect(actions.goBackActiveTab).toHaveBeenCalledTimes(1)
    expect(actions.goForwardActiveTab).toHaveBeenCalledTimes(1)
  })

  it('重复绑定同一个 webContents 时只注册一次', () => {
    const webContents = createWebContents()
    const actions = createActions()
    bindBrowserShortcuts(webContents as never, actions)
    bindBrowserShortcuts(webContents as never, actions)

    expect(webContents.on).toHaveBeenCalledTimes(1)
  })

  it('从 manager context 生成动作上下文', () => {
    const createTab = vi.fn()
    const closeTab = vi.fn()
    const reload = vi.fn()
    const reloadIgnoringCache = vi.fn()
    const goBack = vi.fn()
    const goForward = vi.fn()
    const showFindInPage = vi.fn()
    const toggleBookmark = vi.fn()
    const setActiveTab = vi.fn()
    const focusOmnibox = vi.fn()
    const listTabs = vi.fn(() => [{ id: 11 }, { id: 12 }, { id: 13 }])
    const getActiveTabId = vi.fn(() => 12)

    const actions = createBrowserShortcutActionContext({
      tabManager: {
        createTab,
        closeTab,
        reload,
        reloadIgnoringCache,
        goBack,
        goForward,
        showFindInPage,
        setActiveTab,
        listTabs,
        getActiveTabId,
        getActiveTab: () => ({ id: 12, title: 'Example', url: 'https://example.com', favicon: 'https://example.com/favicon.ico' }),
        toggleBookmark,
      },
      shellViewManager: { focusOmnibox },
    } as never)

    actions.createTab()
    actions.closeActiveTab()
    actions.toggleActiveTabBookmark()
    actions.reloadActiveTab()
    actions.forceReloadActiveTab()
    actions.showFindInPage()
    actions.goBackActiveTab()
    actions.goForwardActiveTab()
    actions.switchToTabByIndex(0)
    actions.switchToLastTab()
    actions.focusOmnibox()

    expect(createTab).toHaveBeenCalledTimes(1)
    expect(closeTab).toHaveBeenCalledWith(12)
    expect(toggleBookmark).toHaveBeenCalledWith({
      title: 'Example',
      url: 'https://example.com',
      favicon: 'https://example.com/favicon.ico',
      sourceTabId: 12,
    })
    expect(reload).toHaveBeenCalledWith(12)
    expect(reloadIgnoringCache).toHaveBeenCalledWith(12)
    expect(showFindInPage).toHaveBeenCalledTimes(1)
    expect(goBack).toHaveBeenCalledWith(12)
    expect(goForward).toHaveBeenCalledWith(12)
    expect(setActiveTab).toHaveBeenNthCalledWith(1, 11)
    expect(setActiveTab).toHaveBeenNthCalledWith(2, 13)
    expect(focusOmnibox).toHaveBeenCalledTimes(1)
  })

  it('创建浏览器菜单并复用动作', () => {
    const createTab = vi.fn()
    const closeTab = vi.fn()
    const reload = vi.fn()
    const reloadIgnoringCache = vi.fn()
    const goBack = vi.fn()
    const goForward = vi.fn()
    const showFindInPage = vi.fn()
    const toggleBookmark = vi.fn()
    const focusOmnibox = vi.fn()

    const menu = createBrowserMenu({
      tabManager: {
        createTab,
        closeTab,
        reload,
        reloadIgnoringCache,
        goBack,
        goForward,
        showFindInPage,
        toggleBookmark,
        getActiveTab: () => ({ id: 3, title: 'Example', url: 'https://example.com' }),
        getActiveTabId: () => 3,
        listTabs: () => [{ id: 3 }],
        setActiveTab: vi.fn(),
      },
      shellViewManager: { focusOmnibox },
    } as never)

    const items = menu.submenu as MenuItemConstructorOptions[]
    items[0].click?.(undefined as never, undefined as never, undefined as never)
    items[1].click?.(undefined as never, undefined as never, undefined as never)
    items[2].click?.(undefined as never, undefined as never, undefined as never)
    items[3].click?.(undefined as never, undefined as never, undefined as never)
    items[4].click?.(undefined as never, undefined as never, undefined as never)
    items[6].click?.(undefined as never, undefined as never, undefined as never)
    items[7].click?.(undefined as never, undefined as never, undefined as never)
    items[9].click?.(undefined as never, undefined as never, undefined as never)
    items[10].click?.(undefined as never, undefined as never, undefined as never)

    expect(focusOmnibox).toHaveBeenCalledTimes(1)
    expect(showFindInPage).toHaveBeenCalledTimes(1)
    expect(toggleBookmark).toHaveBeenCalledTimes(1)
    expect(reload).toHaveBeenCalledWith(3)
    expect(reloadIgnoringCache).toHaveBeenCalledWith(3)
    expect(goBack).toHaveBeenCalledWith(3)
    expect(goForward).toHaveBeenCalledWith(3)
    expect(createTab).toHaveBeenCalledTimes(1)
    expect(closeTab).toHaveBeenCalledWith(3)
  })
})
