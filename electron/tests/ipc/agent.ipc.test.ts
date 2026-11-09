import { beforeEach, describe, expect, it, vi } from 'vitest'
import { registerAgentHandlers } from '../../main/ipc/agent.ipc'
import { ipcMainHandleMock } from '../setup/electron-mocks'

describe('registerAgentHandlers website session resume', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('opens the website in a tab and the sidebar before queuing the chat', async () => {
    const updateMetrics = vi.fn()
    const refreshLayout = vi.fn()
    const sendToSide = vi.fn()
    const sendToTop = vi.fn()
    const openAssistantPageTabForSession = vi.fn(() => ({ id: 10 }))
    const bindSessionTab = vi.fn()
    const setSidebarOpenForTab = vi.fn()

    registerAgentHandlers({
      localAgentService: {
        getSession: vi.fn(() => ({
          id: 'session-1',
          title: 'Example chat',
          surface: 'sidebar',
          siteKey: 'example.com',
          lastPageUrl: 'https://example.com/last',
          createdAt: 1,
          updatedAt: 2,
        })),
        bindSessionTab,
      },
      viewLayoutManager: { updateMetrics },
      tabManager: {
        openAssistantPageTabForSession,
        setSidebarOpenForTab,
        refreshLayout,
      },
      shellViewManager: { refreshLayout, sendToSide, sendToTop, broadcast: vi.fn() },
    } as never)

    const handler = ipcMainHandleMock.mock.calls.find((call) => call[0] === 'agent:session:resume-sidebar')?.[1]
    expect(handler).toBeTypeOf('function')
    const result = await handler({ sender: { id: 88 } }, {
      sessionId: 'session-1',
      message: 'continue',
      attachments: [],
    })

    expect(result).toMatchObject({ ok: true, intentId: expect.any(String), tabId: 10 })
    expect(openAssistantPageTabForSession).toHaveBeenCalledWith('https://example.com/last', undefined)
    expect(bindSessionTab).toHaveBeenCalledWith('session-1', 10)
    expect(setSidebarOpenForTab).toHaveBeenCalledWith(10, true)
    expect(updateMetrics).toHaveBeenCalledWith({ sidebarOpen: true })
    expect(sendToSide).toHaveBeenCalledWith('sidebar:set', { open: true })
    expect(sendToSide).toHaveBeenCalledWith('agent:sidebar-resume', expect.objectContaining({
      sessionId: 'session-1',
      targetUrl: 'https://example.com/last',
      targetSiteKey: 'example.com',
      message: 'continue',
    }))
    expect(openAssistantPageTabForSession.mock.invocationCallOrder[0]).toBeLessThan(updateMetrics.mock.invocationCallOrder[0])
    const resumeCallOrder = sendToSide.mock.invocationCallOrder.find((_, index) => sendToSide.mock.calls[index][0] === 'agent:sidebar-resume')
    const sidebarOpenCallOrder = sendToSide.mock.invocationCallOrder.find((_, index) => sendToSide.mock.calls[index][0] === 'sidebar:set')
    expect(sidebarOpenCallOrder as number).toBeLessThan(resumeCallOrder as number)
  })

  it('exposes a run snapshot so a backgrounded chat can recover missed events', async () => {
    const getRunSnapshot = vi.fn(() => ({
      runId: 'run-1',
      sessionId: 'session-1',
      status: 'done',
      assistantText: '完整回答',
      reasoningText: '',
      finishedAt: 123,
    }))
    registerAgentHandlers({
      localAgentService: { getRunSnapshot },
    } as never)

    const handler = ipcMainHandleMock.mock.calls.find((call) => call[0] === 'agent:run:snapshot')?.[1]
    expect(handler).toBeTypeOf('function')
    await expect(handler({}, 'run-1')).resolves.toMatchObject({
      status: 'done',
      assistantText: '完整回答',
    })
    expect(getRunSnapshot).toHaveBeenCalledWith('run-1')
  })
})
