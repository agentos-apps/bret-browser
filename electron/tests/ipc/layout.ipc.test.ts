import { beforeEach, describe, expect, it, vi } from 'vitest'
import { registerLayoutHandlers } from '../../main/ipc/layout.ipc'
import { ipcMainOnMock } from '../setup/electron-mocks'

describe('registerLayoutHandlers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('在普通页面切换时打开侧边栏', () => {
    const updateMetrics = vi.fn()
    const refreshLayout = vi.fn()
    const sendToSide = vi.fn()
    const sendToTop = vi.fn()

    registerLayoutHandlers({
      viewLayoutManager: {
        getMetrics: () => ({ sidebarOpen: false }),
        updateMetrics,
      },
      tabManager: {
        getActiveTab: () => ({ id: 9, url: 'https://example.com' }),
        getSidebarOpenForTab: () => false,
        setSidebarOpenForTab: vi.fn(),
        refreshLayout,
      },
      shellViewManager: {
        refreshLayout,
        sendToSide,
        sendToTop,
      },
    } as never)

    const toggleHandler = ipcMainOnMock.mock.calls.find((call) => call[0] === 'shell:sidebar:toggle')?.[1]
    expect(toggleHandler).toBeTypeOf('function')

    toggleHandler({}, {})

    expect(updateMetrics).toHaveBeenCalledWith({ sidebarOpen: true })
    expect(sendToSide).toHaveBeenCalledWith('sidebar:set', { open: true })
    expect(sendToTop).toHaveBeenCalledWith('sidebar:set', { open: true })
  })

  it('在 bret:// 系统页阻止打开侧边栏，但允许关闭已有侧边栏', () => {
    const updateMetrics = vi.fn()
    const refreshLayout = vi.fn()
    const sendToSide = vi.fn()
    const sendToTop = vi.fn()

    registerLayoutHandlers({
      viewLayoutManager: {
        getMetrics: vi.fn()
          .mockReturnValueOnce({ sidebarOpen: false })
          .mockReturnValueOnce({ sidebarOpen: true }),
        updateMetrics,
      },
      tabManager: {
        getActiveTab: () => ({ id: 9, url: 'bret://settings' }),
        getSidebarOpenForTab: vi.fn()
          .mockReturnValueOnce(false)
          .mockReturnValueOnce(true),
        setSidebarOpenForTab: vi.fn(),
        refreshLayout,
      },
      shellViewManager: {
        refreshLayout,
        sendToSide,
        sendToTop,
      },
    } as never)

    const toggleHandler = ipcMainOnMock.mock.calls.find((call) => call[0] === 'shell:sidebar:toggle')?.[1]
    expect(toggleHandler).toBeTypeOf('function')

    toggleHandler({}, {})
    toggleHandler({}, {})

    expect(updateMetrics).toHaveBeenNthCalledWith(1, { sidebarOpen: false })
    expect(updateMetrics).toHaveBeenNthCalledWith(2, { sidebarOpen: false })
    expect(sendToSide).toHaveBeenNthCalledWith(1, 'sidebar:set', { open: false })
    expect(sendToSide).toHaveBeenNthCalledWith(2, 'sidebar:set', { open: false })
    expect(sendToTop).toHaveBeenNthCalledWith(1, 'sidebar:set', { open: false })
    expect(sendToTop).toHaveBeenNthCalledWith(2, 'sidebar:set', { open: false })
  })

  it('在内置 file 页面阻止打开侧边栏', () => {
    const updateMetrics = vi.fn()
    const refreshLayout = vi.fn()
    const sendToSide = vi.fn()
    const sendToTop = vi.fn()

    registerLayoutHandlers({
      viewLayoutManager: {
        getMetrics: () => ({ sidebarOpen: false }),
        updateMetrics,
      },
      tabManager: {
        getActiveTab: () => ({ id: 9, url: 'file:///Applications/Bret.app/Contents/Resources/new-tab.html' }),
        getSidebarOpenForTab: () => false,
        setSidebarOpenForTab: vi.fn(),
        refreshLayout,
      },
      shellViewManager: {
        refreshLayout,
        sendToSide,
        sendToTop,
      },
    } as never)

    const toggleHandler = ipcMainOnMock.mock.calls.find((call) => call[0] === 'shell:sidebar:toggle')?.[1]
    expect(toggleHandler).toBeTypeOf('function')

    toggleHandler({}, {})

    expect(updateMetrics).toHaveBeenCalledWith({ sidebarOpen: false })
    expect(sendToSide).toHaveBeenCalledWith('sidebar:set', { open: false })
    expect(sendToTop).toHaveBeenCalledWith('sidebar:set', { open: false })
  })
})
