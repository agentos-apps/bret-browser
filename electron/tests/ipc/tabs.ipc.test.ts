import { beforeEach, describe, expect, it, vi } from 'vitest'
import { registerTabsHandlers } from '../../main/ipc/tabs.ipc'
import { ipcMainOnMock } from '../setup/electron-mocks'

describe('registerTabsHandlers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('注册创建、切换、关闭标签页事件并转发给 TabManager', () => {
    const createTab = vi.fn()
    const setActiveTab = vi.fn()
    const closeTab = vi.fn()

    registerTabsHandlers({
      tabManager: { createTab, setActiveTab, closeTab },
    } as never)

    expect(ipcMainOnMock).toHaveBeenCalledTimes(3)
    expect(ipcMainOnMock).toHaveBeenNthCalledWith(1, 'shell:tabs:create', expect.any(Function))
    expect(ipcMainOnMock).toHaveBeenNthCalledWith(2, 'shell:tabs:switch', expect.any(Function))
    expect(ipcMainOnMock).toHaveBeenNthCalledWith(3, 'shell:tabs:close', expect.any(Function))

    ipcMainOnMock.mock.calls[0][1]({}, 'https://example.com')
    ipcMainOnMock.mock.calls[1][1]({}, { id: 2 })
    ipcMainOnMock.mock.calls[2][1]({}, { id: 3 })

    expect(createTab).toHaveBeenCalledWith('https://example.com')
    expect(setActiveTab).toHaveBeenCalledWith(2)
    expect(closeTab).toHaveBeenCalledWith(3)
  })

  it('opens the agent sidebar for tabs created from Bret Agent links', () => {
    const createTab = vi.fn(() => ({ id: 7 }))
    const setSidebarOpenForTab = vi.fn()

    registerTabsHandlers({
      tabManager: { createTab, setSidebarOpenForTab },
    } as never)

    ipcMainOnMock.mock.calls[0][1]({}, 'https://example.com/article', { openSidebar: true })

    expect(createTab).toHaveBeenCalledWith('https://example.com/article')
    expect(setSidebarOpenForTab).toHaveBeenCalledWith(7, true)
  })
})
