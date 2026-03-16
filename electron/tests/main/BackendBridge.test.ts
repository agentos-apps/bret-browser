import { describe, expect, it, vi } from 'vitest'
import { BackendBridge } from '../../main/managers/BackendBridge'

type Deferred<T> = {
  promise: Promise<T>
  resolve: (value: T) => void
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function createRequest(options: {
  method?: string
  url?: string
  token?: string
  body?: string | Uint8Array
}) {
  const body = options.body ?? ''
  const chunks = body ? [typeof body === 'string' ? Buffer.from(body) : Buffer.from(body)] : []

  return {
    method: options.method ?? 'POST',
    url: options.url ?? '/api/v1/tools/execute',
    headers: {
      authorization: options.token ? `Bearer ${options.token}` : '',
    },
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) {
        yield chunk
      }
    },
  }
}

function createResponse() {
  const headers = new Map<string, string | number>()
  let body = ''

  return {
    statusCode: 200,
    setHeader: vi.fn((key: string, value: string | number) => {
      headers.set(key, value)
    }),
    end: vi.fn((value?: string) => {
      body = value ?? ''
    }),
    get json() {
      return body ? JSON.parse(body) : null
    },
    get rawBody() {
      return body
    },
    get headers() {
      return headers
    },
  }
}

describe('BackendBridge', () => {
  function createBridge(executor: { executeTool: ReturnType<typeof vi.fn> }) {
    const bridge = new BackendBridge(executor as never, { backendURL: 'http://127.0.0.1:8080' })
    return {
      bridge,
      token: (bridge as any).token as string,
    }
  }

  it('拒绝非法路径和未授权请求', async () => {
    const executor = { executeTool: vi.fn() }
    const { bridge, token } = createBridge(executor)

    const notFoundReq = createRequest({ url: '/wrong', token })
    const notFoundRes = createResponse()
    await (bridge as any).handleRequest(notFoundReq, notFoundRes)
    expect(notFoundRes.statusCode).toBe(404)
    expect(notFoundRes.json).toEqual({ error: 'not found' })

    const unauthorizedReq = createRequest({
      body: JSON.stringify({ name: 'browser_snapshot' }),
    })
    const unauthorizedRes = createResponse()
    await (bridge as any).handleRequest(unauthorizedReq, unauthorizedRes)
    expect(unauthorizedRes.statusCode).toBe(401)
    expect(unauthorizedRes.json).toEqual({ error: 'unauthorized' })
    expect(executor.executeTool).not.toHaveBeenCalled()
  })

  it('拒绝非法 JSON 和超大请求体', async () => {
    const executor = { executeTool: vi.fn() }
    const { bridge, token } = createBridge(executor)

    const invalidReq = createRequest({
      token,
      body: '{"name":',
    })
    const invalidRes = createResponse()
    await (bridge as any).handleRequest(invalidReq, invalidRes)
    expect(invalidRes.statusCode).toBe(400)
    expect(invalidRes.json).toMatchObject({ error: expect.any(String) })

    const largeReq = createRequest({
      token,
      body: JSON.stringify({ name: 'browser_snapshot', args: { payload: 'x'.repeat(2 * 1024 * 1024) } }),
    })
    const largeRes = createResponse()
    await (bridge as any).handleRequest(largeReq, largeRes)
    expect(largeRes.statusCode).toBe(400)
    expect(largeRes.json).toEqual({ error: 'request body too large' })
  })

  it('在 payload 缺少工具名时返回校验错误', async () => {
    const executor = { executeTool: vi.fn() }
    const { bridge, token } = createBridge(executor)

    const req = createRequest({
      token,
      body: JSON.stringify({ args: { id: 1 } }),
    })
    const res = createResponse()
    await (bridge as any).handleRequest(req, res)

    expect(res.statusCode).toBe(400)
    expect(res.json).toEqual({ error: 'tool name required' })
    expect(executor.executeTool).not.toHaveBeenCalled()
  })

  it('串行执行工具请求并返回执行结果', async () => {
    const first = createDeferred<{ success: true }>()
    const second = createDeferred<{ success: true }>()
    const started: string[] = []

    const executor = {
      executeTool: vi
        .fn()
        .mockImplementationOnce(async () => {
          started.push('first')
          return first.promise
        })
        .mockImplementationOnce(async () => {
          started.push('second')
          return second.promise
        }),
    }
    const { bridge, token } = createBridge(executor)

    const req1 = createRequest({ token, body: JSON.stringify({ name: 'browser_snapshot' }) })
    const req2 = createRequest({ token, body: JSON.stringify({ name: 'browser_get_page_info' }) })
    const res1 = createResponse()
    const res2 = createResponse()

    const p1 = (bridge as any).handleRequest(req1, res1)
    const p2 = (bridge as any).handleRequest(req2, res2)

    await vi.waitFor(() => {
      expect(started).toEqual(['first'])
    })

    first.resolve({ success: true })
    await p1

    await vi.waitFor(() => {
      expect(started).toEqual(['first', 'second'])
    })

    second.resolve({ success: true })
    await p2

    expect(res1.statusCode).toBe(200)
    expect(res1.json).toEqual({ success: true, data: { success: true } })
    expect(res2.statusCode).toBe(200)
    expect(res2.json).toEqual({ success: true, data: { success: true } })
  })

  it('在执行器抛错时返回 500', async () => {
    const executor = {
      executeTool: vi.fn().mockRejectedValue(new Error('boom')),
    }
    const { bridge, token } = createBridge(executor)

    const req = createRequest({
      token,
      body: JSON.stringify({ name: 'browser_snapshot' }),
    })
    const res = createResponse()
    await (bridge as any).handleRequest(req, res)

    expect(res.statusCode).toBe(500)
    expect(res.json).toEqual({ error: 'boom' })
  })

  it('注册 backend 时携带 callback_url 和鉴权头', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: vi.fn().mockResolvedValue('ok'),
    })
    vi.stubGlobal('fetch', fetchMock)

    const executor = { executeTool: vi.fn() }
    const { bridge } = createBridge(executor)
    ;(bridge as any).localPort = 9527

    const registered = await (bridge as any).registerWithBackend('jwt-token')

    expect(registered).toBe(true)
    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:8080/api/v1/tools/register',
      expect.objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer jwt-token',
        },
      }),
    )
    expect(fetchMock.mock.calls[0][1].body).toContain('"callback_url":"http://127.0.0.1:9527"')
  })

  it('注册 backend 失败时返回 false', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        text: vi.fn().mockResolvedValue('failed'),
      }),
    )

    const executor = { executeTool: vi.fn() }
    const { bridge } = createBridge(executor)
    ;(bridge as any).localPort = 9527

    await expect((bridge as any).registerWithBackend('jwt-token')).resolves.toBe(false)
  })
})
