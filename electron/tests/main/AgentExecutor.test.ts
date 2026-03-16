import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ActionResult } from '../../main/agent-runtime'

const mocks = vi.hoisted(() => ({
  dispatchElementActionMock: vi.fn<() => Promise<ActionResult>>(),
  dispatchNavigateMock: vi.fn<() => Promise<ActionResult>>(),
  dispatchTabsMock: vi.fn<() => Promise<ActionResult>>(),
  dispatchKeyboardMock: vi.fn<() => Promise<ActionResult>>(),
  dispatchPageMock: vi.fn<() => Promise<ActionResult>>(),
  dispatchVisualMock: vi.fn<() => Promise<ActionResult>>(),
  buildCaptureRectMock: vi.fn(),
  readPageFromTabMock: vi.fn(),
  scriptLibraryGetMock: vi.fn(),
  scriptLibraryListMock: vi.fn(),
  scriptLibraryUpsertMock: vi.fn(),
  scriptLibraryRemoveMock: vi.fn(),
  scriptLibraryImportMock: vi.fn(),
  scriptRunnerRunMock: vi.fn(),
  scriptRunnerStopMock: vi.fn(),
}))

vi.mock('../../main/agent-runtime', () => ({
  AgentEventBus: class {},
  CrashWatchdog: class {},
  DefaultActionWatchdog: class {},
  SecurityWatchdog: class {},
  ToolDispatchers: class {
    dispatchElementAction = mocks.dispatchElementActionMock
    dispatchNavigate = mocks.dispatchNavigateMock
    dispatchTabs = mocks.dispatchTabsMock
    dispatchKeyboard = mocks.dispatchKeyboardMock
    dispatchPage = mocks.dispatchPageMock
    dispatchVisual = mocks.dispatchVisualMock
    buildCaptureRect = mocks.buildCaptureRectMock
  },
}))

vi.mock('../../main/agent-runtime/readPage', () => ({
  readPageFromTab: mocks.readPageFromTabMock,
}))

vi.mock('../../main/agent-runtime/refStore', () => ({
  RefStore: class {},
}))

vi.mock('../../main/agent-runtime/scriptLibrary', () => ({
  ScriptLibrary: class {
    get = mocks.scriptLibraryGetMock
    list = mocks.scriptLibraryListMock
    upsert = mocks.scriptLibraryUpsertMock
    remove = mocks.scriptLibraryRemoveMock
    importFromFile = mocks.scriptLibraryImportMock
  },
}))

vi.mock('../../main/managers/ScriptRunner', () => ({
  ScriptRunner: class {
    run = mocks.scriptRunnerRunMock
    stop = mocks.scriptRunnerStopMock
  },
}))

import { AgentExecutor } from '../../main/managers/AgentExecutor'

describe('AgentExecutor', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.buildCaptureRectMock.mockReturnValue(undefined)
  })

  function createExecutor(activeTab?: unknown) {
    const tabManager = {
      getActiveTab: vi.fn(() => activeTab ?? null),
    }
    return {
      executor: new AgentExecutor(tabManager as never),
      tabManager,
    }
  }

  it('在工具名为空时返回校验错误', async () => {
    const { executor } = createExecutor()

    const result = await executor.executeTool({ name: '' as never, args: {} })

    expect(result).toMatchObject({
      success: false,
      error: { type: 'validation', message: 'Tool name is required' },
    })
  })

  it('在工具不支持时返回稳定错误', async () => {
    const { executor } = createExecutor()

    const result = await executor.executeTool({ name: 'browser_unknown' as never, args: {} })

    expect(result).toMatchObject({
      success: false,
      error: { type: 'policy', message: 'Unsupported tool: browser_unknown' },
    })
  })

  it('在没有活动标签页时拒绝截图', async () => {
    const { executor } = createExecutor()

    const result = await executor.executeTool({ name: 'browser_take_screenshot', args: {} })

    expect(result).toMatchObject({
      success: false,
      error: { type: 'execution', message: 'No active tab' },
    })
  })

  it('执行页面快照时返回提取内容和统计信息', async () => {
    const fakePage = {
      content: '页面内容',
      elements: [{ id: 1 }, { id: 2 }],
    }
    mocks.readPageFromTabMock.mockResolvedValue(fakePage)
    const { executor } = createExecutor({ id: 1 })

    const result = await executor.executeTool({ name: 'browser_snapshot', args: {} })

    expect(mocks.readPageFromTabMock).toHaveBeenCalled()
    expect(result).toMatchObject({
      success: true,
      extracted_content: '页面内容',
      metadata: {
        page: fakePage,
        pageStats: { contentChars: 4, elements: 2 },
      },
    })
  })

  it('执行 evaluate 时透传脚本结果', async () => {
    const executeJavaScript = vi.fn().mockResolvedValue({ ok: true, value: 42 })
    const activeTab = {
      view: {
        webContents: {
          executeJavaScript,
        },
      },
    }
    const { executor } = createExecutor(activeTab)

    const result = await executor.executeTool({
      name: 'browser_evaluate',
      args: { script: 'return 42' },
    })

    expect(executeJavaScript).toHaveBeenCalledWith('(() => { return 42 })()')
    expect(result).toMatchObject({
      success: true,
      extracted_content: JSON.stringify({ ok: true, value: 42 }),
      metadata: { result: { ok: true, value: 42 } },
    })
  })

  it('执行脚本读取时校验 id，并返回脚本内容', async () => {
    mocks.scriptLibraryGetMock.mockResolvedValue({
      id: 'script-1',
      name: '示例脚本',
      script: 'console.log(1)',
    })
    const { executor } = createExecutor()

    const success = await executor.executeTool({
      name: 'browser_script_get',
      args: { id: 'script-1' },
    })
    const failure = await executor.executeTool({
      name: 'browser_script_get',
      args: {},
    })

    expect(success).toMatchObject({
      success: true,
      metadata: {
        script: {
          id: 'script-1',
          name: '示例脚本',
          script: 'console.log(1)',
        },
      },
    })
    expect(failure).toMatchObject({
      success: false,
      error: { type: 'validation', message: '必须提供脚本 id' },
    })
  })

  it('wait_for 在缺少参数时返回校验错误', async () => {
    const activeTab = {
      view: {
        webContents: {
          mainFrame: {
            executeJavaScript: vi.fn(),
            framesInSubtree: [],
          },
        },
      },
    }
    const { executor } = createExecutor(activeTab)

    const result = await executor.executeTool({
      name: 'browser_wait_for',
      args: {},
    })

    expect(result).toMatchObject({
      success: false,
      error: { type: 'validation', message: '必须提供元素 id 或 text' },
    })
  })

  it('wait_for 命中元素时返回等待结果', async () => {
    const executeJavaScript = vi.fn().mockResolvedValue(true)
    const activeTab = {
      view: {
        webContents: {
          mainFrame: {
            executeJavaScript,
            framesInSubtree: [],
          },
        },
      },
    }
    const { executor } = createExecutor(activeTab)

    const result = await executor.executeTool({
      name: 'browser_wait_for',
      args: { text: '登录成功', timeoutMs: 50, intervalMs: 10 },
    })

    expect(executeJavaScript).toHaveBeenCalled()
    expect(result).toMatchObject({
      success: true,
      metadata: {
        id: null,
        text: '登录成功',
      },
    })
  })

  it('resize、close 和日志查询会转发到 TabManager', async () => {
    const closeTab = vi.fn()
    const resizeWindow = vi.fn()
    const getConsoleMessages = vi.fn(() => [{ level: 'info', message: 'hello' }])
    const getNetworkRequests = vi.fn(() => [{ url: 'https://example.com' }])
    const getDownloadRecords = vi.fn(() => [{ filename: 'a.txt' }])
    const tabManager = {
      getActiveTab: vi.fn(() => ({ id: 9 })),
      closeTab,
      resizeWindow,
      getConsoleMessages,
      getNetworkRequests,
      getDownloadRecords,
    }
    const executor = new AgentExecutor(tabManager as never)

    const resizeResult = await executor.executeTool({
      name: 'browser_resize',
      args: { width: 1200, height: 800 },
    })
    const closeResult = await executor.executeTool({
      name: 'browser_close',
      args: {},
    })
    const consoleResult = await executor.executeTool({
      name: 'browser_console_messages',
      args: { limit: 10 },
    })
    const networkResult = await executor.executeTool({
      name: 'browser_network_requests',
      args: { limit: 5 },
    })
    const downloadResult = await executor.executeTool({
      name: 'browser_download_records',
      args: { limit: 3 },
    })

    expect(resizeWindow).toHaveBeenCalledWith(1200, 800)
    expect(closeTab).toHaveBeenCalledWith(9)
    expect(getConsoleMessages).toHaveBeenCalledWith(undefined, 10)
    expect(getNetworkRequests).toHaveBeenCalledWith(undefined, 5)
    expect(getDownloadRecords).toHaveBeenCalledWith(3)
    expect(resizeResult).toMatchObject({ success: true, metadata: { width: 1200, height: 800 } })
    expect(closeResult).toMatchObject({ success: true, metadata: { tabId: 9 } })
    expect(consoleResult).toMatchObject({ success: true, metadata: { messages: [{ level: 'info', message: 'hello' }] } })
    expect(networkResult).toMatchObject({ success: true, metadata: { requests: [{ url: 'https://example.com' }] } })
    expect(downloadResult).toMatchObject({ success: true, metadata: { records: [{ filename: 'a.txt' }] } })
  })
})
