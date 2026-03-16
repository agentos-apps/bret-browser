import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthModeRuntime } from '../../main/bootstrap/AuthModeRuntime'

describe('AuthModeRuntime', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  function createWindow() {
    return {
      webContents: {
        send: vi.fn(),
      },
      show: vi.fn(),
      setResizable: vi.fn(),
      setMinimumSize: vi.fn(),
      setSize: vi.fn(),
      center: vi.fn(),
      setWindowButtonVisibility: vi.fn(),
    }
  }

  it('认证成功时直接进入浏览器模式', async () => {
    const win = createWindow()
    const checkAuth = vi.fn().mockResolvedValue({ state: 'authenticated', user: { id: 'u1' } })
    const enterBrowserMode = vi.fn().mockResolvedValue(undefined)
    const clearResizeHandler = vi.fn()

    const runtime = new AuthModeRuntime({
      getWindow: () => win as never,
      getAppWindow: () => ({ clearResizeHandler } as never),
      getAuthManager: () => ({ checkAuth } as never),
      enterBrowserMode,
    })

    await runtime.handleHostLoaded()

    expect(checkAuth).toHaveBeenCalled()
    expect(enterBrowserMode).toHaveBeenCalled()
    expect(win.webContents.send).not.toHaveBeenCalled()
    expect(win.show).not.toHaveBeenCalled()
  })

  it('需要登录时切换到认证窗口状态并广播 auth:state-changed', async () => {
    const win = createWindow()
    const clearResizeHandler = vi.fn()
    const payload = { state: 'need_login', reason: 'expired' }

    const runtime = new AuthModeRuntime({
      getWindow: () => win as never,
      getAppWindow: () => ({ clearResizeHandler } as never),
      getAuthManager: () => ({ checkAuth: vi.fn().mockResolvedValue(payload) } as never),
      enterBrowserMode: vi.fn(),
    })

    await runtime.handleHostLoaded()

    expect(clearResizeHandler).toHaveBeenCalled()
    expect(win.setResizable).toHaveBeenCalledWith(false)
    expect(win.setMinimumSize).toHaveBeenCalledWith(400, 500)
    expect(win.setSize).toHaveBeenCalledWith(480, 640, true)
    expect(win.center).toHaveBeenCalled()
    expect(win.webContents.send).toHaveBeenCalledWith('auth:state-changed', payload)
    expect(win.show).toHaveBeenCalled()
  })

  it('认证检查异常时降级到 need_login', async () => {
    const win = createWindow()
    const clearResizeHandler = vi.fn()

    const runtime = new AuthModeRuntime({
      getWindow: () => win as never,
      getAppWindow: () => ({ clearResizeHandler } as never),
      getAuthManager: () => ({ checkAuth: vi.fn().mockRejectedValue(new Error('boom')) } as never),
      enterBrowserMode: vi.fn(),
    })

    await runtime.handleHostLoaded()

    expect(win.webContents.send).toHaveBeenCalledWith('auth:state-changed', { state: 'need_login' })
    expect(win.show).toHaveBeenCalled()
  })

  it('showNeedLogin 在无窗口时安全返回', () => {
    const runtime = new AuthModeRuntime({
      getWindow: () => null,
      getAppWindow: () => null,
      getAuthManager: () => null,
      enterBrowserMode: vi.fn(),
    })

    expect(() => runtime.showNeedLogin()).not.toThrow()
  })
})
