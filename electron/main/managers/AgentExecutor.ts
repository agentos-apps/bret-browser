import { TabManager } from './TabManager'
import {
  AgentEventBus,
  CrashWatchdog,
  DefaultActionWatchdog,
  SecurityWatchdog,
  ToolDispatchers,
  type ActionErrorType,
  type ActionResult,
  type ReadPageResult,
} from '../agent-runtime'
import {
  readPageFromTab,
  serializePageHtmlFromTab,
  type SerializedPageHtml,
} from '../agent-runtime/readPage'
import { RefStore } from '../agent-runtime/refStore'
import type {
  BrowserDragToolArgs,
  BrowserConsoleMessagesToolArgs,
  BrowserExtractToolArgs,
  BrowserFileUploadToolArgs,
  BrowserFillFormToolArgs,
  BrowserHandleDialogToolArgs,
  BrowserDownloadRecordsToolArgs,
  BrowserNetworkRequestsToolArgs,
  BrowserResizeToolArgs,
  BrowserWaitForToolArgs,
  CapturePageToolArgs,
  EvaluateToolArgs,
  PageInfoToolArgs,
  RuntimeContextToolArgs,
  ToolCall,
  ToolCallArgsMap,
  ToolCallName,
} from '../agent-runtime/toolTypes'
import { logMainError, logMainInfo, toErrorMessage } from '../utils/logger'

export class AgentExecutor {
  private eventBus: AgentEventBus
  private dispatchers: ToolDispatchers
  private refStore: RefStore
  private readonly eventContext: {
    tabManager: TabManager
    refStore: RefStore
    targetTabId: number | null
  }

  constructor(
    private tabManager: TabManager,
    private readonly options: {
      sendToOverlay?: (channel: string, payload?: unknown) => void
      openUrlInSidebar?: (url: string) => void
      openUrlInNewTab?: (url: string) => void
    } = {}
  ) {
    this.refStore = new RefStore()
    this.eventContext = { tabManager, refStore: this.refStore, targetTabId: null }
    this.eventBus = new AgentEventBus(
      this.eventContext,
      [new CrashWatchdog(), new SecurityWatchdog(), new DefaultActionWatchdog()]
    )
    this.dispatchers = new ToolDispatchers(this.eventBus)
  }

  setToolTargetTabId(tabId: number | null | undefined) {
    this.eventContext.targetTabId = typeof tabId === 'number' ? tabId : null
  }

  private resolveToolTab() {
    if (typeof this.eventContext.targetTabId === 'number') {
      const bound = this.tabManager.getTab(this.eventContext.targetTabId)
      if (bound) return bound
    }
    return this.tabManager.getActiveTab()
  }

  async readPage(): Promise<ReadPageResult | null> {
    const tab = this.resolveToolTab()
    if (!tab) return null
    return readPageFromTab(tab, {}, this.refStore)
  }

  async serializeCurrentPageHtml(): Promise<SerializedPageHtml | null> {
    const tab = this.resolveToolTab()
    if (!tab) return null
    return serializePageHtmlFromTab(tab)
  }

  async executeTool(toolCall: ToolCall): Promise<ActionResult> {
    if (!toolCall?.name) {
      return this.error('validation', 'Tool name is required')
    }

    const toolName: ToolCallName = toolCall.name
    const rawArgs = (toolCall.args || {}) as Record<string, unknown>
    const args: Record<string, unknown> =
      (rawArgs.args && typeof rawArgs.args === 'object' && !Array.isArray(rawArgs.args))
        ? (rawArgs.args as Record<string, unknown>)
        : rawArgs

    const run = (executor: () => Promise<ActionResult> | ActionResult) => {
      return this.trackToolExecution(toolName, args, executor)
    }

    return run(() => this.executeToolByName(toolName, args))
  }

  private executeToolByName(toolName: ToolCallName, args: Record<string, unknown>): Promise<ActionResult> | ActionResult {
    const getArgs = <T extends ToolCallName>() => args as ToolCallArgsMap[T]

    if (toolName === 'snapshot') {
      return this.readPageTool()
    }
    if (toolName === 'elementAction') {
      return this.dispatchers.dispatchElementAction(getArgs<'elementAction'>())
    }
    if (toolName === 'navigate') {
      return this.dispatchers.dispatchNavigate(getArgs<'navigate'>())
    }
    if (toolName === 'tabs') {
      return this.dispatchers.dispatchTabs(getArgs<'tabs'>())
    }
    if (toolName === 'keyboard') {
      return this.dispatchers.dispatchKeyboard(getArgs<'keyboard'>())
    }
    if (toolName === 'pageAction') {
      return this.dispatchers.dispatchPage(getArgs<'pageAction'>())
    }
    if (toolName === 'visualAction') {
      return this.dispatchers.dispatchVisual(getArgs<'visualAction'>())
    }
    if (toolName === 'takeScreenshot') {
      return this.capturePage(getArgs<'takeScreenshot'>())
    }
    if (toolName === 'getPageInfo') {
      return this.getPageInfo(getArgs<'getPageInfo'>())
    }
    if (toolName === 'getRuntimeContext') {
      return this.getRuntimeContext(getArgs<'getRuntimeContext'>())
    }
    if (toolName === 'evaluate') {
      return this.evaluateScript(getArgs<'evaluate'>())
    }
    if (toolName === 'drag') {
      return this.dragElement(getArgs<'drag'>())
    }
    if (toolName === 'fileUpload') {
      return this.fileUpload(getArgs<'fileUpload'>())
    }
    if (toolName === 'fillForm') {
      return this.fillForm(getArgs<'fillForm'>())
    }
    if (toolName === 'extract') {
      return this.extractData(getArgs<'extract'>())
    }
    if (toolName === 'waitFor') {
      return this.waitForElement(getArgs<'waitFor'>())
    }
    if (toolName === 'resize') {
      return this.resizeWindow(getArgs<'resize'>())
    }
    if (toolName === 'close') {
      return this.closeActiveTab()
    }
    if (toolName === 'handleDialog') {
      return this.handleDialog(getArgs<'handleDialog'>())
    }
    if (toolName === 'consoleMessages') {
      return this.getConsoleMessages(getArgs<'consoleMessages'>())
    }
    if (toolName === 'networkRequests') {
      return this.getNetworkRequests(getArgs<'networkRequests'>())
    }
    if (toolName === 'downloadRecords') {
      return this.getDownloadRecords(getArgs<'downloadRecords'>())
    }
    if (toolName === 'navigateToUrl') {
      return this.navigateToUrl(args)
    }
    if (toolName === 'searchWeb') {
      return this.searchWeb(args)
    }
    return this.error('policy', `Unsupported tool: ${toolName}`)
  }

  private async trackToolExecution(
    toolName: string,
    args: Record<string, unknown>,
    executor: () => Promise<ActionResult> | ActionResult
  ): Promise<ActionResult> {
    const startedAt = Date.now()
    logMainInfo('AgentExecutor', '开始执行工具', {
      tool: toolName,
      args: this.previewValue(args),
    })
    try {
      const result = await executor()
      logMainInfo('AgentExecutor', '工具执行完成', {
        tool: toolName,
        success: result.success,
        durationMs: Date.now() - startedAt,
        errorType: result.error?.type,
        errorMessage: result.error?.message,
      })
      return result
    } catch (error) {
      logMainError('AgentExecutor', '工具执行异常', error, { tool: toolName })
      throw error
    }
  }

  private previewValue(value: unknown, maxLength = 8000): string | undefined {
    if (value === undefined || value === null) return undefined
    if (typeof value === 'string') {
      return value.length > maxLength ? `${value.slice(0, maxLength)}...` : value
    }
    try {
      const json = JSON.stringify(value)
      return json.length > maxLength ? `${json.slice(0, maxLength)}...` : json
    } catch {
      const text = String(value)
      return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text
    }
  }

  private error(type: ActionErrorType, message: string, context?: Record<string, unknown>): ActionResult {
    return { success: false, error: { type, message, context } }
  }

  private navigateToUrl(args: Record<string, unknown>): ActionResult {
    const url = typeof args.url === 'string' ? args.url.trim() : ''
    if (!url) return this.error('validation', '必须提供 url')
    const openUrl = this.options.openUrlInNewTab || this.options.openUrlInSidebar
    if (!openUrl) {
      return this.error('execution', 'Page navigation is unavailable')
    }
    const sidebarOpened = !this.options.openUrlInNewTab && Boolean(this.options.openUrlInSidebar)
    openUrl(url)
    return {
      success: true,
      extracted_content: sidebarOpened
        ? `Opened ${url} and switched to sidebar mode.`
        : `Opened ${url} in a new tab.`,
      metadata: {
        url,
        sidebarOpened,
      },
    }
  }

  private searchWeb(args: Record<string, unknown>): ActionResult {
    const query = typeof args.query === 'string' ? args.query.trim() : ''
    if (!query) return this.error('validation', '必须提供 query')
    const openUrl = this.options.openUrlInNewTab || this.options.openUrlInSidebar
    if (!openUrl) {
      return this.error('execution', 'Web search is unavailable')
    }
    const searchUrl = this.buildSearchUrl(query)
    const sidebarOpened = !this.options.openUrlInNewTab && Boolean(this.options.openUrlInSidebar)
    openUrl(searchUrl)
    return {
      success: true,
      extracted_content: sidebarOpened
        ? `Searched the web for "${query}" and switched to sidebar mode.`
        : `Searched the web for "${query}" and opened the results in a new tab.`,
      metadata: {
        query,
        url: searchUrl,
        sidebarOpened,
      },
    }
  }

  private buildSearchUrl(query: string): string {
    const encoded = encodeURIComponent(query)
    const engine = this.tabManager.getBrowserSettings().searchEngine
    if (engine === 'baidu') return `https://www.baidu.com/s?wd=${encoded}`
    if (engine === 'bing') return `https://www.bing.com/search?q=${encoded}`
    return `https://www.google.com/search?q=${encoded}`
  }

  private async readPageTool(): Promise<ActionResult> {
    const page = await this.readPage()
    if (!page) return this.error('execution', '获取页面快照失败')
    const pageSummary = this.summarizePage(page)
    return {
      success: true,
      extracted_content: this.truncateText(page.content, 1800),
      metadata: {
        page: pageSummary,
        pageStats: {
          contentChars: page.content.length,
          elements: page.elements.length,
          frames: page.frames.length,
        },
      },
    }
  }

  private async capturePage(args: CapturePageToolArgs): Promise<ActionResult> {
    const tab = this.resolveToolTab()
    if (!tab) return this.error('execution', 'No active tab')

    const rect = this.dispatchers.buildCaptureRect(args)
    try {
      const image = await this.withTimeout(
        rect ? tab.view.webContents.capturePage(rect) : tab.view.webContents.capturePage(),
        15000,
        'capturePage timed out'
      )
      const size = image.getSize()
      const dataUrl = `data:image/png;base64,${image.toPNG().toString('base64')}`
      return {
        success: true,
        attachments: [dataUrl],
        metadata: {
          width: size.width,
          height: size.height,
          rect: rect ?? null,
        },
      }
    } catch (error) {
      return this.error('execution', toErrorMessage(error) || 'capturePage failed')
    }
  }

  private async withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
    let timeoutId: NodeJS.Timeout | null = null
    const timeoutPromise = new Promise<T>((_, reject) => {
      timeoutId = setTimeout(() => {
        reject(new Error(message))
      }, timeoutMs)
    })

    try {
      return await Promise.race([promise, timeoutPromise])
    } finally {
      if (timeoutId) clearTimeout(timeoutId)
    }
  }

  private async getPageInfo(_args: PageInfoToolArgs): Promise<ActionResult> {
    const tab = this.resolveToolTab()
    if (!tab) return this.error('execution', '没有可用的标签页')

    try {
      const info = await tab.view.webContents.executeJavaScript(
        `(() => {
          const count = (sel) => document.querySelectorAll(sel).length;
          const getMeta = (name) => {
            const el = document.querySelector('meta[name="' + name + '"]');
            return el ? el.getAttribute('content') || '' : '';
          };
          const getOg = (prop) => {
            const el = document.querySelector('meta[property="' + prop + '"]');
            return el ? el.getAttribute('content') || '' : '';
          };
          const perf = performance.timing || {};
          const now = Date.now();
          const domReady = perf.domContentLoadedEventEnd ? Math.max(0, perf.domContentLoadedEventEnd - perf.navigationStart) : 0;
          const load = perf.loadEventEnd ? Math.max(0, perf.loadEventEnd - perf.navigationStart) : 0;
          return {
            url: location.href,
            title: document.title || '',
            viewport: {
              width: Math.round(window.innerWidth || 0),
              height: Math.round(window.innerHeight || 0),
              devicePixelRatio: window.devicePixelRatio || 1
            },
            elementCounts: {
              links: count('a'),
              buttons: count('button, input[type="button"], input[type="submit"], [role="button"]'),
              inputs: count('input, textarea, select'),
              images: count('img'),
              forms: count('form'),
              headings: count('h1, h2, h3, h4, h5, h6')
            },
            interactive: {
              clickableElements: count('a, button, [role="button"], [onclick], [tabindex]'),
              inputElements: count('input, textarea, select, [role="textbox"]')
            },
            metadata: {
              description: getMeta('description'),
              ogTitle: getOg('og:title'),
              ogImage: getOg('og:image'),
              twitterTitle: getMeta('twitter:title'),
              twitterImage: getMeta('twitter:image')
            },
            performance: {
              domContentLoadedTime: domReady,
              loadTime: load
            },
            scroll: {
              scrollX: Math.round(window.scrollX || 0),
              scrollY: Math.round(window.scrollY || 0),
              scrollHeight: Math.round(document.documentElement.scrollHeight || 0),
              isScrollable: (document.documentElement.scrollHeight || 0) > (window.innerHeight || 0)
            },
            language: {
              language: document.documentElement.lang || '',
              direction: document.documentElement.dir || ''
            },
            generatedAt: now
          };
        })()`
      )
      return {
        success: true,
        extracted_content: this.summarizePageInfoText(info),
        metadata: { pageInfo: this.summarizePageInfo(info) },
      }
    } catch (error: any) {
      return this.error('execution', error?.message || '获取页面信息失败')
    }
  }

  private getRuntimeContext(_args: RuntimeContextToolArgs): ActionResult {
    const now = new Date()
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    const offsetMinutes = -now.getTimezoneOffset()
    const browserSettings = this.tabManager.getBrowserSettings()
    const configuredLanguage = browserSettings.language
    const locale = Intl.DateTimeFormat().resolvedOptions().locale || 'en-US'
    const resolvedLanguage = configuredLanguage === 'system'
      ? (locale.toLowerCase().startsWith('zh') ? 'zh-CN' : locale)
      : configuredLanguage
    const activeTab = this.resolveToolTab()

    const runtimeContext = {
      currentTime: {
        iso: now.toISOString(),
        local: this.formatLocalDateTime(now, locale, timezone),
        timezone,
        offsetMinutes,
        unixMs: now.getTime(),
      },
      browserLanguage: {
        configured: configuredLanguage,
        resolved: resolvedLanguage,
        locale,
      },
      browserSettings: {
        searchEngine: browserSettings.searchEngine,
        theme: browserSettings.theme,
        askBeforeDownload: browserSettings.askBeforeDownload,
        sendDoNotTrack: browserSettings.sendDoNotTrack,
        blockThirdPartyCookies: browserSettings.blockThirdPartyCookies,
        bookmarksBarMode: browserSettings.bookmarksBarMode,
      },
      system: {
        platform: process.platform,
      },
      activeTab: activeTab
        ? {
            id: activeTab.id,
            title: activeTab.title,
            url: activeTab.url,
            loadingState: activeTab.loadingState,
            securityLevel: activeTab.securityLevel,
          }
        : null,
    }

    return {
      success: true,
      extracted_content: [
        `Current time: ${runtimeContext.currentTime.local} (${timezone})`,
        `Browser language: ${resolvedLanguage}${configuredLanguage === 'system' ? ` via system (${locale})` : ''}`,
        `Search engine: ${browserSettings.searchEngine}`,
        activeTab ? `Active tab: ${activeTab.title || activeTab.url}` : 'Active tab: none',
      ].join('\n'),
      metadata: { runtimeContext },
    }
  }

  private async evaluateScript(args: EvaluateToolArgs): Promise<ActionResult> {
    const tab = this.resolveToolTab()
    if (!tab) return this.error('execution', '没有可用的标签页')

    let script = typeof args?.script === 'string' ? args.script : ''
    if (!script.trim()) {
      return this.error('validation', '必须提供脚本内容')
    }

    const wrapped = this.wrapScript(script)
    try {
      const result = await tab.view.webContents.executeJavaScript(wrapped)
      return {
        success: true,
        extracted_content: this.summarizeResultText(result),
        metadata: { result: this.summarizeStructuredValue(result) },
      }
    } catch (error: any) {
      return this.error('execution', error?.message || '脚本执行失败')
    }
  }

  private wrapScript(script: string): string {
    const trimmed = script.trim()
    const looksLikeFunction =
      trimmed.startsWith('(') ||
      trimmed.startsWith('function') ||
      trimmed.startsWith('async') ||
      trimmed.includes('=>')
    if (looksLikeFunction) return trimmed
    return `(() => { ${script} })()`
  }

  private formatLocalDateTime(date: Date, locale: string, timezone: string): string {
    try {
      return new Intl.DateTimeFormat(locale, {
        dateStyle: 'full',
        timeStyle: 'long',
        timeZone: timezone,
      }).format(date)
    } catch {
      return date.toLocaleString()
    }
  }

  private safeSerialize(value: unknown): string {
    try {
      if (typeof value === 'string') return value
      return JSON.stringify(value)
    } catch {
      return String(value)
    }
  }

  private parseElementId(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim()) {
      const trimmed = value.trim()
      const refMatch = trimmed.match(/^@?e(\d+)$/i)
      if (refMatch) {
        const parsedRef = Number(refMatch[1])
        return Number.isFinite(parsedRef) ? parsedRef : null
      }
      const parsed = Number(trimmed)
      return Number.isFinite(parsed) ? parsed : null
    }
    return null
  }

  private resolveFrame(tab: ReturnType<TabManager['getActiveTab']>, frameId?: number) {
    if (!tab) return null
    const webContents = tab.view.webContents
    if (!frameId) return webContents.mainFrame
    return webContents.mainFrame.framesInSubtree.find((frame) => frame.frameTreeNodeId === frameId) ?? null
  }

  private async dragElement(args: BrowserDragToolArgs): Promise<ActionResult> {
    const tab = this.resolveToolTab()
    if (!tab) return this.error('execution', '没有可用的标签页')
    const fromId = this.parseElementId(args?.fromId)
    const toId = this.parseElementId(args?.toId)
    if (!fromId || !toId) {
      return this.error('validation', '拖拽需要提供起点和终点元素 id')
    }
    const frameId = typeof args?.frameId === 'number' ? args.frameId : undefined
    const frame = this.resolveFrame(tab, frameId)
    if (!frame) return this.error('validation', '目标 frame 不存在', { frameId })
    const steps = typeof args?.steps === 'number' && args.steps > 0 ? Math.min(50, Math.floor(args.steps)) : 12
    const holdMs = typeof args?.holdMs === 'number' && args.holdMs >= 0 ? Math.floor(args.holdMs) : 120
    const script = `
      (async () => {
        const from = document.querySelector('[data-bret-id="${fromId}"]');
        const to = document.querySelector('[data-bret-id="${toId}"]');
        if (!from || !to) throw new Error('BretError:not_found:元素不存在');
        from.scrollIntoView({ block: 'center', inline: 'center' });
        to.scrollIntoView({ block: 'center', inline: 'center' });
        const fromRect = from.getBoundingClientRect();
        const toRect = to.getBoundingClientRect();
        const startX = fromRect.left + fromRect.width / 2;
        const startY = fromRect.top + fromRect.height / 2;
        const endX = toRect.left + toRect.width / 2;
        const endY = toRect.top + toRect.height / 2;
        const eventOpts = (x, y) => ({ bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, buttons: 1 });
        const dispatch = (type, x, y) => document.elementFromPoint(x, y)?.dispatchEvent(new MouseEvent(type, eventOpts(x, y)));
        dispatch('mousemove', startX, startY);
        dispatch('mousedown', startX, startY);
        await new Promise(r => setTimeout(r, ${holdMs}));
        for (let i = 1; i <= ${steps}; i += 1) {
          const x = startX + (endX - startX) * (i / ${steps});
          const y = startY + (endY - startY) * (i / ${steps});
          dispatch('mousemove', x, y);
          await new Promise(r => setTimeout(r, 16));
        }
        dispatch('mouseup', endX, endY);
        return { from: { x: startX, y: startY }, to: { x: endX, y: endY } };
      })();
    `
    try {
      const result = await frame.executeJavaScript(script)
      return {
        success: true,
        extracted_content: this.summarizeResultText(result),
        metadata: { drag: this.summarizeStructuredValue(result) },
      }
    } catch (error: any) {
      return this.error('execution', error?.message || '拖拽失败')
    }
  }

  private async fileUpload(args: BrowserFileUploadToolArgs): Promise<ActionResult> {
    const tab = this.resolveToolTab()
    if (!tab) return this.error('execution', '没有可用的标签页')
    const id = this.parseElementId(args?.id)
    if (!id) return this.error('validation', '必须提供文件输入框的元素 id')
    const filePaths = Array.isArray(args?.filePaths) ? args.filePaths.map((item: any) => String(item)) : []
    if (!filePaths.length) return this.error('validation', '必须提供文件路径数组 filePaths')
    const frameId = typeof args?.frameId === 'number' ? args.frameId : undefined
    if (frameId && frameId !== tab.view.webContents.mainFrame.frameTreeNodeId) {
      return this.error('validation', '暂不支持 iframe 文件上传', { frameId })
    }
    const debuggerClient = tab.view.webContents.debugger
    const shouldDetach = !debuggerClient.isAttached()
    try {
      if (shouldDetach) debuggerClient.attach('1.3')
      const root = await debuggerClient.sendCommand('DOM.getDocument', { depth: 1, pierce: true })
      const query = await debuggerClient.sendCommand('DOM.querySelector', {
        nodeId: root.root.nodeId,
        selector: `[data-bret-id="${id}"]`,
      })
      if (!query.nodeId) {
        return this.error('not_found', '未找到文件输入框')
      }
      await debuggerClient.sendCommand('DOM.setFileInputFiles', {
        nodeId: query.nodeId,
        files: filePaths,
      })
      return { success: true, metadata: { id, files: filePaths } }
    } catch (error: any) {
      return this.error('execution', error?.message || '文件上传失败')
    } finally {
      if (shouldDetach && debuggerClient.isAttached()) {
        try {
          debuggerClient.detach()
        } catch {
          // ignore
        }
      }
    }
  }

  private async fillForm(args: BrowserFillFormToolArgs): Promise<ActionResult> {
    const fields = Array.isArray(args?.fields) ? args.fields : []
    if (!fields.length) return this.error('validation', '必须提供 fields 数组')
    const results: Array<{ id: number; action: string; success: boolean; error?: string }> = []
    for (const field of fields) {
      const id = this.parseElementId(field?.id)
      if (!id) {
        return this.error('validation', '表单字段缺少元素 id')
      }
      const action = field?.action === 'select' ? 'select' : 'input'
      const value = field?.value ?? ''
      const label = field?.label
      const res = await this.dispatchers.dispatchElementAction({
        action,
        id,
        value,
        label,
        clear: field?.clear,
        frameId: field?.frameId,
      })
      results.push({ id, action, success: res.success, error: res.error?.message })
      if (!res.success) {
        return {
          ...res,
          metadata: { ...(res.metadata || {}), results },
        }
      }
    }
    return {
      success: true,
      extracted_content: `表单填写完成：${results.length} 个字段全部成功。`,
      metadata: {
        results,
        successCount: results.filter((item) => item.success).length,
        failureCount: results.filter((item) => !item.success).length,
      },
    }
  }

  private async extractData(args: BrowserExtractToolArgs): Promise<ActionResult> {
    const script = typeof args?.script === 'string' ? args.script : ''
    if (script) {
      return this.evaluateScript({ script })
    }
    const id = this.parseElementId(args?.id)
    if (!id) return this.error('validation', '必须提供元素 id 或 script')
    const tab = this.resolveToolTab()
    if (!tab) return this.error('execution', '没有可用的标签页')
    const frameId = typeof args?.frameId === 'number' ? args.frameId : undefined
    const frame = this.resolveFrame(tab, frameId)
    if (!frame) return this.error('validation', '目标 frame 不存在', { frameId })
    const scriptText = `
      (function() {
        const el = document.querySelector('[data-bret-id="${id}"]');
        if (!el) throw new Error('BretError:not_found:元素不存在');
        const rect = el.getBoundingClientRect();
        return {
          text: (el.textContent || '').trim(),
          value: el.value || '',
          href: el.href || '',
          title: el.title || '',
          rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
        };
      })();
    `
    try {
      const result = await frame.executeJavaScript(scriptText)
      return {
        success: true,
        extracted_content: this.summarizeResultText(result),
        metadata: { result: this.summarizeStructuredValue(result) },
      }
    } catch (error: any) {
      return this.error('execution', error?.message || '数据提取失败')
    }
  }

  private async waitForElement(args: BrowserWaitForToolArgs): Promise<ActionResult> {
    const tab = this.resolveToolTab()
    if (!tab) return this.error('execution', '没有可用的标签页')
    const id = this.parseElementId(args?.id)
    const text = typeof args?.text === 'string' ? args.text : ''
    if (!id && !text) {
      return this.error('validation', '必须提供元素 id 或 text')
    }
    const frameId = typeof args?.frameId === 'number' ? args.frameId : undefined
    const frame = this.resolveFrame(tab, frameId)
    if (!frame) return this.error('validation', '目标 frame 不存在', { frameId })
    const timeoutMs = typeof args?.timeoutMs === 'number' && args.timeoutMs > 0 ? Math.floor(args.timeoutMs) : 10000
    const intervalMs = typeof args?.intervalMs === 'number' && args.intervalMs > 0 ? Math.floor(args.intervalMs) : 500
    const start = Date.now()
    while (Date.now() - start < timeoutMs) {
      const found = await frame.executeJavaScript(
        id
          ? `document.querySelector('[data-bret-id="${id}"]') !== null`
          : `document.body && document.body.innerText && document.body.innerText.includes(${JSON.stringify(text)})`
      )
      if (found) {
        return { success: true, metadata: { id: id ?? null, text: text || null, waitedMs: Date.now() - start } }
      }
      await new Promise((resolve) => setTimeout(resolve, intervalMs))
    }
    return this.error('timeout', '等待超时')
  }

  private async resizeWindow(args: BrowserResizeToolArgs): Promise<ActionResult> {
    const width = typeof args?.width === 'number' ? args.width : null
    const height = typeof args?.height === 'number' ? args.height : null
    if (!width || !height) return this.error('validation', '必须提供 width 与 height')
    this.tabManager.resizeWindow(width, height)
    return { success: true, metadata: { width, height } }
  }

  private async closeActiveTab(): Promise<ActionResult> {
    const tab = this.resolveToolTab()
    if (!tab) return this.error('execution', '没有可用的标签页')
    this.tabManager.closeTab(tab.id)
    return { success: true, metadata: { tabId: tab.id } }
  }

  private async handleDialog(args: BrowserHandleDialogToolArgs): Promise<ActionResult> {
    const tab = this.resolveToolTab()
    if (!tab) return this.error('execution', '没有可用的标签页')
    const action = args?.action === 'dismiss' ? 'dismiss' : 'accept'
    const promptText = typeof args?.promptText === 'string' ? args.promptText : ''
    const script = `
      (function() {
        window.__bretDialogHandler = { action: ${JSON.stringify(action)}, promptText: ${JSON.stringify(promptText)} };
        if (!window.__bretDialogPatched) {
          window.__bretDialogPatched = true;
          const nativeAlert = window.alert;
          const nativeConfirm = window.confirm;
          const nativePrompt = window.prompt;
          window.alert = function(message) {
            return undefined;
          };
          window.confirm = function(message) {
            return window.__bretDialogHandler?.action !== 'dismiss';
          };
          window.prompt = function(message, defaultValue) {
            if (window.__bretDialogHandler?.action === 'dismiss') return null;
            const text = window.__bretDialogHandler?.promptText;
            if (typeof text === 'string' && text.length) return text;
            return typeof defaultValue === 'string' ? defaultValue : '';
          };
          window.__bretDialogNative = { nativeAlert, nativeConfirm, nativePrompt };
        }
        return true;
      })();
    `
    try {
      await tab.view.webContents.executeJavaScript(script)
      return { success: true, metadata: { action } }
    } catch (error: any) {
      return this.error('execution', error?.message || '对话框处理失败')
    }
  }

  private async getConsoleMessages(args: BrowserConsoleMessagesToolArgs): Promise<ActionResult> {
    const limit = typeof args?.limit === 'number' && args.limit > 0 ? Math.floor(args.limit) : 50
    const messages = this.tabManager.getConsoleMessages(undefined, limit)
    const compactMessages = messages.map((message: any) => ({
      level: message?.level,
      message: this.truncateText(String(message?.message || ''), 240),
      source: typeof message?.source === 'string' ? message.source : undefined,
      timestamp: message?.timestamp,
    }))
    return {
      success: true,
      extracted_content: `读取到 ${compactMessages.length} 条控制台消息。`,
      metadata: { messages: compactMessages, totalCount: compactMessages.length },
    }
  }

  private async getNetworkRequests(args: BrowserNetworkRequestsToolArgs): Promise<ActionResult> {
    const limit = typeof args?.limit === 'number' && args.limit > 0 ? Math.floor(args.limit) : 50
    const requests = this.tabManager.getNetworkRequests(undefined, limit)
    const compactRequests = requests.map((request: any) => ({
      method: typeof request?.method === 'string' ? request.method : undefined,
      url: this.truncateText(String(request?.url || ''), 240),
      status: request?.status,
      resourceType: typeof request?.resourceType === 'string' ? request.resourceType : undefined,
    }))
    return {
      success: true,
      extracted_content: `读取到 ${compactRequests.length} 条网络请求。`,
      metadata: { requests: compactRequests, totalCount: compactRequests.length },
    }
  }

  private async getDownloadRecords(args: BrowserDownloadRecordsToolArgs): Promise<ActionResult> {
    const limit = typeof args?.limit === 'number' && args.limit > 0 ? Math.floor(args.limit) : 50
    const records = this.tabManager.getDownloadRecords(limit)
    const compactRecords = records.map((record: any) => ({
      filename: typeof record?.filename === 'string' ? record.filename : undefined,
      status: typeof record?.status === 'string' ? record.status : undefined,
      receivedBytes: record?.receivedBytes,
      url: this.truncateText(String(record?.url || ''), 240),
    }))
    return {
      success: true,
      extracted_content: `读取到 ${compactRecords.length} 条下载记录。`,
      metadata: { records: compactRecords, totalCount: compactRecords.length },
    }
  }

  private summarizePage(page: ReadPageResult) {
    return {
      url: page.url,
      title: page.title,
      contentPreview: this.truncateText(page.content, 1200),
      elementCount: page.elements.length,
      frameCount: page.frames.length,
      topElements: page.elements.slice(0, 12).map((element) => ({
        id: element.id,
        role: element.role,
        name: this.truncateText(element.name, 80),
        ref: element.ref,
      })),
      viewport: page.viewport,
      scroll: page.scroll,
    }
  }

  private summarizePageInfo(info: any) {
    if (!info || typeof info !== 'object') return info
    return {
      url: info.url,
      title: info.title,
      viewport: info.viewport,
      elementCounts: info.elementCounts,
      interactive: info.interactive,
      performance: info.performance,
      scroll: info.scroll,
      language: info.language,
    }
  }

  private summarizePageInfoText(info: any): string {
    if (!info || typeof info !== 'object') return '已读取页面信息。'
    const title = typeof info.title === 'string' && info.title ? info.title : '当前页面'
    const viewport = info.viewport && typeof info.viewport === 'object'
      ? `${info.viewport.width || 0}x${info.viewport.height || 0}`
      : 'unknown'
    const links = info.elementCounts?.links ?? 0
    const forms = info.elementCounts?.forms ?? 0
    const scrollable = info.scroll?.isScrollable ? 'yes' : 'no'
    return `${title}，viewport ${viewport}，links=${links}，forms=${forms}，scrollable=${scrollable}。`
  }

  private summarizeResultText(value: unknown): string {
    if (typeof value === 'string') {
      return this.truncateText(value, 600)
    }
    const summarized = this.summarizeStructuredValue(value)
    return this.truncateText(this.safeSerialize(summarized), 600)
  }

  private summarizeStructuredValue(value: unknown, depth = 0): unknown {
    if (typeof value === 'string') {
      return this.truncateText(value, 240)
    }
    if (value === null || value === undefined) return value
    if (typeof value !== 'object') return value
    if (depth >= 3) return '[truncated]'
    if (Array.isArray(value)) {
      return value.slice(0, 12).map((item) => this.summarizeStructuredValue(item, depth + 1))
    }
    const normalized: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value as Record<string, unknown>).slice(0, 20)) {
      if (entry === undefined) continue
      normalized[key] = this.summarizeStructuredValue(entry, depth + 1)
    }
    return normalized
  }

  private truncateText(value: string, maxLength: number): string {
    const text = String(value || '')
    if (text.length <= maxLength) return text
    return `${text.slice(0, maxLength)}… [truncated ${text.length - maxLength} chars]`
  }
}
