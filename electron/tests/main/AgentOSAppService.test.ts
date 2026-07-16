import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  let currentHandler: any = null
  let connectionListener: ((event: { status: string; attempt: number; error?: Error }) => void) | null = null

  const subscribeMock = vi.fn(async (handler: any) => {
    currentHandler = handler
  })
  const registerBundleMock = vi.fn(async () => ({
    token: 'token',
    bundleId: 'com.litevar.bretBrowser',
    appGroupId: 'com.litevar.bretBrowser.shared',
    opentoolServers: [{
      ref: 'markitdown',
      status: 'starting',
      server: { repo: 'native', name: 'opentool-server-markitdown', tag: '0.1.1' },
    }],
  }))
  const cancelAgentOsSubscriptionMock = vi.fn(async () => undefined)
  const disposeMock = vi.fn(async () => undefined)
  const withAppAuthRetryMock = vi.fn(async (action: (token: string) => Promise<unknown>) => action('toolkit-token'))

  class MockAgentOSSDK {
    shouldMaintainAgentOsSubscription = true
    agentOsEventHandler: any
    agentOsReconnectTask?: Promise<void>
    agentos = {
      registerBundle: registerBundleMock,
      subscribe: subscribeMock,
      cancelAgentOsSubscription: cancelAgentOsSubscriptionMock,
      connectionEvents: {
        subscribe: vi.fn((listener: typeof connectionListener) => {
          connectionListener = listener
          return () => {
            if (connectionListener === listener) {
              connectionListener = null
            }
          }
        }),
      },
    }

    constructor(_options: unknown) {}

    dispose = disposeMock
    cancelAgentOsSubscription = cancelAgentOsSubscriptionMock
    withAppAuthRetry = withAppAuthRetryMock
  }

  return {
    MockAgentOSSDK,
    subscribeMock,
    registerBundleMock,
    cancelAgentOsSubscriptionMock,
    disposeMock,
    withAppAuthRetryMock,
    emitConnectionEvent: (event: { status: string; attempt: number; error?: Error }) => connectionListener?.(event),
    emitWelcome: async (welcome: Record<string, unknown>) => currentHandler?.onWelcome(welcome),
    reset: () => {
      currentHandler = null
      connectionListener = null
    },
  }
})

vi.mock('agentos-sdk-ts', () => ({
  AgentOSSDK: mocks.MockAgentOSSDK,
  AgentOSEventHandler: class {},
  isOpenToolProvisionSucceededEvent: (event: { type?: string }) => event.type === 'toolkit.provision.succeeded',
  isOpenToolProvisionFailedEvent: (event: { type?: string }) => event.type === 'toolkit.provision.failed',
  AgentOSSubscribeConnectionStatus: {
    connected: 'connected',
    reconnecting: 'reconnecting',
    disconnected: 'disconnected',
    reconnected: 'reconnected',
  },
}))

import { AgentOSAppService } from '../../main/managers/AgentOSAppService'

describe('AgentOSAppService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.reset()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('registers the MarkItDown OpenTool server requirement on startup', async () => {
    const service = new AgentOSAppService()

    await service.start()

    expect(mocks.registerBundleMock).toHaveBeenCalledWith({
      bundleId: 'com.litevar.bretBrowser',
      appGroupId: 'com.litevar.bretBrowser.shared',
      opentoolServers: [{
        ref: 'markitdown',
        name: 'opentool-server-markitdown',
      }],
    })
  })

  it('uses the registered app bearer token for ToolKit discovery', async () => {
    const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify([{
      id: 'markitdown-1',
      server: { repo: 'native', name: 'opentool-server-markitdown', tag: '0.1.0' },
    }]), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const service = new AgentOSAppService()

    await expect(service.listTools()).resolves.toMatchObject([{ id: 'markitdown-1' }])

    expect(mocks.withAppAuthRetryMock).toHaveBeenCalledOnce()
    const [requestUrl, requestInit] = fetchMock.mock.calls[0]
    expect(String(requestUrl)).toBe('http://127.0.0.1:8888/toolkit/list')
    expect(requestInit?.headers).toEqual({ authorization: 'Bearer toolkit-token' })
  })

  it('loads a ToolKit OpenTool document through the authenticated endpoint', async () => {
    const openToolDocument = {
      opentool: '0.1.0',
      info: { title: 'MarkItDown' },
      functions: [],
    }
    const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify(openToolDocument), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const service = new AgentOSAppService()

    const loaded = await service.loadTool('markitdown/1')

    expect(loaded?.toJson()).toEqual(openToolDocument)
    expect(String(fetchMock.mock.calls[0][0])).toBe('http://127.0.0.1:8888/toolkit/markitdown%2F1/load')
  })

  it('calls a ToolKit function through the authenticated AgentOS proxy', async () => {
    const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify({
      id: 'call-1',
      result: { code: 400, message: 'URL conversion is disabled.' },
    }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const service = new AgentOSAppService()

    await expect(service.callTool('markitdown/1', {
      id: 'call-1',
      name: 'convert',
      arguments: { source: 'https://example.com', sourceType: 'url' },
    })).resolves.toEqual({ code: 400, message: 'URL conversion is disabled.' })

    const [requestUrl, requestInit] = fetchMock.mock.calls[0]
    expect(String(requestUrl)).toBe('http://127.0.0.1:8888/toolkit/markitdown%2F1/call')
    expect(requestInit).toMatchObject({
      method: 'POST',
      headers: {
        authorization: 'Bearer toolkit-token',
        'content-type': 'application/json',
      },
    })
    expect(JSON.parse(String(requestInit?.body))).toEqual({
      id: 'call-1',
      name: 'convert',
      arguments: { source: 'https://example.com', sourceType: 'url' },
    })
  })

  it('收到 welcome 时即使缺少 connection event 也会切到 connected', async () => {
    const service = new AgentOSAppService()
    const snapshots: Array<{ status: string; attempt: number; error?: string }> = []

    service.onConnectionSnapshot((snapshot) => {
      snapshots.push(snapshot)
    })

    await service.start()
    expect(snapshots[1]).toEqual({ status: 'reconnecting', attempt: 0 })
    await service.reconnect()

    expect(service.getConnectionSnapshot()).toEqual({ status: 'reconnecting', attempt: 0 })

    await mocks.emitWelcome({
      bundleId: 'com.litevar.bretBrowser',
      appGroupId: 'com.litevar.bretBrowser.shared',
    })

    expect(service.getConnectionSnapshot()).toEqual({ status: 'connected', attempt: 0 })
    expect(snapshots.at(-1)).toEqual({ status: 'connected', attempt: 0 })
  })

  it('connection event 仍然可以覆盖 welcome 兜底状态', async () => {
    const service = new AgentOSAppService()

    await service.start()
    await mocks.emitWelcome({
      bundleId: 'com.litevar.bretBrowser',
      appGroupId: 'com.litevar.bretBrowser.shared',
    })

    mocks.emitConnectionEvent({
      status: 'disconnected',
      attempt: 3,
      error: new Error('network lost'),
    })

    expect(service.getConnectionSnapshot()).toEqual({
      status: 'disconnected',
      attempt: 3,
      error: 'network lost',
    })
  })

  it('启动失败时会回退为 disconnected 并附带错误', async () => {
    mocks.registerBundleMock.mockRejectedValueOnce(new Error('boot failed'))
    const service = new AgentOSAppService()

    await expect(service.start()).rejects.toThrow('boot failed')

    expect(service.getConnectionSnapshot()).toEqual({
      status: 'disconnected',
      attempt: 0,
      error: 'boot failed',
    })
  })
})
