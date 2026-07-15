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
  serializePageHtmlFromTabMock: vi.fn(),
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
  serializePageHtmlFromTab: mocks.serializePageHtmlFromTabMock,
}))

vi.mock('../../main/agent-runtime/refStore', () => ({
  RefStore: class {},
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
      getBrowserSettings: vi.fn(() => ({
        searchEngine: 'google',
        language: 'system',
        theme: 'system',
        askBeforeDownload: true,
        sendDoNotTrack: false,
        blockThirdPartyCookies: false,
        bookmarksBarMode: 'always',
      })),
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

    const result = await executor.executeTool({ name: 'unknownTool' as never, args: {} })

    expect(result).toMatchObject({
      success: false,
      error: { type: 'policy', message: 'Unsupported tool: unknownTool' },
    })
  })

  it('在没有活动标签页时拒绝截图', async () => {
    const { executor } = createExecutor()

    const result = await executor.executeTool({ name: 'takeScreenshot', args: {} })

    expect(result).toMatchObject({
      success: false,
      error: { type: 'execution', message: 'No active tab' },
    })
  })

  it('执行页面快照时返回提取内容和统计信息', async () => {
    const fakePage = {
      url: 'https://example.com',
      title: '示例页面',
      content: '页面内容',
      elements: [{ id: 1, role: 'link', name: '入口', ref: '@e1' }, { id: 2, role: 'button', name: '提交', ref: '@e2' }],
      frames: [{ id: 1 }],
      viewport: { width: 1200, height: 800 },
      scroll: { x: 0, y: 0 },
    }
    mocks.readPageFromTabMock.mockResolvedValue(fakePage)
    const { executor } = createExecutor({ id: 1 })

    const result = await executor.executeTool({ name: 'snapshot', args: {} })

    expect(mocks.readPageFromTabMock).toHaveBeenCalled()
    expect(result).toMatchObject({
      success: true,
      extracted_content: '页面内容',
      metadata: {
        page: {
          url: 'https://example.com',
          title: '示例页面',
          contentPreview: '页面内容',
          elementCount: 2,
          frameCount: 1,
        },
        pageStats: { contentChars: 4, elements: 2, frames: 1 },
      },
    })
  })

  it('从活动标签页序列化已经加载的 HTML', async () => {
    const activeTab = { id: 7 }
    const loadedPage = {
      html: '<!DOCTYPE html><html><body>loaded</body></html>',
      url: 'https://example.com/article',
      title: 'Article',
    }
    mocks.serializePageHtmlFromTabMock.mockResolvedValue(loadedPage)
    const { executor } = createExecutor(activeTab)

    await expect(executor.serializeCurrentPageHtml()).resolves.toEqual(loadedPage)
    expect(mocks.serializePageHtmlFromTabMock).toHaveBeenCalledWith(activeTab)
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
      name: 'evaluate',
      args: { script: 'return 42' },
    })

    expect(executeJavaScript).toHaveBeenCalledWith('(() => { return 42 })()')
    expect(result).toMatchObject({
      success: true,
      extracted_content: JSON.stringify({ ok: true, value: 42 }),
      metadata: { result: { ok: true, value: 42 } },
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
      name: 'waitFor',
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
      name: 'waitFor',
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
      getBrowserSettings: vi.fn(() => ({
        searchEngine: 'google',
        language: 'system',
        theme: 'system',
        askBeforeDownload: true,
        sendDoNotTrack: false,
        blockThirdPartyCookies: false,
        bookmarksBarMode: 'always',
      })),
    }
    const executor = new AgentExecutor(tabManager as never)

    const resizeResult = await executor.executeTool({
      name: 'resize',
      args: { width: 1200, height: 800 },
    })
    const closeResult = await executor.executeTool({
      name: 'close',
      args: {},
    })
    const consoleResult = await executor.executeTool({
      name: 'consoleMessages',
      args: { limit: 10 },
    })
    const networkResult = await executor.executeTool({
      name: 'networkRequests',
      args: { limit: 5 },
    })
    const downloadResult = await executor.executeTool({
      name: 'downloadRecords',
      args: { limit: 3 },
    })

    expect(resizeWindow).toHaveBeenCalledWith(1200, 800)
    expect(closeTab).toHaveBeenCalledWith(9)
    expect(getConsoleMessages).toHaveBeenCalledWith(undefined, 10)
    expect(getNetworkRequests).toHaveBeenCalledWith(undefined, 5)
    expect(getDownloadRecords).toHaveBeenCalledWith(3)
    expect(resizeResult).toMatchObject({ success: true, metadata: { width: 1200, height: 800 } })
    expect(closeResult).toMatchObject({ success: true, metadata: { tabId: 9 } })
    expect(consoleResult).toMatchObject({
      success: true,
      extracted_content: '读取到 1 条控制台消息。',
      metadata: { messages: [{ level: 'info', message: 'hello' }], totalCount: 1 },
    })
    expect(networkResult).toMatchObject({
      success: true,
      extracted_content: '读取到 1 条网络请求。',
      metadata: { requests: [{ url: 'https://example.com' }], totalCount: 1 },
    })
    expect(downloadResult).toMatchObject({
      success: true,
      extracted_content: '读取到 1 条下载记录。',
      metadata: { records: [{ filename: 'a.txt' }], totalCount: 1 },
    })
  })

  it('getRuntimeContext 返回当前时间、时区、浏览器语言和活动标签页摘要', async () => {
    const activeTab = {
      id: 7,
      title: 'Example Domain',
      url: 'https://example.com',
      loadingState: 'idle',
      securityLevel: 'secure',
    }
    const { executor } = createExecutor(activeTab)

    const result = await executor.executeTool({
      name: 'getRuntimeContext',
      args: {},
    })

    expect(result.success).toBe(true)
    expect(result.extracted_content).toContain('Current time:')
    expect(result.extracted_content).toContain('Browser language:')
    expect(result.extracted_content).toContain('Search engine: google')
    expect(result.metadata).toMatchObject({
      runtimeContext: {
        currentTime: {
          iso: expect.any(String),
          local: expect.any(String),
          timezone: expect.any(String),
          offsetMinutes: expect.any(Number),
          unixMs: expect.any(Number),
        },
        browserLanguage: {
          configured: 'system',
          resolved: expect.any(String),
          locale: expect.any(String),
        },
        browserSettings: {
          searchEngine: 'google',
          theme: 'system',
          askBeforeDownload: true,
          sendDoNotTrack: false,
          blockThirdPartyCookies: false,
          bookmarksBarMode: 'always',
        },
        system: {
          platform: expect.any(String),
        },
        activeTab: {
          id: 7,
          title: 'Example Domain',
          url: 'https://example.com',
          loadingState: 'idle',
          securityLevel: 'secure',
        },
      },
    })
  })

  it('fullpage searchWeb 只打开新标签页且不自动展开 sidebar', async () => {
    const openUrlInNewTab = vi.fn()
    const tabManager = {
      getActiveTab: vi.fn(() => null),
      getBrowserSettings: vi.fn(() => ({ searchEngine: 'google' })),
    }
    const executor = new AgentExecutor(tabManager as never, { openUrlInNewTab })

    const result = await executor.executeTool({
      name: 'searchWeb',
      args: { query: 'bret browser' },
    })

    expect(openUrlInNewTab).toHaveBeenCalledWith('https://www.google.com/search?q=bret%20browser')
    expect(result).toMatchObject({
      success: true,
      extracted_content: 'Searched the web for "bret browser" and opened the results in a new tab.',
      metadata: {
        query: 'bret browser',
        url: 'https://www.google.com/search?q=bret%20browser',
        sidebarOpened: false,
      },
    })
  })

  it('fullpage navigateToUrl 只打开新标签页且不自动展开 sidebar', async () => {
    const openUrlInNewTab = vi.fn()
    const tabManager = {
      getActiveTab: vi.fn(() => null),
      getBrowserSettings: vi.fn(() => ({ searchEngine: 'google' })),
    }
    const executor = new AgentExecutor(tabManager as never, { openUrlInNewTab })

    const result = await executor.executeTool({
      name: 'navigateToUrl',
      args: { url: 'https://example.com' },
    })

    expect(openUrlInNewTab).toHaveBeenCalledWith('https://example.com')
    expect(result).toMatchObject({
      success: true,
      extracted_content: 'Opened https://example.com in a new tab.',
      metadata: {
        url: 'https://example.com',
        sidebarOpened: false,
      },
    })
  })
})
