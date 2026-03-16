import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentRunAbortedError, AgentService } from './AgentService'

function createSSEStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk))
      }
      controller.close()
    },
  })
}

describe('AgentService', () => {
  const fetchMock = vi.fn<typeof fetch>()
  const ensureBackendBridge = vi.fn(async () => undefined)
  const getToken = vi.fn(async () => 'token-1')

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('window', {
      authAPI: { getToken },
      agentAPI: { ensureBackendBridge },
    })
  })

  function createService() {
    return new AgentService({
      id: 'agent-1',
      name: '默认 Agent',
      baseUrl: 'http://127.0.0.1:8080/',
      llmConfigId: 'llm-1',
    } as never)
  }

  it('sendMessage 会自动创建会话并按 SSE 事件分发 chunk、toolCall 和 complete', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ session: { id: 'session-1' } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(createSSEStream([
        'data: {"type":"message","content":"你好"}\n\n',
        'data: {"type":"tool_call","tool_call":{"id":"tool-1","tool_name":"browser_snapshot","status":"executing","arguments":{"tab":1}}}\n\n',
        'data: {"type":"message","content":"，世界"}\n\n',
      ]), { status: 200 }))

    const service = createService()
    const onChunk = vi.fn()
    const onToolCall = vi.fn()
    const onComplete = vi.fn()

    await service.sendMessage('帮我总结当前页面', {
      onChunk,
      onToolCall,
      onComplete,
    })

    expect(ensureBackendBridge).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'http://127.0.0.1:8080/api/v1/agent/sessions',
      expect.objectContaining({ method: 'POST' })
    )
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'http://127.0.0.1:8080/api/v1/agent/sessions/session-1/messages',
      expect.objectContaining({ method: 'POST' })
    )
    expect(onChunk).toHaveBeenNthCalledWith(1, '你好')
    expect(onChunk).toHaveBeenNthCalledWith(2, '，世界')
    expect(onToolCall).toHaveBeenCalledWith(expect.objectContaining({
      id: 'tool-1',
      name: 'browser_snapshot',
      status: 'executing',
      sequence: 1,
    }))
    expect(onComplete).toHaveBeenCalledWith('你好，世界')
    expect(service.getSessionId()).toBe('session-1')
  })

  it('收到 error 事件时会触发 onError 且不调用 onComplete', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ session: { id: 'session-2' } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(createSSEStream([
        'data: {"type":"message","content":"处理中"}\n\n',
        'data: {"type":"error","error":"后端执行失败"}\n\n',
      ]), { status: 200 }))

    const service = createService()
    const onError = vi.fn()
    const onComplete = vi.fn()

    await expect(service.sendMessage('执行任务', { onError, onComplete })).resolves.toBeUndefined()

    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: '后端执行失败' }))
    expect(onComplete).not.toHaveBeenCalled()
  })

  it('stopCurrentRun 会中断当前请求并抛出 AgentRunAbortedError', async () => {
    let notifyMessageFetchReady: (() => void) | null = null
    const messageFetchReady = new Promise<void>((resolve) => {
      notifyMessageFetchReady = resolve
    })

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ session: { id: 'session-3' } }), { status: 200 }))
    fetchMock.mockImplementationOnce(async (_input, init) => new Promise<Response>((_resolve, reject) => {
      notifyMessageFetchReady?.()
      init?.signal?.addEventListener('abort', () => {
        reject(new DOMException('aborted', 'AbortError'))
      })
    }))

    const service = createService()
    const promise = service.sendMessage('长任务')

    await messageFetchReady
    expect(service.stopCurrentRun()).toBe(true)
    await expect(promise).rejects.toBeInstanceOf(AgentRunAbortedError)
    expect(AgentService.isRunAbortedError(await promise.catch((error) => error))).toBe(true)
  })
})
