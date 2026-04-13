import { beforeEach, describe, expect, it, vi } from 'vitest'
import { registerPageHandlers } from '../../main/ipc/page.ipc'
import { ipcMainOnMock } from '../setup/electron-mocks'

describe('registerPageHandlers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('在 html 全屏状态变化时同步刷新 tab 与 shell 布局', () => {
    const setTabHtmlFullscreenByWebContentsId = vi.fn()
    const refreshLayout = vi.fn()

    registerPageHandlers({
      tabManager: {
        setTabHtmlFullscreenByWebContentsId,
      },
      shellViewManager: {
        refreshLayout,
      },
    } as never)

    expect(ipcMainOnMock).toHaveBeenCalledWith('page:fullscreen-change', expect.any(Function))

    const handler = ipcMainOnMock.mock.calls.find((call) => call[0] === 'page:fullscreen-change')?.[1]
    expect(handler).toBeTypeOf('function')

    handler({ sender: { id: 42 } }, { fullscreen: false })

    expect(setTabHtmlFullscreenByWebContentsId).toHaveBeenCalledWith(42, false)
    expect(refreshLayout).toHaveBeenCalledTimes(1)
  })
})
