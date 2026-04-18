import { beforeEach, describe, expect, it, vi } from 'vitest'
import { registerNavigationHandlers } from '../../main/ipc/navigation.ipc'
import { ipcMainOnMock } from '../setup/electron-mocks'

describe('registerNavigationHandlers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('注册导航相关事件并稳定转发参数', () => {
    const loadURL = vi.fn()
    const reload = vi.fn()
    const stopLoading = vi.fn()
    const goBack = vi.fn()
    const goForward = vi.fn()

    registerNavigationHandlers({
      tabManager: { loadURL, reload, stopLoading, goBack, goForward },
    } as never)

    expect(ipcMainOnMock).toHaveBeenCalledTimes(5)

    ipcMainOnMock.mock.calls[0][1]({}, { id: 1, url: 'https://example.com' })
    ipcMainOnMock.mock.calls[1][1]({}, { id: 2 })
    ipcMainOnMock.mock.calls[2][1]({}, { id: 3 })
    ipcMainOnMock.mock.calls[3][1]({}, { id: 4 })
    ipcMainOnMock.mock.calls[4][1]({}, { id: 5 })

    expect(loadURL).toHaveBeenCalledWith(1, 'https://example.com')
    expect(reload).toHaveBeenCalledWith(2)
    expect(stopLoading).toHaveBeenCalledWith(3)
    expect(goBack).toHaveBeenCalledWith(4)
    expect(goForward).toHaveBeenCalledWith(5)
  })
})
