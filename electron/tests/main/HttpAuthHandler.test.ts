import { describe, expect, it, vi } from 'vitest'
import type { AuthInfo } from 'electron'
import { createHttpAuthLoginHandler } from '../../main/auth/HttpAuthHandler'

const authInfo: AuthInfo = {
  isProxy: false,
  scheme: 'basic',
  host: '192.168.2.168',
  port: 7681,
  realm: 'Restricted',
}

describe('HTTP authentication handler', () => {
  it('提交凭据后继续原始鉴权请求', async () => {
    const preventDefault = vi.fn()
    const callback = vi.fn()
    const prompt = vi.fn().mockResolvedValue({ username: 'admin', password: 'secret' })
    const parent = { id: 'main-window' }
    const webContents = { id: 42 }
    const handler = createHttpAuthLoginHandler(() => parent as never, prompt)

    handler(
      { preventDefault } as never,
      webContents as never,
      { url: 'http://192.168.2.168:7681/private', pid: 1 },
      authInfo,
      callback,
    )

    expect(preventDefault).toHaveBeenCalledOnce()
    expect(prompt).toHaveBeenCalledWith({
      parent,
      requestUrl: 'http://192.168.2.168:7681/private',
      authInfo,
      webContents,
    })
    await vi.waitFor(() => expect(callback).toHaveBeenCalledWith('admin', 'secret'))
  })

  it('取消对话框时取消鉴权请求', async () => {
    const callback = vi.fn()
    const handler = createHttpAuthLoginHandler(
      () => null,
      vi.fn().mockResolvedValue(null),
    )

    handler(
      { preventDefault: vi.fn() } as never,
      { id: 42 } as never,
      { url: 'http://example.test', pid: 1 },
      authInfo,
      callback,
    )

    await vi.waitFor(() => expect(callback).toHaveBeenCalledWith())
  })

  it('对话框异常时安全地取消鉴权请求', async () => {
    const callback = vi.fn()
    const handler = createHttpAuthLoginHandler(
      () => null,
      vi.fn().mockRejectedValue(new Error('dialog failed')),
    )

    handler(
      { preventDefault: vi.fn() } as never,
      { id: 42 } as never,
      { url: 'http://example.test', pid: 1 },
      authInfo,
      callback,
    )

    await vi.waitFor(() => expect(callback).toHaveBeenCalledWith())
  })
})
