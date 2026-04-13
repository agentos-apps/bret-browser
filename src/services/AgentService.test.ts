import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentRunAbortedError, AgentService } from './AgentService'

describe('AgentService', () => {
  const createSession = vi.fn()
  const startRun = vi.fn()
  const stopRun = vi.fn()
  const onStreamEvent = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('window', {
      agentAPI: { createSession, startRun, stopRun, onStreamEvent },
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

  it('sendMessage 会自动创建会话并按本地流事件分发 chunk、toolCall 和 complete', async () => {
    createSession.mockResolvedValue({
      id: 'session-1',
      title: '新会话',
      createdAt: 1,
      updatedAt: 1,
      messages: [],
    })
    startRun.mockResolvedValue({ runId: 'run-1' })
    onStreamEvent.mockImplementation((listener) => {
      queueMicrotask(() => {
        listener({ runId: 'run-1', chunk: { type: 'message', content: '你好' } })
        listener({ runId: 'run-1', chunk: { type: 'tool_call', tool_call: { id: 'tool-1', tool_name: 'snapshot', status: 'executing', arguments: { tab: 1 } } } })
        listener({ runId: 'run-1', chunk: { type: 'message', content: '，世界' } })
        listener({ runId: 'run-1', chunk: { type: 'done' } })
      })
      return vi.fn()
    })

    const service = createService()
    const onChunk = vi.fn()
    const onToolCall = vi.fn()
    const onComplete = vi.fn()

    await service.sendMessage('帮我总结当前页面', {
      onChunk,
      onToolCall,
      onComplete,
    })

    expect(createSession).toHaveBeenCalledTimes(1)
    expect(startRun).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 'session-1',
      message: '帮我总结当前页面',
    }))
    expect(onChunk).toHaveBeenNthCalledWith(1, '你好')
    expect(onChunk).toHaveBeenNthCalledWith(2, '，世界')
    expect(onToolCall).toHaveBeenCalledWith(expect.objectContaining({
      id: 'tool-1',
      name: 'snapshot',
      status: 'executing',
      sequence: 1,
    }))
    expect(onComplete).toHaveBeenCalledWith('你好，世界')
    expect(service.getSessionId()).toBe('session-1')
  })

  it('收到 error 事件时会触发 onError 且不调用 onComplete', async () => {
    createSession.mockResolvedValue({
      id: 'session-2',
      title: '新会话',
      createdAt: 1,
      updatedAt: 1,
      messages: [],
    })
    startRun.mockResolvedValue({ runId: 'run-2' })
    onStreamEvent.mockImplementation((listener) => {
      queueMicrotask(() => {
        listener({ runId: 'run-2', chunk: { type: 'message', content: '处理中' } })
        listener({ runId: 'run-2', chunk: { type: 'error', error: '本地执行失败' } })
      })
      return vi.fn()
    })

    const service = createService()
    const onError = vi.fn()
    const onComplete = vi.fn()

    await expect(service.sendMessage('执行任务', { onError, onComplete })).rejects.toMatchObject({ message: '本地执行失败' })

    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: '本地执行失败' }))
    expect(onComplete).not.toHaveBeenCalled()
  })

  it('stopCurrentRun 会停止当前本地 run', async () => {
    createSession.mockResolvedValue({
      id: 'session-3',
      title: '新会话',
      createdAt: 1,
      updatedAt: 1,
      messages: [],
    })
    startRun.mockResolvedValue({ runId: 'run-3' })
    onStreamEvent.mockImplementation(() => vi.fn())

    const service = createService()
    void service.sendMessage('长任务')
    await vi.waitFor(() => {
      expect(startRun).toHaveBeenCalledWith(expect.objectContaining({ message: '长任务' }))
    })
    expect(service.stopCurrentRun()).toBe(true)
    expect(stopRun).toHaveBeenCalledWith('run-3')
    expect(AgentService.isRunAbortedError(new AgentRunAbortedError())).toBe(true)
  })
})
