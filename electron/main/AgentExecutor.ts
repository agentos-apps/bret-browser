import { TabManager } from './TabManager'
import { app } from 'electron'
import { promises as fs } from 'fs'
import path from 'path'
import { spawn } from 'child_process'
import {
  AgentEventBus,
  CrashWatchdog,
  DefaultActionWatchdog,
  SecurityWatchdog,
  ToolDispatchers,
  type ActionErrorType,
  type ActionResult,
  type ReadPageResult,
} from './agent-runtime'
import { readPageFromTab } from './agent-runtime/readPage'
import { RefStore } from './agent-runtime/refStore'
import { ScriptLibrary } from './agent-runtime/scriptLibrary'

export class AgentExecutor {
  private eventBus: AgentEventBus
  private dispatchers: ToolDispatchers
  private refStore: RefStore
  private scriptLibrary: ScriptLibrary

  constructor(private tabManager: TabManager) {
    this.refStore = new RefStore()
    this.scriptLibrary = new ScriptLibrary()
    this.eventBus = new AgentEventBus(
      { tabManager, refStore: this.refStore },
      [new CrashWatchdog(), new SecurityWatchdog(), new DefaultActionWatchdog()]
    )
    this.dispatchers = new ToolDispatchers(this.eventBus)
  }

  async readPage(): Promise<ReadPageResult | null> {
    const tab = this.tabManager.getActiveTab()
    if (!tab) return null
    return readPageFromTab(tab, {}, this.refStore)
  }

  async executeAction(action: { type: 'click' | 'input'; id?: number; selector?: string; value?: string; frameId?: number }): Promise<ActionResult> {
    if (action.selector) {
      return { success: false, error: { type: 'policy', message: 'Selector-based actions are not allowed' } }
    }
    if (!action.id) {
      return { success: false, error: { type: 'validation', message: 'Action requires id' } }
    }

    return this.eventBus.dispatch({
      type: 'element',
      payload: {
        action: action.type,
        id: action.id,
        value: action.value,
        frameId: action.frameId,
      },
    })
  }

  async executeTool(toolCall: { name: string; args?: any }): Promise<ActionResult> {
    if (!toolCall?.name) {
      return this.error('validation', 'Tool name is required')
    }

    const normalized = this.normalizeBrowserAlias(toolCall)
    const toolName = normalized?.name || toolCall.name
    // 解包 LiteAgent SDK 按 OpenTool 规范传入的 args.args 嵌套
    const rawArgs = normalized?.args || toolCall.args || {}
    const args = (rawArgs.args && typeof rawArgs.args === 'object' && !Array.isArray(rawArgs.args))
      ? rawArgs.args
      : rawArgs

    if (toolName === 'readPage') {
      return this.readPageTool()
    }
    if (toolName === 'elementAction') {
      return this.dispatchers.dispatchElementAction(args)
    }
    if (toolName === 'navigate') {
      return this.dispatchers.dispatchNavigate(args)
    }
    if (toolName === 'tabsManage') {
      return this.dispatchers.dispatchTabs(args)
    }
    if (toolName === 'keyboard') {
      return this.dispatchers.dispatchKeyboard(args)
    }
    if (toolName === 'pageAction') {
      return this.dispatchers.dispatchPage(args)
    }
    if (toolName === 'visualAction') {
      return this.dispatchers.dispatchVisual(args)
    }
    if (toolName === 'clickElement') {
      return this.dispatchers.dispatchElementAction({ action: 'click', id: args.id, frameId: args.frameId })
    }
    if (toolName === 'inputElement') {
      return this.dispatchers.dispatchElementAction({ action: 'input', id: args.id, value: args.value, frameId: args.frameId })
    }
    if (toolName === 'capturePage') {
      return this.capturePage(args)
    }
    if (toolName === 'pageInfo') {
      return this.getPageInfo(args)
    }
    if (toolName === 'evaluate') {
      return this.evaluateScript(args)
    }
    if (toolName === 'scriptList') {
      return this.listScripts()
    }
    if (toolName === 'scriptGet') {
      return this.getScript(args)
    }
    if (toolName === 'scriptUpsert') {
      return this.upsertScript(args)
    }
    if (toolName === 'scriptDelete') {
      return this.deleteScript(args)
    }
    if (toolName === 'scriptImport') {
      return this.importScript(args)
    }
    if (toolName === 'browser_drag') {
      return this.dragElement(args)
    }
    if (toolName === 'browser_file_upload') {
      return this.fileUpload(args)
    }
    if (toolName === 'browser_fill_form') {
      return this.fillForm(args)
    }
    if (toolName === 'browser_extract') {
      return this.extractData(args)
    }
    if (toolName === 'browser_wait_for') {
      return this.waitForElement(args)
    }
    if (toolName === 'browser_resize') {
      return this.resizeWindow(args)
    }
    if (toolName === 'browser_close') {
      return this.closeActiveTab()
    }
    if (toolName === 'browser_handle_dialog') {
      return this.handleDialog(args)
    }
    if (toolName === 'browser_console_messages') {
      return this.getConsoleMessages(args)
    }
    if (toolName === 'browser_network_requests') {
      return this.getNetworkRequests(args)
    }
    if (toolName === 'fileops') {
      return this.runFileOps(args)
    }
    if (toolName === 'bark') {
      return this.sendBark(args)
    }
    if (toolName === 'git') {
      return this.runGit(args)
    }
    if (toolName === 'pyexec') {
      return this.runPython(args)
    }
    if (toolName === 'webfetch') {
      return this.runWebFetch(args)
    }

    return this.error('policy', `Unsupported tool: ${toolName}`)
  }

  private error(type: ActionErrorType, message: string, context?: Record<string, unknown>): ActionResult {
    return { success: false, error: { type, message, context } }
  }

  private async readPageTool(): Promise<ActionResult> {
    const page = await this.readPage()
    if (!page) return this.error('execution', '获取页面快照失败')
    return {
      success: true,
      extracted_content: page.content,
      metadata: {
        page,
        pageStats: {
          contentChars: page.content.length,
          elements: page.elements.length,
        },
      },
    }
  }

  private async capturePage(args: any): Promise<ActionResult> {
    const tab = this.tabManager.getActiveTab()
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
    } catch (error: any) {
      return this.error('execution', error?.message || 'capturePage failed')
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

  private async getPageInfo(_args: any): Promise<ActionResult> {
    const tab = this.tabManager.getActiveTab()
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
      return { success: true, extracted_content: this.safeSerialize(info), metadata: { pageInfo: info } }
    } catch (error: any) {
      return this.error('execution', error?.message || '获取页面信息失败')
    }
  }

  private async evaluateScript(args: any): Promise<ActionResult> {
    const tab = this.tabManager.getActiveTab()
    if (!tab) return this.error('execution', '没有可用的标签页')

    const scriptId = typeof args?.scriptId === 'string' ? args.scriptId : ''
    let script = typeof args?.script === 'string' ? args.script : ''
    if (scriptId) {
      const preset = await this.scriptLibrary.get(scriptId)
      if (!preset) {
        return this.error('validation', '脚本不存在', { scriptId })
      }
      script = preset.script
    }
    if (!script.trim()) {
      return this.error('validation', '必须提供脚本内容')
    }

    const wrapped = this.wrapScript(script)
    try {
      const result = await tab.view.webContents.executeJavaScript(wrapped)
      const serialized = this.safeSerialize(result)
      return {
        success: true,
        extracted_content: serialized,
        metadata: { result },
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

  private safeSerialize(value: unknown): string {
    try {
      if (typeof value === 'string') return value
      return JSON.stringify(value)
    } catch {
      return String(value)
    }
  }

  private async listScripts(): Promise<ActionResult> {
    try {
      const scripts = await this.scriptLibrary.list()
      const summary = scripts.map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
        tags: item.tags || [],
        source: item.source,
        updatedAt: item.updatedAt,
      }))
      return { success: true, extracted_content: this.safeSerialize(summary), metadata: { scripts: summary } }
    } catch (error: any) {
      return this.error('execution', error?.message || '获取脚本库失败')
    }
  }

  private async getScript(args: any): Promise<ActionResult> {
    const id = typeof args?.id === 'string' ? args.id : ''
    if (!id) return this.error('validation', '必须提供脚本 id')
    const script = await this.scriptLibrary.get(id)
    if (!script) return this.error('validation', '脚本不存在', { id })
    return { success: true, extracted_content: this.safeSerialize(script), metadata: { script } }
  }

  private async upsertScript(args: any): Promise<ActionResult> {
    const name = typeof args?.name === 'string' ? args.name.trim() : ''
    const script = typeof args?.script === 'string' ? args.script : ''
    if (!name) return this.error('validation', '必须提供脚本名称')
    if (!script.trim()) return this.error('validation', '必须提供脚本内容')
    const tags = Array.isArray(args?.tags) ? args.tags.map((tag: any) => String(tag)) : []
    const result = await this.scriptLibrary.upsert({
      id: typeof args?.id === 'string' ? args.id : undefined,
      name,
      description: typeof args?.description === 'string' ? args.description : undefined,
      script,
      tags,
      source: 'local',
    })
    return { success: true, extracted_content: this.safeSerialize(result), metadata: { script: result } }
  }

  private async deleteScript(args: any): Promise<ActionResult> {
    const id = typeof args?.id === 'string' ? args.id : ''
    if (!id) return this.error('validation', '必须提供脚本 id')
    const removed = await this.scriptLibrary.remove(id)
    if (!removed) return this.error('validation', '脚本不存在', { id })
    return { success: true, metadata: { id } }
  }

  private async importScript(args: any): Promise<ActionResult> {
    const filePath = typeof args?.path === 'string' ? args.path : ''
    if (!filePath) return this.error('validation', '必须提供脚本文件路径')
    try {
      const imported = await this.scriptLibrary.importFromFile(filePath, typeof args?.name === 'string' ? args.name : undefined)
      return { success: true, extracted_content: this.safeSerialize(imported), metadata: { scripts: imported } }
    } catch (error: any) {
      return this.error('execution', error?.message || '导入脚本失败')
    }
  }

  private normalizeBrowserAlias(toolCall: { name: string; args?: any }): { name: string; args: any } | null {
    const args = toolCall.args || {}
    const id = args.id ?? args.identifier
    if (toolCall.name === 'browser_click') {
      return { name: 'elementAction', args: { action: 'click', id, frameId: args.frameId } }
    }
    if (toolCall.name === 'browser_type') {
      return { name: 'elementAction', args: { action: 'input', id, value: args.text ?? args.value, clear: args.clear, frameId: args.frameId } }
    }
    if (toolCall.name === 'browser_select' || toolCall.name === 'browser_select_option') {
      return { name: 'elementAction', args: { action: 'select', id, value: args.value, label: args.label, frameId: args.frameId } }
    }
    if (toolCall.name === 'browser_navigate') {
      return { name: 'navigate', args: { action: 'to', url: args.url ?? args.href, newTab: args.newTab } }
    }
    if (toolCall.name === 'browser_navigate_back') {
      return { name: 'navigate', args: { action: 'back' } }
    }
    if (toolCall.name === 'browser_navigate_forward') {
      return { name: 'navigate', args: { action: 'forward' } }
    }
    if (toolCall.name === 'browser_scroll') {
      return { name: 'pageAction', args: { action: 'scroll', direction: args.direction, amount: args.amount, x: args.x, y: args.y } }
    }
    if (toolCall.name === 'browser_press_key') {
      return { name: 'keyboard', args: { action: 'press', key: args.key, modifiers: args.modifiers } }
    }
    if (toolCall.name === 'browser_tabs') {
      return { name: 'tabsManage', args: { action: args.action, id: args.id, url: args.url } }
    }
    if (toolCall.name === 'browser_take_screenshot') {
      return { name: 'capturePage', args: { rect: args.rect } }
    }
    if (toolCall.name === 'browser_get_page_info') {
      return { name: 'pageInfo', args: {} }
    }
    if (toolCall.name === 'browser_evaluate') {
      return { name: 'evaluate', args: { script: args.script, scriptId: args.scriptId } }
    }
    if (toolCall.name === 'browser_snapshot') {
      return { name: 'readPage', args: {} }
    }
    return null
  }

  private parseElementId(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim()) {
      const trimmed = value.trim()
      const refMatch = trimmed.match(/^@?e(\\d+)$/i)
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

  private async dragElement(args: any): Promise<ActionResult> {
    const tab = this.tabManager.getActiveTab()
    if (!tab) return this.error('execution', '没有可用的标签页')
    const fromId = this.parseElementId(args?.fromId ?? args?.from_id ?? args?.fromIdentifier)
    const toId = this.parseElementId(args?.toId ?? args?.to_id ?? args?.toIdentifier)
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
      return { success: true, extracted_content: this.safeSerialize(result), metadata: { drag: result } }
    } catch (error: any) {
      return this.error('execution', error?.message || '拖拽失败')
    }
  }

  private async fileUpload(args: any): Promise<ActionResult> {
    const tab = this.tabManager.getActiveTab()
    if (!tab) return this.error('execution', '没有可用的标签页')
    const id = this.parseElementId(args?.id ?? args?.identifier)
    if (!id) return this.error('validation', '必须提供文件输入框的元素 id')
    const filePaths = Array.isArray(args?.file_paths) ? args.file_paths.map((item: any) => String(item)) : []
    if (!filePaths.length) return this.error('validation', '必须提供文件路径数组 file_paths')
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

  private async fillForm(args: any): Promise<ActionResult> {
    const fields = Array.isArray(args?.fields) ? args.fields : []
    if (!fields.length) return this.error('validation', '必须提供 fields 数组')
    const results: Array<{ id: number; action: string; success: boolean; error?: string }> = []
    for (const field of fields) {
      const id = this.parseElementId(field?.id ?? field?.identifier)
      if (!id) {
        return this.error('validation', '表单字段缺少元素 id')
      }
      const action = field?.action === 'select' ? 'select' : 'input'
      const value = field?.value ?? field?.text ?? ''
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
    return { success: true, extracted_content: this.safeSerialize(results), metadata: { results } }
  }

  private async extractData(args: any): Promise<ActionResult> {
    const script = typeof args?.script === 'string' ? args.script : ''
    if (script) {
      return this.evaluateScript({ script })
    }
    const id = this.parseElementId(args?.id ?? args?.identifier)
    if (!id) return this.error('validation', '必须提供元素 id 或 script')
    const tab = this.tabManager.getActiveTab()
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
      return { success: true, extracted_content: this.safeSerialize(result), metadata: { result } }
    } catch (error: any) {
      return this.error('execution', error?.message || '数据提取失败')
    }
  }

  private async waitForElement(args: any): Promise<ActionResult> {
    const tab = this.tabManager.getActiveTab()
    if (!tab) return this.error('execution', '没有可用的标签页')
    const id = this.parseElementId(args?.id ?? args?.identifier)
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

  private async resizeWindow(args: any): Promise<ActionResult> {
    const width = typeof args?.width === 'number' ? args.width : null
    const height = typeof args?.height === 'number' ? args.height : null
    if (!width || !height) return this.error('validation', '必须提供 width 与 height')
    this.tabManager.resizeWindow(width, height)
    return { success: true, metadata: { width, height } }
  }

  private async closeActiveTab(): Promise<ActionResult> {
    const tab = this.tabManager.getActiveTab()
    if (!tab) return this.error('execution', '没有可用的标签页')
    this.tabManager.closeTab(tab.id)
    return { success: true, metadata: { tabId: tab.id } }
  }

  private async handleDialog(args: any): Promise<ActionResult> {
    const tab = this.tabManager.getActiveTab()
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

  private async getConsoleMessages(args: any): Promise<ActionResult> {
    const limit = typeof args?.limit === 'number' && args.limit > 0 ? Math.floor(args.limit) : 50
    const messages = this.tabManager.getConsoleMessages(undefined, limit)
    return { success: true, extracted_content: this.safeSerialize(messages), metadata: { messages } }
  }

  private async getNetworkRequests(args: any): Promise<ActionResult> {
    const limit = typeof args?.limit === 'number' && args.limit > 0 ? Math.floor(args.limit) : 50
    const requests = this.tabManager.getNetworkRequests(undefined, limit)
    return { success: true, extracted_content: this.safeSerialize(requests), metadata: { requests } }
  }

  private resolveFileOpsRoot(root?: string): string {
    const base = root && root.trim() ? root.trim() : app.getPath('userData')
    return path.resolve(base)
  }

  private resolveFileOpsPath(inputPath: string, root?: string): string | null {
    const base = this.resolveFileOpsRoot(root)
    const resolved = path.resolve(base, inputPath)
    if (resolved === base || resolved.startsWith(base + path.sep)) return resolved
    return null
  }

  private async runFileOps(args: any): Promise<ActionResult> {
    const action = typeof args?.action === 'string' ? args.action : ''
    const targetPath = typeof args?.path === 'string' ? args.path : ''
    if (!action) return this.error('validation', '必须提供 action')
    if (!targetPath) return this.error('validation', '必须提供 path')
    const root = typeof args?.root === 'string' ? args.root : undefined
    const resolved = this.resolveFileOpsPath(targetPath, root)
    if (!resolved) return this.error('policy', '路径超出允许范围')
    try {
      if (action === 'read') {
        const content = await fs.readFile(resolved, 'utf-8')
        return { success: true, extracted_content: content, metadata: { path: resolved } }
      }
      if (action === 'write') {
        const content = typeof args?.content === 'string' ? args.content : ''
        const overwrite = args?.overwrite === true
        if (!content) return this.error('validation', '写入内容不能为空')
        const exists = await fs
          .stat(resolved)
          .then(() => true)
          .catch(() => false)
        if (exists && !overwrite) return this.error('validation', '文件已存在，请设置 overwrite=true')
        await fs.mkdir(path.dirname(resolved), { recursive: true })
        await fs.writeFile(resolved, content, 'utf-8')
        return { success: true, metadata: { path: resolved } }
      }
      if (action === 'list') {
        const entries = await fs.readdir(resolved, { withFileTypes: true })
        const list = entries.map((entry) => ({ name: entry.name, type: entry.isDirectory() ? 'dir' : 'file' }))
        return { success: true, extracted_content: this.safeSerialize(list), metadata: { path: resolved, list } }
      }
      if (action === 'delete') {
        await fs.rm(resolved, { recursive: true, force: true })
        return { success: true, metadata: { path: resolved } }
      }
      return this.error('validation', '不支持的 action')
    } catch (error: any) {
      return this.error('execution', error?.message || '文件操作失败')
    }
  }

  private async sendBark(args: any): Promise<ActionResult> {
    const key = typeof args?.key === 'string' ? args.key : ''
    const body = typeof args?.body === 'string' ? args.body : typeof args?.message === 'string' ? args.message : ''
    if (!key) return this.error('validation', '必须提供 bark key')
    if (!body) return this.error('validation', '必须提供推送内容')
    const title = typeof args?.title === 'string' ? args.title : ''
    const server = typeof args?.server === 'string' && args.server ? args.server : 'https://api.day.app'
    const url = new URL(server.replace(/\/$/, '') + '/' + encodeURIComponent(key) + '/' + encodeURIComponent(title) + '/' + encodeURIComponent(body))
    const extras = ['url', 'icon', 'group', 'sound', 'badge', 'category']
    for (const extra of extras) {
      const value = args?.[extra]
      if (typeof value === 'string' && value) {
        url.searchParams.set(extra, value)
      }
    }
    try {
      const response = await fetch(url.toString())
      const text = await response.text()
      if (!response.ok) {
        return this.error('execution', `Bark 推送失败（${response.status}）`, { url: url.toString(), body: text })
      }
      return {
        success: true,
        extracted_content: text,
        metadata: { status: response.status, url: url.toString() },
      }
    } catch (error: any) {
      return this.error('execution', error?.message || 'Bark 推送失败')
    }
  }

  private async runGit(args: any): Promise<ActionResult> {
    const command = typeof args?.command === 'string' ? args.command : ''
    if (!command) return this.error('validation', '必须提供 git command')
    const extraArgs = Array.isArray(args?.args) ? args.args.map((item: any) => String(item)) : []
    const cwd = typeof args?.cwd === 'string' && args.cwd ? args.cwd : process.cwd()
    const timeoutMs = typeof args?.timeoutMs === 'number' && args.timeoutMs > 0 ? Math.floor(args.timeoutMs) : 15000
    try {
      const result = await this.runProcess('git', [command, ...extraArgs], { cwd, timeoutMs })
      if (result.code !== 0) {
        return this.error('execution', result.stderr || 'git 执行失败', { stdout: result.stdout, stderr: result.stderr, code: result.code })
      }
      return {
        success: true,
        extracted_content: result.stdout || result.stderr || '',
        metadata: { stdout: result.stdout, stderr: result.stderr, code: result.code },
      }
    } catch (error: any) {
      return this.error('execution', error?.message || 'git 执行失败')
    }
  }

  private async runPython(args: any): Promise<ActionResult> {
    const code = typeof args?.code === 'string' ? args.code : ''
    if (!code) return this.error('validation', '必须提供 code')
    const version = typeof args?.version === 'string' && args.version ? args.version : 'python3'
    const timeoutMs = typeof args?.timeoutMs === 'number' && args.timeoutMs > 0 ? Math.floor(args.timeoutMs) : 15000
    try {
      const result = await this.runProcess(version, ['-c', code], { timeoutMs })
      if (result.code !== 0) {
        return this.error('execution', result.stderr || 'Python 执行失败', { stdout: result.stdout, stderr: result.stderr, code: result.code })
      }
      return {
        success: true,
        extracted_content: result.stdout || result.stderr || '',
        metadata: { stdout: result.stdout, stderr: result.stderr, code: result.code },
      }
    } catch (error: any) {
      return this.error('execution', error?.message || 'Python 执行失败')
    }
  }

  private async runWebFetch(args: any): Promise<ActionResult> {
    const url = typeof args?.url === 'string' ? args.url.trim() : ''
    if (!url) return this.error('validation', '必须提供 url')
    const format = typeof args?.format === 'string' ? args.format : 'markdown'
    if (format !== 'html' && format !== 'markdown') {
      return this.error('validation', 'format 必须为 html 或 markdown')
    }
    const timeoutMs = typeof args?.timeoutMs === 'number' && args.timeoutMs > 0 ? Math.floor(args.timeoutMs) : 15000
    const maxChars = typeof args?.maxChars === 'number' && args.maxChars > 0 ? Math.floor(args.maxChars) : 60000
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(url, { signal: controller.signal })
      const text = await response.text()
      if (!response.ok) {
        return this.error('execution', `网页抓取失败（${response.status}）`, { status: response.status, body: text })
      }
      const rawOutput = format === 'html' ? text : this.htmlToMarkdown(text)
      const truncated = maxChars > 0 && rawOutput.length > maxChars
      const output = truncated ? rawOutput.slice(0, maxChars) : rawOutput
      return {
        success: true,
        extracted_content: output,
        metadata: {
          status: response.status,
          format,
          chars: rawOutput.length,
          truncated,
          maxChars,
        },
      }
    } catch (error: any) {
      if (error?.name === 'AbortError') {
        return this.error('timeout', `网页抓取超时（${timeoutMs}ms）`)
      }
      return this.error('execution', error?.message || '网页抓取失败')
    } finally {
      clearTimeout(timer)
    }
  }

  private htmlToMarkdown(html: string): string {
    return html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n\n')
      .replace(/<\/h[1-6]>/gi, '\n\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  }

  private runProcess(command: string, args: string[], options: { cwd?: string; timeoutMs?: number } = {}): Promise<{ stdout: string; stderr: string; code: number }> {
    const timeoutMs = options.timeoutMs ?? 15000
    return new Promise((resolve, reject) => {
      const child = spawn(command, args, { cwd: options.cwd, shell: false })
      let stdout = ''
      let stderr = ''
      let timedOut = false
      const timer = setTimeout(() => {
        timedOut = true
        child.kill('SIGKILL')
      }, timeoutMs)
      child.stdout.on('data', (data) => {
        stdout += data.toString()
      })
      child.stderr.on('data', (data) => {
        stderr += data.toString()
      })
      child.on('error', (error) => {
        clearTimeout(timer)
        reject(error)
      })
      child.on('close', (code) => {
        clearTimeout(timer)
        if (timedOut) {
          reject(new Error('命令执行超时'))
          return
        }
        resolve({ stdout: stdout.trim(), stderr: stderr.trim(), code: code ?? 0 })
      })
    })
  }
}
