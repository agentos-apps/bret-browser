import type { ActionResult } from '../agent-runtime'
import type { BrowserScriptRunAction, BrowserScriptRunToolArgs, ToolCallName } from '../agent-runtime/toolTypes'

type RunTool = (toolName: ToolCallName, args: Record<string, unknown>) => Promise<ActionResult>

type ScriptRunOptions = {
  closeOnFinish: boolean
  stopOnError: boolean
  maxStepRetry: number
}

type ScriptStepResult = {
  success: boolean
  error?: string
  extractedValue?: unknown
  matchStrategy: string
  pageRevision: number
  retryCount: number
  meta?: Record<string, unknown>
}

type ResolvedElement = {
  id: number
  frameId?: number
  matchStrategy: string
  pageRevision: number
}

type SnapshotLite = {
  pageRevision: number
  elements: Array<{
    id?: number
    frameId?: number
    role?: string
    name?: string
  }>
}

export class ScriptRunner {
  constructor(private readonly runTool: RunTool) {}

  async run(args: BrowserScriptRunToolArgs): Promise<ActionResult> {
    const actions = Array.isArray(args?.actions) ? args.actions : []
    if (!actions.length) {
      return this.error('validation', 'actions 不能为空')
    }

    const scriptId = this.asString(args?.scriptId)
    const scriptName = this.asString(args?.scriptName)
    const startUrl = this.asString(args?.startUrl)
    const options = this.normalizeOptions(args?.options)
    const variables = this.normalizeVariables(args?.variables)

    if (startUrl) {
      const navigate = await this.runTool('browser_navigate', { action: 'to', url: startUrl, newTab: false })
      if (!navigate.success) {
        return this.error('execution', this.toolError(navigate, '起始页面导航失败'))
      }
    }

    const actionLogs: Array<Record<string, unknown>> = []
    const extractedData: Record<string, unknown> = {}
    const tabOrder: number[] = []
    const errors: string[] = []
    let successCount = 0
    let failedCount = 0

    const activeTabId = await this.getActiveTabId()
    if (activeTabId > 0) {
      tabOrder.push(activeTabId)
    }

    for (let index = 0; index < actions.length; index += 1) {
      const action = actions[index]
      const actionType = this.readActionType(action)
      const logItem: Record<string, unknown> = {
        index: index + 1,
        type: actionType,
        success: false,
        retry_count: 0,
        match_strategy: 'n/a',
        page_revision: 0,
      }

      const condition = this.readObject(action, 'condition')
      if (this.conditionEnabled(condition) && !this.evaluateCondition(condition, variables)) {
        logItem.success = true
        logItem.skipped = true
        logItem.match_strategy = 'condition_skip'
        actionLogs.push(logItem)
        continue
      }

      const stepResult = await this.executeAction(action, options.maxStepRetry, variables, tabOrder)
      logItem.success = stepResult.success
      logItem.retry_count = stepResult.retryCount
      logItem.match_strategy = stepResult.matchStrategy
      logItem.page_revision = stepResult.pageRevision
      if (stepResult.meta) {
        Object.assign(logItem, stepResult.meta)
      }

      if (!stepResult.success) {
        failedCount += 1
        logItem.error = stepResult.error || '步骤执行失败'
        errors.push(`步骤 ${index + 1} (${actionType}) 失败: ${String(logItem.error)}`)
        actionLogs.push(logItem)
        if (options.stopOnError) {
          break
        }
        continue
      }

      successCount += 1
      actionLogs.push(logItem)

      if (stepResult.extractedValue !== undefined) {
        const variableName = this.asString(this.readValue(action, 'variable_name', 'variableName')) || `${actionType}_${index + 1}`
        extractedData[variableName] = stepResult.extractedValue
        variables[variableName] = this.stringifyValue(stepResult.extractedValue)
      }

      if (actionType === 'open_tab') {
        const tabId = this.asNumber(logItem.tab_id)
        if (tabId > 0) {
          tabOrder.push(tabId)
        }
      }
    }

    extractedData.__action_logs = actionLogs
    const message = failedCount > 0 ? 'Script replay completed with partial failures' : 'Script replay completed'
    const metadata: Record<string, unknown> = {
      message,
      extracted_data: extractedData,
      stats: {
        total: actions.length,
        success: successCount,
        failed: failedCount,
      },
      script_id: scriptId,
      script_name: scriptName,
      errors,
    }

    if (options.closeOnFinish) {
      await this.runTool('browser_close', {})
    }

    if (successCount === 0 && failedCount > 0) {
      return {
        success: false,
        error: {
          type: 'execution',
          message: 'all operations failed',
        },
        extracted_content: 'all operations failed',
        metadata,
      }
    }

    return {
      success: true,
      extracted_content: message,
      metadata,
    }
  }

  private async executeAction(
    action: BrowserScriptRunAction,
    maxRetry: number,
    variables: Record<string, string>,
    tabOrder: number[]
  ): Promise<ScriptStepResult> {
    const actionType = this.readActionType(action)
    const retryable = this.isRetryableAction(actionType)
    const attempts = retryable ? Math.max(0, maxRetry) : 0
    let finalResult: ScriptStepResult = {
      success: false,
      error: '步骤执行失败',
      retryCount: attempts,
      matchStrategy: 'n/a',
      pageRevision: 0,
    }

    for (let attempt = 0; attempt <= attempts; attempt += 1) {
      const step = await this.executeActionOnce(action, variables, tabOrder)
      if (step.success) {
        step.retryCount = attempt
        return step
      }
      finalResult = { ...step, retryCount: attempt }
    }
    return finalResult
  }

  private async executeActionOnce(
    action: BrowserScriptRunAction,
    variables: Record<string, string>,
    tabOrder: number[]
  ): Promise<ScriptStepResult> {
    const type = this.readActionType(action)
    const fail = (message: string, matchStrategy = 'n/a', pageRevision = 0): ScriptStepResult => ({
      success: false,
      error: message,
      retryCount: 0,
      matchStrategy,
      pageRevision,
    })

    if (type === 'navigate') {
      const url = this.asString(this.readValue(action, 'url'))
      if (!url) return fail('navigate 缺少 URL')
      const result = await this.runTool('browser_navigate', { action: 'to', url, newTab: false })
      if (!result.success) return fail(this.toolError(result, 'navigate 执行失败'))
      return { success: true, retryCount: 0, matchStrategy: 'n/a', pageRevision: 0 }
    }

    if (type === 'wait' || type === 'sleep') {
      let ms = this.asNumber(this.readValue(action, 'duration'))
      const timestamp = this.asNumber(this.readValue(action, 'timestamp'))
      if (type === 'wait' && ms <= 0 && timestamp > 0 && timestamp < 600000) {
        ms = timestamp
      }
      if (ms <= 0) {
        ms = 1000
      }
      const result = await this.runTool('browser_page_action', { action: 'wait', ms })
      if (!result.success) return fail(this.toolError(result, 'wait 执行失败'))
      return { success: true, retryCount: 0, matchStrategy: 'n/a', pageRevision: 0 }
    }

    if (type === 'open_tab') {
      const url = this.asString(this.readValue(action, 'url'))
      if (!url) return fail('open_tab 缺少 URL')
      const result = await this.runTool('browser_tabs', { action: 'new', url })
      if (!result.success) return fail(this.toolError(result, 'open_tab 执行失败'))
      return {
        success: true,
        retryCount: 0,
        matchStrategy: 'n/a',
        pageRevision: 0,
        meta: { tab_id: this.asNumber(this.readPath(result.metadata, 'tabId')) || undefined },
      }
    }

    if (type === 'switch_active_tab') {
      const activeId = await this.getActiveTabId()
      if (activeId <= 0) return fail('当前没有可切换的活跃标签页')
      const result = await this.runTool('browser_tabs', { action: 'switch', id: activeId })
      if (!result.success) return fail(this.toolError(result, 'switch_active_tab 执行失败'))
      return {
        success: true,
        retryCount: 0,
        matchStrategy: 'n/a',
        pageRevision: 0,
        meta: { tab_id: activeId },
      }
    }

    if (type === 'switch_tab') {
      const rawValue = this.asString(this.readValue(action, 'value'))
      const tabId = await this.resolveSwitchTabId(rawValue, tabOrder)
      if (tabId <= 0) return fail(`switch_tab 参数无效: ${rawValue}`)
      const result = await this.runTool('browser_tabs', { action: 'switch', id: tabId })
      if (!result.success) return fail(this.toolError(result, 'switch_tab 执行失败'))
      return {
        success: true,
        retryCount: 0,
        matchStrategy: 'n/a',
        pageRevision: 0,
        meta: { tab_id: tabId },
      }
    }

    if (type === 'execute_js') {
      const jsCode = this.asString(this.readValue(action, 'js_code', 'jsCode'))
      if (!jsCode) return fail('execute_js 缺少 js_code')
      const result = await this.runTool('browser_evaluate', { script: jsCode })
      if (!result.success) return fail(this.toolError(result, 'execute_js 执行失败'))
      return {
        success: true,
        retryCount: 0,
        matchStrategy: 'n/a',
        pageRevision: 0,
        extractedValue: this.extractEvaluateResult(result),
      }
    }

    if (type === 'scroll') {
      const scrollX = this.asNumber(this.readValue(action, 'scroll_x', 'x'))
      const scrollY = this.asNumber(this.readValue(action, 'scroll_y', 'y'))
      const script = `(() => { window.scrollTo(${scrollX || 0}, ${scrollY || 0}); return true; })()`
      const result = await this.runTool('browser_evaluate', { script })
      if (!result.success) return fail(this.toolError(result, 'scroll 执行失败'))
      return { success: true, retryCount: 0, matchStrategy: 'n/a', pageRevision: 0 }
    }

    if (type === 'keyboard') {
      const keyboardResult = await this.executeKeyboard(action)
      if (!keyboardResult.success) {
        return fail(keyboardResult.error || 'keyboard 执行失败')
      }
      return { success: true, retryCount: 0, matchStrategy: 'n/a', pageRevision: 0 }
    }

    if (type === 'upload_file') {
      const resolved = await this.resolveElement(action)
      if (!resolved) return fail('upload_file 无法定位元素')
      const filePaths = this.normalizeStringArray(this.readValue(action, 'file_paths', 'filePaths'))
      if (!filePaths.length) {
        const fallbackPath = this.asString(this.readValue(action, 'value'))
        if (fallbackPath) filePaths.push(fallbackPath)
      }
      if (!filePaths.length) return fail('upload_file 缺少 file_paths', resolved.matchStrategy, resolved.pageRevision)

      const args: Record<string, unknown> = { id: resolved.id, filePaths }
      if (resolved.frameId) args.frameId = resolved.frameId
      const result = await this.runTool('browser_file_upload', args)
      if (!result.success) return fail(this.toolError(result, 'upload_file 执行失败'), resolved.matchStrategy, resolved.pageRevision)
      return {
        success: true,
        retryCount: 0,
        matchStrategy: resolved.matchStrategy,
        pageRevision: resolved.pageRevision,
      }
    }

    if (type === 'click' || type === 'input' || type === 'select') {
      const resolved = await this.resolveElement(action)
      if (!resolved) return fail('无法定位元素')

      const args: Record<string, unknown> = {
        action: type,
        id: resolved.id,
      }
      if (resolved.frameId) {
        args.frameId = resolved.frameId
      }
      if (type === 'input') {
        args.value = this.asString(this.readValue(action, 'value'))
        args.clear = true
      }
      if (type === 'select') {
        args.value = this.asString(this.readValue(action, 'value'))
        const label = this.asString(this.readValue(action, 'text'))
        if (label) args.label = label
      }

      const result = await this.runTool('browser_element_action', args)
      if (!result.success) return fail(this.toolError(result, `${type} 执行失败`), resolved.matchStrategy, resolved.pageRevision)
      return {
        success: true,
        retryCount: 0,
        matchStrategy: resolved.matchStrategy,
        pageRevision: resolved.pageRevision,
      }
    }

    if (type === 'extract_text' || type === 'extract_html' || type === 'extract_attribute') {
      const resolved = await this.resolveElement(action)
      if (!resolved) return fail('提取动作无法定位元素')

      if (type === 'extract_text') {
        const args: Record<string, unknown> = { id: resolved.id }
        if (resolved.frameId) args.frameId = resolved.frameId
        const result = await this.runTool('browser_extract', args)
        if (result.success) {
          const text = this.readPath(result.metadata, 'result', 'text')
          return {
            success: true,
            retryCount: 0,
            matchStrategy: resolved.matchStrategy,
            pageRevision: resolved.pageRevision,
            extractedValue: text,
          }
        }
      }

      const fallback = await this.extractByEvaluate(action)
      if (!fallback.success) return fail(fallback.error || '提取动作执行失败', resolved.matchStrategy, resolved.pageRevision)
      return {
        success: true,
        retryCount: 0,
        matchStrategy: `${resolved.matchStrategy}_fallback`,
        pageRevision: resolved.pageRevision,
        extractedValue: fallback.value,
      }
    }

    return {
      success: true,
      retryCount: 0,
      matchStrategy: 'unknown_skip',
      pageRevision: 0,
      meta: { skipped: true },
    }
  }

  private async executeKeyboard(action: BrowserScriptRunAction): Promise<{ success: boolean; error?: string }> {
    const rawKey = this.asString(this.readValue(action, 'key')).trim().toLowerCase()
    if (!rawKey) return { success: false, error: 'keyboard 动作缺少 key' }

    if (rawKey.includes('+')) {
      const parts = rawKey.split('+').map((item) => item.trim()).filter(Boolean)
      if (parts.length >= 2) {
        const baseKey = this.normalizeKeyboardKey(parts[parts.length - 1])
        const modifiers = parts.slice(0, parts.length - 1).map((part) => this.normalizeModifier(part)).filter(Boolean)
        const shortcut = await this.runTool('browser_keyboard', {
          action: 'shortcut',
          key: baseKey,
          modifiers,
        })
        if (!shortcut.success) return { success: false, error: this.toolError(shortcut, 'keyboard shortcut 执行失败') }
        return { success: true }
      }
    }

    const press = await this.runTool('browser_keyboard', {
      action: 'press',
      key: this.normalizeKeyboardKey(rawKey),
    })
    if (!press.success) return { success: false, error: this.toolError(press, 'keyboard press 执行失败') }
    return { success: true }
  }

  private async resolveElement(action: BrowserScriptRunAction): Promise<ResolvedElement | null> {
    const refId = this.parseElementRef(action)
    if (refId > 0) {
      return {
        id: refId,
        matchStrategy: 'ref',
        pageRevision: 0,
      }
    }

    const snapshot = await this.readSnapshot()
    const pageRevision = snapshot.pageRevision
    const selector = this.asString(this.readValue(action, 'selector'))
    const xpath = this.asString(this.readValue(action, 'xpath'))
    if (selector || xpath) {
      const lookupScript = `
        (() => {
          const selector = ${JSON.stringify(selector)};
          const xpath = ${JSON.stringify(xpath)};
          const pick = () => {
            if (selector && selector !== 'unknown') {
              try {
                const el = document.querySelector(selector);
                if (el) return el;
              } catch (_) {}
            }
            if (xpath && xpath !== '//*') {
              try {
                const node = document.evaluate(xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
                if (node && node.nodeType === 1) return node;
              } catch (_) {}
            }
            return null;
          };
          const el = pick();
          if (!el) return { found: false };
          let raw = Number(el.getAttribute('data-bret-id') || '');
          if (!Number.isFinite(raw) || raw <= 0) {
            let candidate = Math.floor(Date.now() % 1000000000) + Math.floor(Math.random() * 10000);
            while (document.querySelector('[data-bret-id="' + String(candidate) + '"]')) {
              candidate += 1;
            }
            el.setAttribute('data-bret-id', String(candidate));
            raw = candidate;
          }
          return { found: true, id: raw };
        })()
      `
      const result = await this.runTool('browser_evaluate', { script: lookupScript })
      const evalValue = this.extractEvaluateResult(result)
      const found = this.readPath(evalValue as Record<string, unknown>, 'found')
      const foundId = this.asNumber(this.readPath(evalValue as Record<string, unknown>, 'id'))
      if (result.success && found === true && foundId > 0) {
        return {
          id: foundId,
          matchStrategy: selector && selector !== 'unknown' ? 'selector' : 'xpath',
          pageRevision,
        }
      }
    }

    const semantic = this.resolveSemanticElement(action, snapshot)
    if (semantic) {
      return {
        id: semantic.id,
        frameId: semantic.frameId,
        matchStrategy: semantic.matchStrategy,
        pageRevision,
      }
    }

    return null
  }

  private resolveSemanticElement(
    action: BrowserScriptRunAction,
    snapshot: SnapshotLite
  ): { id: number; frameId?: number; matchStrategy: string } | null {
    if (!snapshot.elements.length) return null

    const candidates = [
      this.asString(this.readPath(action, 'accessibility', 'name')),
      this.asString(this.readValue(action, 'text')),
    ]
      .map((item) => this.normalizeText(item))
      .filter(Boolean)

    if (!candidates.length) return null
    const roleHint = this.normalizeText(this.asString(this.readPath(action, 'accessibility', 'role')))

    let best: { id: number; frameId?: number; score: number } | null = null
    for (const element of snapshot.elements) {
      const id = this.asNumber(element.id)
      if (id <= 0) continue
      const elementRole = this.normalizeText(this.asString(element.role))
      if (roleHint && !this.roleCompatible(roleHint, elementRole)) continue
      const name = this.normalizeText(this.asString(element.name))
      if (!name) continue
      let score = 0
      for (const target of candidates) {
        if (name === target) {
          score = Math.max(score, 100)
        } else if (name.includes(target) || target.includes(name)) {
          score = Math.max(score, 70)
        }
      }
      if (score > 0 && (!best || score > best.score)) {
        best = { id, frameId: this.asNumber(element.frameId) || undefined, score }
      }
    }

    if (!best) return null
    return {
      id: best.id,
      frameId: best.frameId,
      matchStrategy: best.score >= 100 ? 'semantic' : 'semantic_fuzzy',
    }
  }

  private async extractByEvaluate(
    action: BrowserScriptRunAction
  ): Promise<{ success: boolean; value?: unknown; error?: string }> {
    const selector = this.asString(this.readValue(action, 'selector'))
    const xpath = this.asString(this.readValue(action, 'xpath'))
    if (!selector && !xpath) {
      return { success: false, error: '提取动作缺少 selector/xpath' }
    }

    const extractType = this.readActionType(action)
    const attributeName = this.asString(this.readValue(action, 'attribute_name', 'extract_type')) || 'href'

    const script = `
      (() => {
        const selector = ${JSON.stringify(selector)};
        const xpath = ${JSON.stringify(xpath)};
        const extractType = ${JSON.stringify(extractType)};
        const attributeName = ${JSON.stringify(attributeName)};
        const pick = () => {
          if (selector && selector !== 'unknown') {
            try {
              const el = document.querySelector(selector);
              if (el) return el;
            } catch (_) {}
          }
          if (xpath && xpath !== '//*') {
            try {
              const node = document.evaluate(xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
              if (node && node.nodeType === 1) return node;
            } catch (_) {}
          }
          return null;
        };
        const el = pick();
        if (!el) {
          return { ok: false, error: '元素不存在' };
        }
        if (extractType === 'extract_html') {
          return { ok: true, value: el.innerHTML || '' };
        }
        if (extractType === 'extract_attribute') {
          return { ok: true, value: el.getAttribute(attributeName) || '' };
        }
        return { ok: true, value: (el.textContent || '').trim() };
      })()
    `

    const result = await this.runTool('browser_evaluate', { script })
    if (!result.success) return { success: false, error: this.toolError(result, '提取动作执行失败') }
    const value = this.extractEvaluateResult(result)
    if (!value || typeof value !== 'object') return { success: false, error: '提取动作返回格式无效' }
    const ok = this.readPath(value as Record<string, unknown>, 'ok') === true
    if (!ok) {
      return { success: false, error: this.asString(this.readPath(value as Record<string, unknown>, 'error')) || '提取动作执行失败' }
    }
    return { success: true, value: this.readPath(value as Record<string, unknown>, 'value') }
  }

  private async readSnapshot(): Promise<SnapshotLite> {
    const result = await this.runTool('browser_snapshot', {})
    if (!result.success) {
      return { pageRevision: 0, elements: [] }
    }
    const page = this.readPath(result.metadata, 'page') as Record<string, unknown> | null
    if (!page || typeof page !== 'object') {
      return { pageRevision: 0, elements: [] }
    }
    const pageRevision = this.asNumber(this.readPath(page, 'pageRevision'))
    const elementsRaw = this.readPath(page, 'elements')
    const elements = Array.isArray(elementsRaw) ? elementsRaw : []
    return {
      pageRevision,
      elements: elements as SnapshotLite['elements'],
    }
  }

  private async getActiveTabId(): Promise<number> {
    const tabs = await this.runTool('browser_tabs', { action: 'list' })
    return this.asNumber(this.readPath(tabs.metadata, 'activeTabId'))
  }

  private async resolveSwitchTabId(value: string, tabOrder: number[]): Promise<number> {
    const index = this.asNumber(value)
    if (index < 0) return 0

    if (index < tabOrder.length && tabOrder[index] > 0) {
      return tabOrder[index]
    }

    const tabs = await this.runTool('browser_tabs', { action: 'list' })
    if (!tabs.success) return 0
    const tabItems = this.readPath(tabs.metadata, 'tabs')
    if (!Array.isArray(tabItems)) return 0

    const tabIds = tabItems
      .map((item) => this.asNumber(this.readPath(item as Record<string, unknown>, 'id')))
      .filter((id) => id > 0)
      .sort((a, b) => a - b)

    if (tabIds.includes(index)) return index
    if (index >= 0 && index < tabIds.length) return tabIds[index]
    return 0
  }

  private normalizeOptions(input?: BrowserScriptRunToolArgs['options']): ScriptRunOptions {
    const maxStepRetryRaw = this.asNumber(input?.maxStepRetry)
    const maxStepRetry = Math.min(10, Math.max(0, maxStepRetryRaw > 0 ? Math.floor(maxStepRetryRaw) : 3))
    return {
      closeOnFinish: Boolean(input?.closeOnFinish),
      stopOnError: Boolean(input?.stopOnError),
      maxStepRetry,
    }
  }

  private normalizeVariables(input?: Record<string, string>): Record<string, string> {
    const result: Record<string, string> = {}
    if (!input || typeof input !== 'object') return result
    for (const [key, value] of Object.entries(input)) {
      result[key] = String(value)
    }
    return result
  }

  private parseElementRef(action: BrowserScriptRunAction): number {
    const attrs = this.readObject(action, 'attrs')
    if (!attrs) return 0
    const candidates = ['element_ref', 'ref', 'id']
    for (const key of candidates) {
      const raw = this.asString(attrs[key])
      if (!raw) continue
      const normalized = raw.toLowerCase().replace(/^@?e/, '')
      const parsed = this.asNumber(normalized)
      if (parsed > 0) return parsed
    }
    return 0
  }

  private isRetryableAction(actionType: string): boolean {
    return ['click', 'input', 'select', 'upload_file', 'extract_text', 'extract_html', 'extract_attribute'].includes(actionType)
  }

  private conditionEnabled(condition: Record<string, unknown> | null): boolean {
    if (!condition) return false
    return Boolean(condition.enabled)
  }

  private evaluateCondition(condition: Record<string, unknown> | null, variables: Record<string, string>): boolean {
    if (!condition) return true
    const variable = this.asString(condition.variable)
    if (!variable) return true
    const operator = this.asString(condition.operator) || '='
    const expected = this.asString(condition.value)
    const actual = variables[variable]
    const actualNum = Number(actual)
    const expectedNum = Number(expected)

    if (operator === 'exists') return Object.prototype.hasOwnProperty.call(variables, variable)
    if (operator === 'not_exists') return !Object.prototype.hasOwnProperty.call(variables, variable)
    if (operator === '=' || operator === '==') return actual === expected
    if (operator === '!=') return actual !== expected
    if (operator === '>') return Number.isFinite(actualNum) && Number.isFinite(expectedNum) && actualNum > expectedNum
    if (operator === '>=') return Number.isFinite(actualNum) && Number.isFinite(expectedNum) && actualNum >= expectedNum
    if (operator === '<') return Number.isFinite(actualNum) && Number.isFinite(expectedNum) && actualNum < expectedNum
    if (operator === '<=') return Number.isFinite(actualNum) && Number.isFinite(expectedNum) && actualNum <= expectedNum
    if (operator === 'in') {
      return expected
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
        .includes(actual || '')
    }
    if (operator === 'not_in') {
      return !expected
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
        .includes(actual || '')
    }
    return true
  }

  private normalizeModifier(input: string): string {
    const value = input.trim().toLowerCase()
    if (value === 'ctrl' || value === 'control') return 'Control'
    if (value === 'cmd' || value === 'meta' || value === 'command') return 'Meta'
    if (value === 'alt' || value === 'option') return 'Alt'
    if (value === 'shift') return 'Shift'
    return ''
  }

  private normalizeKeyboardKey(input: string): string {
    const value = input.trim().toLowerCase()
    if (value === 'enter') return 'Enter'
    if (value === 'tab') return 'Tab'
    if (value === 'backspace') return 'Backspace'
    if (value === 'esc' || value === 'escape') return 'Escape'
    if (value === 'space') return 'Space'
    if (value === 'left') return 'ArrowLeft'
    if (value === 'right') return 'ArrowRight'
    if (value === 'up') return 'ArrowUp'
    if (value === 'down') return 'ArrowDown'
    return value.length === 1 ? value.toUpperCase() : input
  }

  private toolError(result: ActionResult, fallback: string): string {
    if (result.error?.message) return result.error.message
    if (typeof result.extracted_content === 'string' && result.extracted_content.trim()) return result.extracted_content
    return fallback
  }

  private extractEvaluateResult(result: ActionResult): unknown {
    if (result.metadata && Object.prototype.hasOwnProperty.call(result.metadata, 'result')) {
      return result.metadata.result
    }
    if (typeof result.extracted_content !== 'string') return undefined
    const text = result.extracted_content.trim()
    if (!text) return undefined
    try {
      return JSON.parse(text)
    } catch {
      return text
    }
  }

  private roleCompatible(roleHint: string, role: string): boolean {
    if (!roleHint) return true
    if (roleHint === role) return true
    if (roleHint === 'textbox') return role === 'textbox' || role === 'searchbox'
    if (roleHint === 'searchbox') return role === 'searchbox' || role === 'textbox'
    if (roleHint === 'button') return role === 'button' || role === 'link'
    return role.includes(roleHint) || roleHint.includes(role)
  }

  private normalizeText(input: string): string {
    return this.asString(input).replace(/\s+/g, ' ').trim().toLowerCase()
  }

  private normalizeStringArray(value: unknown): string[] {
    if (!Array.isArray(value)) return []
    return value.map((item) => this.asString(item)).filter(Boolean)
  }

  private readActionType(action: BrowserScriptRunAction): string {
    const raw = this.asString(this.readValue(action, 'type')).toLowerCase()
    return raw || 'unknown'
  }

  private readObject(value: unknown, key: string): Record<string, unknown> | null {
    if (!value || typeof value !== 'object') return null
    const target = (value as Record<string, unknown>)[key]
    if (!target || typeof target !== 'object' || Array.isArray(target)) return null
    return target as Record<string, unknown>
  }

  private readValue(source: unknown, ...keys: string[]): unknown {
    if (!source || typeof source !== 'object') return undefined
    const record = source as Record<string, unknown>
    for (const key of keys) {
      if (Object.prototype.hasOwnProperty.call(record, key)) {
        return record[key]
      }
      const camel = key.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase())
      if (Object.prototype.hasOwnProperty.call(record, camel)) {
        return record[camel]
      }
      const snake = key.replace(/[A-Z]/g, (ch) => `_${ch.toLowerCase()}`)
      if (Object.prototype.hasOwnProperty.call(record, snake)) {
        return record[snake]
      }
    }
    return undefined
  }

  private readPath(source: unknown, ...keys: string[]): unknown {
    let current: unknown = source
    for (const key of keys) {
      if (!current || typeof current !== 'object') return undefined
      current = (current as Record<string, unknown>)[key]
    }
    return current
  }

  private asString(value: unknown): string {
    if (typeof value === 'string') return value
    if (value === undefined || value === null) return ''
    return String(value)
  }

  private asNumber(value: unknown): number {
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim()) {
      const parsed = Number(value.trim())
      if (Number.isFinite(parsed)) return parsed
    }
    return 0
  }

  private stringifyValue(value: unknown): string {
    if (typeof value === 'string') return value
    if (typeof value === 'number' || typeof value === 'boolean') return String(value)
    try {
      return JSON.stringify(value)
    } catch {
      return String(value)
    }
  }

  private error(type: 'validation' | 'execution' | 'timeout' | 'policy', message: string): ActionResult {
    return {
      success: false,
      error: {
        type,
        message,
      },
    }
  }
}
