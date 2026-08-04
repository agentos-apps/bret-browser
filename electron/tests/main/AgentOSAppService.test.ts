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
  const listToolMock = vi.fn(async () => [] as unknown[])
  const loadToolMock = vi.fn(async () => null as { toJson: () => Record<string, unknown> } | null)
  const callToolMock = vi.fn(async () => ({ id: '', result: {} as Record<string, unknown> }))
  const constructorMock = vi.fn()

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
    toolkit = {
      listTool: listToolMock,
      loadTool: loadToolMock,
      callTool: callToolMock,
    }

    constructor(options: unknown) {
      constructorMock(options)
    }

    dispose = disposeMock
    cancelAgentOsSubscription = cancelAgentOsSubscriptionMock
  }

  return {
    MockAgentOSSDK,
    subscribeMock,
    registerBundleMock,
    cancelAgentOsSubscriptionMock,
    disposeMock,
    listToolMock,
    loadToolMock,
    callToolMock,
    constructorMock,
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

  it('allows long-running ToolKit calls to wait for AgentOS response headers', () => {
    new AgentOSAppService()

    expect(mocks.constructorMock).toHaveBeenCalledWith({
      baseUrl: 'http://127.0.0.1:8888',
      connectTimeout: 120_000,
      receiveTimeout: 0,
    })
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

  it('delegates ToolKit discovery to the SDK', async () => {
    mocks.listToolMock.mockResolvedValueOnce([{
      id: 'markitdown-1',
      server: { repo: 'native', name: 'opentool-server-markitdown', tag: '0.1.0' },
    }])
    const service = new AgentOSAppService()

    await expect(service.listTools()).resolves.toMatchObject([{ id: 'markitdown-1' }])

    expect(mocks.listToolMock).toHaveBeenCalledOnce()
    expect(mocks.listToolMock).toHaveBeenCalledWith()
  })

  it('loads a ToolKit OpenTool document through the SDK', async () => {
    const openToolDocument = {
      opentool: '0.1.0',
      info: { title: 'MarkItDown' },
      functions: [],
    }
    mocks.loadToolMock.mockResolvedValueOnce({ toJson: () => openToolDocument })
    const service = new AgentOSAppService()

    const loaded = await service.loadTool('markitdown/1')

    expect(loaded?.toJson()).toEqual(openToolDocument)
    expect(mocks.loadToolMock).toHaveBeenCalledWith('markitdown/1')
  })

  it('calls a ToolKit function through the SDK and unwraps its result', async () => {
    mocks.callToolMock.mockResolvedValueOnce({
      id: 'call-1',
      result: { code: 400, message: 'URL conversion is disabled.' },
    })
    const service = new AgentOSAppService()
    const functionCall = {
      id: 'call-1',
      name: 'convert',
      arguments: { source: 'https://example.com', sourceType: 'url' },
    }

    await expect(service.callTool('markitdown/1', functionCall))
      .resolves.toEqual({ code: 400, message: 'URL conversion is disabled.' })

    expect(mocks.callToolMock).toHaveBeenCalledWith({
      toolId: 'markitdown/1',
      functionCall,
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
