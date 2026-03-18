import type { ActionResult } from '../agent-runtime'
import type { BrowserScriptRunAction, BrowserScriptRunToolArgs, ToolCallName } from '../agent-runtime/toolTypes'

type RunTool = (toolName: ToolCallName, args: Record<string, unknown>) => Promise<ActionResult>
type EmitOverlayState = (snapshot: ScriptRunOverlaySnapshot | null) => void

type ScriptRunOptions = {
  closeOnFinish: boolean
  stopOnError: boolean
  maxStepRetry: number
  stepDelayMs: number
  showOverlayPanel: boolean
  openInNewTab: boolean
  waitForPageReady: boolean
  pageReadyTimeoutMs: number
  pageReadyStableMs: number
  pageReadyPollMs: number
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

type ScriptRunOverlayStepStatus = 'pending' | 'running' | 'success' | 'failed' | 'skipped'

type ScriptRunOverlayStep = {
  index: number
  type: string
  label: string
  status: ScriptRunOverlayStepStatus
  retryCount: number
  matchStrategy: string
  pageRevision: number
  error?: string
  startedAt?: number
  finishedAt?: number
}

type ScriptRunOverlaySnapshot = {
  visible: boolean
  runId: string
  scriptId: string
  scriptName: string
  status: 'running' | 'completed' | 'failed'
  total: number
  currentStep: number
  successCount: number
  failedCount: number
  message: string
  startedAt: number
  updatedAt: number
  finishedAt?: number
  steps: ScriptRunOverlayStep[]
}

type ActiveRunState = {
  runId: string
  aborted: boolean
}

export class ScriptRunner {
  private activeRunState: ActiveRunState | null = null

  constructor(
    private readonly runTool: RunTool,
    private readonly emitOverlayState?: EmitOverlayState
  ) {}

  stop(runId?: string): { ok: boolean; stopped: boolean; runId: string | null } {
    const activeRun = this.activeRunState
    if (!activeRun) {
      return { ok: true, stopped: false, runId: null }
    }
    if (runId && activeRun.runId !== runId) {
      return { ok: true, stopped: false, runId: activeRun.runId }
    }
    activeRun.aborted = true
    this.emitOverlayState?.(null)
    return { ok: true, stopped: true, runId: activeRun.runId }
  }

  async run(args: BrowserScriptRunToolArgs): Promise<ActionResult> {
    const actions = Array.isArray(args?.actions) ? args.actions : []
    if (!actions.length) {
      return this.error('validation', 'actions 不能为空')
    }

    const scriptId = this.asString(args?.scriptId)
    const scriptName = this.asString(args?.scriptName)
    const options = this.normalizeOptions(args?.options)
    const variables = this.normalizeVariables(args?.variables)
    const startUrl = this.resolveTemplate(this.asString(args?.startUrl), variables)
    const startedAt = Date.now()
    const runId = `${startedAt}-${Math.floor(Math.random() * 100000)}`
    const runState: ActiveRunState = { runId, aborted: false }
    this.activeRunState = runState
    const overlayState: ScriptRunOverlaySnapshot | null = options.showOverlayPanel
      ? {
          visible: true,
          runId,
          scriptId,
          scriptName: scriptName || '未命名脚本',
          status: 'running',
          total: actions.length,
          currentStep: 0,
          successCount: 0,
          failedCount: 0,
          message: '准备执行脚本...',
          startedAt,
          updatedAt: startedAt,
          steps: actions.map((action, index) => {
            const actionType = this.readActionType(action)
            return {
              index: index + 1,
              type: actionType,
              label: this.getActionDisplayText(actionType),
              status: 'pending' as ScriptRunOverlayStepStatus,
              retryCount: 0,
              matchStrategy: 'n/a',
              pageRevision: 0,
            }
          }),
        }
      : null
    if (overlayState) {
      this.emitOverlaySnapshot(overlayState)
    }
    try {
      if (startUrl) {
        this.throwIfAborted(runState)
        const navigate = await this.runTool('browser_navigate', {
          action: 'to',
          url: startUrl,
          newTab: options.openInNewTab,
        })
        this.throwIfAborted(runState)
        if (!navigate.success) {
          if (overlayState) {
            overlayState.status = 'failed'
            overlayState.message = `起始页面导航失败: ${this.toolError(navigate, '起始页面导航失败')}`
            overlayState.failedCount = 1
            overlayState.updatedAt = Date.now()
            overlayState.finishedAt = overlayState.updatedAt
            this.emitOverlaySnapshot(overlayState)
          }
          return this.error('execution', this.toolError(navigate, '起始页面导航失败'))
        }
        const ready = await this.waitForPageReady('起始页面导航', options, runState)
        if (!ready.ok) {
          if (overlayState) {
            overlayState.status = 'failed'
            overlayState.message = ready.error || '页面加载等待超时'
            overlayState.failedCount = 1
            overlayState.updatedAt = Date.now()
            overlayState.finishedAt = overlayState.updatedAt
            this.emitOverlaySnapshot(overlayState)
          }
          return this.error('timeout', ready.error || '起始页面加载未完成')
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
        this.throwIfAborted(runState)
        const action = actions[index]
        const resolvedAction = this.resolveActionVariables(action, variables)
        const actionType = this.readActionType(resolvedAction)
        const isLastStep = index >= actions.length - 1
        const stepOverlay = overlayState?.steps[index]
        if (overlayState && stepOverlay) {
          stepOverlay.status = 'running'
          stepOverlay.error = undefined
          stepOverlay.startedAt = Date.now()
        }
        if (overlayState) {
          overlayState.currentStep = index + 1
          overlayState.message = `正在执行第 ${index + 1}/${actions.length} 步`
          overlayState.updatedAt = Date.now()
          this.emitOverlaySnapshot(overlayState)
        }

        const logItem: Record<string, unknown> = {
          index: index + 1,
          label: this.getActionDisplayText(actionType),
          type: actionType,
          success: false,
          retry_count: 0,
          match_strategy: 'n/a',
          page_revision: 0,
        }

        const condition = this.readObject(resolvedAction, 'condition')
        if (this.conditionEnabled(condition) && !this.evaluateCondition(condition, variables)) {
          logItem.success = true
          logItem.skipped = true
          logItem.match_strategy = 'condition_skip'
          if (stepOverlay) {
            stepOverlay.status = 'skipped'
            stepOverlay.matchStrategy = 'condition_skip'
            stepOverlay.retryCount = 0
            stepOverlay.pageRevision = 0
            stepOverlay.finishedAt = Date.now()
          }
          if (overlayState) {
            overlayState.message = `第 ${index + 1} 步条件不满足，已跳过`
            overlayState.updatedAt = Date.now()
            this.emitOverlaySnapshot(overlayState)
          }
          actionLogs.push(logItem)
          await this.applyStepDelay(actionType, isLastStep, options.stepDelayMs, runState)
          continue
        }

        const stepResult = await this.executeAction(resolvedAction, options.maxStepRetry, variables, tabOrder, options, runState)
        this.throwIfAborted(runState)
        logItem.success = stepResult.success
        logItem.retry_count = stepResult.retryCount
        logItem.match_strategy = stepResult.matchStrategy
        logItem.page_revision = stepResult.pageRevision
        if (stepResult.meta) {
          Object.assign(logItem, stepResult.meta)
        }
        if (stepOverlay) {
          stepOverlay.retryCount = stepResult.retryCount
          stepOverlay.matchStrategy = stepResult.matchStrategy
          stepOverlay.pageRevision = stepResult.pageRevision
        }

        if (!stepResult.success) {
          failedCount += 1
          logItem.error = stepResult.error || '步骤执行失败'
          if (stepOverlay) {
            stepOverlay.status = 'failed'
            stepOverlay.error = String(logItem.error)
            stepOverlay.finishedAt = Date.now()
          }
          if (overlayState) {
            overlayState.failedCount = failedCount
            overlayState.message = `第 ${index + 1} 步失败: ${String(logItem.error)}`
            overlayState.updatedAt = Date.now()
            this.emitOverlaySnapshot(overlayState)
          }
          errors.push(`步骤 ${index + 1} (${actionType}) 失败: ${String(logItem.error)}`)
          actionLogs.push(logItem)
          if (options.stopOnError) {
            if (overlayState) {
              overlayState.message = `执行已中断：第 ${index + 1} 步失败且 stopOnError=true`
              overlayState.updatedAt = Date.now()
              this.emitOverlaySnapshot(overlayState)
            }
            break
          }
          await this.applyStepDelay(actionType, isLastStep, options.stepDelayMs, runState)
          continue
        }

        successCount += 1
        actionLogs.push(logItem)
        const stepSkipped = Boolean(stepResult.meta?.skipped)
        if (stepOverlay) {
          stepOverlay.status = stepSkipped ? 'skipped' : 'success'
          stepOverlay.finishedAt = Date.now()
        }
        if (overlayState) {
          overlayState.successCount = successCount
          overlayState.message = stepSkipped ? `第 ${index + 1} 步已跳过` : `第 ${index + 1} 步执行成功`
          overlayState.updatedAt = Date.now()
          this.emitOverlaySnapshot(overlayState)
        }

        if (stepResult.extractedValue !== undefined) {
          const variableName = this.asString(this.readValue(resolvedAction, 'variable_name', 'variableName')) || `${actionType}_${index + 1}`
          extractedData[variableName] = stepResult.extractedValue
          variables[variableName] = this.stringifyValue(stepResult.extractedValue)
        }

        if (actionType === 'open_tab') {
          const tabId = this.asNumber(logItem.tab_id)
          if (tabId > 0) {
            tabOrder.push(tabId)
          }
        }

        await this.applyStepDelay(actionType, isLastStep, options.stepDelayMs, runState)
      }

      extractedData.__action_logs = actionLogs
      const message = failedCount > 0 ? '脚本回放完成，存在失败步骤' : '脚本回放完成'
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

      this.throwIfAborted(runState)
      if (options.closeOnFinish) {
        await this.runTool('browser_close', {})
      }

      if (overlayState) {
        overlayState.status = failedCount > 0 ? 'failed' : 'completed'
        overlayState.successCount = successCount
        overlayState.failedCount = failedCount
        overlayState.currentStep = Math.min(actions.length, overlayState.currentStep || actions.length)
        overlayState.message = failedCount > 0
          ? `回放完成：成功 ${successCount} 步，失败 ${failedCount} 步`
          : `回放完成：共 ${successCount} 步成功`
        overlayState.updatedAt = Date.now()
        overlayState.finishedAt = overlayState.updatedAt
        this.emitOverlaySnapshot(overlayState)
      }

      if (successCount === 0 && failedCount > 0) {
        return {
          success: false,
          error: {
            type: 'execution',
            message: '所有步骤均失败',
          },
          extracted_content: '所有步骤均失败',
          metadata,
        }
      }

      return {
        success: true,
        extracted_content: message,
        metadata,
      }
    } catch (error) {
      if (this.isAbortError(error)) {
        return {
          success: false,
          error: {
            type: 'execution',
            message: '脚本回放已停止',
          },
          extracted_content: '脚本回放已停止',
          metadata: {
            script_id: scriptId,
            script_name: scriptName,
            stopped: true,
            run_id: runId,
          },
        }
      }
      throw error
    } finally {
      if (this.activeRunState === runState) {
        this.activeRunState = null
      }
    }
  }

  private async executeAction(
    action: BrowserScriptRunAction,
    maxRetry: number,
    variables: Record<string, string>,
    tabOrder: number[],
    options: ScriptRunOptions,
    runState: ActiveRunState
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
      this.throwIfAborted(runState)
      const step = await this.executeActionOnce(action, variables, tabOrder, options, runState)
      if (step.success) {
        step.retryCount = attempt
        return step
      }
      finalResult = { ...step, retryCount: attempt }
      if (attempt < attempts) {
        // 动态页面常见渲染抖动，失败重试前做小幅退避等待，提升定位稳定性。
        await this.sleep(Math.min(1500, 250 * (attempt + 1)), runState)
      }
    }
    return finalResult
  }

  private async executeActionOnce(
    action: BrowserScriptRunAction,
    variables: Record<string, string>,
    tabOrder: number[],
    options: ScriptRunOptions,
    runState: ActiveRunState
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
      this.throwIfAborted(runState)
      if (!result.success) return fail(this.toolError(result, 'navigate 执行失败'))
      const ready = await this.waitForPageReady('navigate', options, runState)
      if (!ready.ok) return fail(ready.error || 'navigate 后页面加载未完成')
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
      await this.sleep(ms, runState)
      return { success: true, retryCount: 0, matchStrategy: 'n/a', pageRevision: 0 }
    }

    if (type === 'open_tab') {
      const url = this.asString(this.readValue(action, 'url'))
      if (!url) return fail('open_tab 缺少 URL')
      const result = await this.runTool('browser_tabs', { action: 'new', url })
      this.throwIfAborted(runState)
      if (!result.success) return fail(this.toolError(result, 'open_tab 执行失败'))
      const ready = await this.waitForPageReady('open_tab', options, runState)
      if (!ready.ok) return fail(ready.error || 'open_tab 后页面加载未完成')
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
      this.throwIfAborted(runState)
      if (!result.success) return fail(this.toolError(result, 'switch_active_tab 执行失败'))
      const ready = await this.waitForPageReady('switch_active_tab', options, runState)
      if (!ready.ok) return fail(ready.error || 'switch_active_tab 后页面加载未完成')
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
      this.throwIfAborted(runState)
      if (!result.success) return fail(this.toolError(result, 'switch_tab 执行失败'))
      const ready = await this.waitForPageReady('switch_tab', options, runState)
      if (!ready.ok) return fail(ready.error || 'switch_tab 后页面加载未完成')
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
      const keyboardResult = await this.executeKeyboard(action, runState)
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
      if (!result.success) {
        const fallback = await this.executeElementActionFallback(action, type)
        if (!fallback.success) {
          const originalError = this.toolError(result, `${type} 执行失败`)
          const fallbackError = fallback.error ? `；兜底执行失败：${fallback.error}` : ''
          return fail(`${originalError}${fallbackError}`, resolved.matchStrategy, resolved.pageRevision)
        }
        return {
          success: true,
          retryCount: 0,
          matchStrategy: `${resolved.matchStrategy}_evaluate_fallback`,
          pageRevision: resolved.pageRevision,
        }
      }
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

  private async executeKeyboard(action: BrowserScriptRunAction, runState: ActiveRunState): Promise<{ success: boolean; error?: string }> {
    const rawKey = this.asString(this.readValue(action, 'key')).trim().toLowerCase()
    if (!rawKey) return { success: false, error: 'keyboard 动作缺少 key' }

    const hasTarget =
      this.parseElementRef(action) > 0 ||
      Boolean(this.asString(this.readValue(action, 'selector'))) ||
      Boolean(this.asString(this.readValue(action, 'xpath')))
    if (hasTarget) {
      const resolved = await this.resolveElement(action)
      this.throwIfAborted(runState)
      if (!resolved) {
        return { success: false, error: 'keyboard 无法定位目标元素' }
      }
      const focusArgs: Record<string, unknown> = {
        action: 'focus',
        id: resolved.id,
      }
      if (resolved.frameId) focusArgs.frameId = resolved.frameId
      const focusResult = await this.runTool('browser_element_action', focusArgs)
      if (!focusResult.success) {
        return { success: false, error: this.toolError(focusResult, 'keyboard 聚焦目标元素失败') }
      }
    }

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

    const heuristic = await this.resolveElementByHints(action)
    if (heuristic) {
      return {
        id: heuristic.id,
        frameId: heuristic.frameId,
        matchStrategy: heuristic.matchStrategy,
        pageRevision,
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

  private async resolveElementByHints(
    action: BrowserScriptRunAction
  ): Promise<{ id: number; frameId?: number; matchStrategy: string } | null> {
    const actionType = this.readActionType(action)
    const selector = this.asString(this.readValue(action, 'selector'))
    const xpath = this.asString(this.readValue(action, 'xpath'))
    const tagName = this.asString(this.readValue(action, 'tag_name', 'tagName')).toLowerCase()
    const text = this.asString(this.readValue(action, 'text'))
    const x = this.asNumber(this.readValue(action, 'x'))
    const y = this.asNumber(this.readValue(action, 'y'))

    const accessibility = this.readPath(action, 'accessibility') as Record<string, unknown> | undefined
    const accRole = this.asString(accessibility?.role).toLowerCase()
    const accName = this.asString(accessibility?.name)

    const rawAttrs = this.readValue(action, 'attrs')
    const attrs: Record<string, string> = {}
    if (rawAttrs && typeof rawAttrs === 'object' && !Array.isArray(rawAttrs)) {
      for (const [key, value] of Object.entries(rawAttrs as Record<string, unknown>)) {
        const normalizedKey = this.asString(key).trim()
        if (!normalizedKey) continue
        const normalizedValue = this.asString(value).trim()
        if (!normalizedValue) continue
        attrs[normalizedKey] = normalizedValue
      }
    }

    const script = `
      (() => {
        const TARGET = ${JSON.stringify({
          actionType,
          selector,
          xpath,
          tagName,
          text,
          x,
          y,
          role: accRole,
          name: accName,
          attrs,
        })};
        const ID_ATTR = 'data-bret-id';

        const normalize = (value) => String(value || '').replace(/\\s+/g, ' ').trim().toLowerCase();
        const safeAttr = (el, key) => {
          try { return el.getAttribute(key) || ''; } catch (_) { return ''; }
        };
        const inferRole = (el) => {
          const role = safeAttr(el, 'role');
          if (role) return role.toLowerCase();
          const tag = (el.tagName || '').toLowerCase();
          if (tag === 'a') return 'link';
          if (tag === 'button') return 'button';
          if (tag === 'input' || tag === 'textarea') return 'textbox';
          if (tag === 'select') return 'combobox';
          return '';
        };
        const isEditable = (el) => {
          const tag = (el.tagName || '').toLowerCase();
          return tag === 'input' || tag === 'textarea' || el.isContentEditable || inferRole(el) === 'textbox';
        };
        const isVisible = (el) => {
          if (!el || !el.isConnected) return false;
          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden') return false;
          if (parseFloat(style.opacity || '1') <= 0.01) return false;
          const rect = el.getBoundingClientRect();
          return rect.width >= 2 && rect.height >= 2;
        };
        const getName = (el) => {
          const aria = safeAttr(el, 'aria-label');
          if (aria) return aria;
          const placeholder = safeAttr(el, 'placeholder');
          if (placeholder) return placeholder;
          const title = safeAttr(el, 'title');
          if (title) return title;
          return (el.textContent || '').trim();
        };

        const normalizeName = normalize(TARGET.name);
        const normalizeText = normalize(TARGET.text);
        const targetRole = normalize(TARGET.role);

        const candidates = [];
        const seen = new Set();
        const addCandidate = (el, strategy, bonus = 0) => {
          if (!el || el.nodeType !== 1) return;
          if (seen.has(el)) return;
          seen.add(el);

          let score = bonus;
          const tag = (el.tagName || '').toLowerCase();
          const role = inferRole(el);
          const name = normalize(getName(el));
          const textValue = normalize(el.textContent || '');

          if (isVisible(el)) score += 8;
          if (TARGET.tagName && tag === TARGET.tagName) score += 24;
          if (targetRole && role === targetRole) score += 20;
          if (normalizeName) {
            if (name === normalizeName) score += 40;
            else if (name && (name.includes(normalizeName) || normalizeName.includes(name))) score += 26;
          }
          if (normalizeText) {
            if (textValue === normalizeText) score += 24;
            else if (textValue && (textValue.includes(normalizeText) || normalizeText.includes(textValue))) score += 16;
          }
          if (TARGET.actionType === 'input' && isEditable(el)) score += 18;
          if (TARGET.actionType === 'click' && typeof el.click === 'function') score += 10;

          const attrs = TARGET.attrs && typeof TARGET.attrs === 'object' ? TARGET.attrs : {};
          for (const key of Object.keys(attrs)) {
            const expected = normalize(attrs[key]);
            if (!expected) continue;
            const actual = normalize(safeAttr(el, key));
            if (!actual) continue;
            if (actual === expected) score += 14;
            else if (actual.includes(expected) || expected.includes(actual)) score += 8;
          }

          candidates.push({ el, score, strategy });
        };

        if (TARGET.actionType === 'input') {
          const active = document.activeElement;
          if (active && active.nodeType === 1) addCandidate(active, 'active_element', 32);
        }

        if (TARGET.selector && TARGET.selector !== 'unknown') {
          try {
            addCandidate(document.querySelector(TARGET.selector), 'selector_hint', 44);
          } catch (_) {}
        }

        if (TARGET.xpath && TARGET.xpath !== '//*') {
          try {
            const node = document.evaluate(TARGET.xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
            addCandidate(node && node.nodeType === 1 ? node : null, 'xpath_hint', 46);
          } catch (_) {}
        }

        if ((TARGET.x || TARGET.y) && Number.isFinite(TARGET.x) && Number.isFinite(TARGET.y)) {
          const px = Math.max(0, Math.round(TARGET.x));
          const py = Math.max(0, Math.round(TARGET.y));
          const point = document.elementFromPoint(px, py);
          addCandidate(point, 'point', 34);
          if (point && typeof point.closest === 'function') {
            addCandidate(point.closest('input,textarea,button,a,select,video,[role],[contenteditable=\"true\"]'), 'point_ancestor', 26);
          }
        }

        const poolSelectors = [
          'input,textarea,button,a,select,video,[role],[contenteditable=\"true\"]',
          '[aria-label],[placeholder],[title],[name],label'
        ];
        if (TARGET.tagName) {
          poolSelectors.push(TARGET.tagName);
        }
        if (targetRole === 'textbox') {
          poolSelectors.push('input,textarea,[role=\"textbox\"],[contenteditable=\"true\"]');
        }
        for (const sel of poolSelectors) {
          try {
            const nodes = document.querySelectorAll(sel);
            nodes.forEach((node) => addCandidate(node, 'heuristic_pool', 0));
          } catch (_) {}
        }

        if (!candidates.length) return { found: false };
        candidates.sort((a, b) => b.score - a.score);
        const best = candidates[0];
        if (!best || best.score < 24) return { found: false };

        let raw = Number(best.el.getAttribute(ID_ATTR) || '');
        if (!Number.isFinite(raw) || raw <= 0) {
          let candidate = Math.floor(Date.now() % 1000000000) + Math.floor(Math.random() * 10000);
          while (document.querySelector('[' + ID_ATTR + '=\"' + String(candidate) + '\"]')) {
            candidate += 1;
          }
          best.el.setAttribute(ID_ATTR, String(candidate));
          raw = candidate;
        }
        return {
          found: true,
          id: raw,
          matchStrategy: best.strategy || 'heuristic',
          score: best.score,
        };
      })()
    `

    const result = await this.runTool('browser_evaluate', { script })
    if (!result.success) return null
    const payload = this.extractEvaluateResult(result)
    if (!payload || typeof payload !== 'object') return null
    const found = this.readPath(payload as Record<string, unknown>, 'found') === true
    const id = this.asNumber(this.readPath(payload as Record<string, unknown>, 'id'))
    if (!found || id <= 0) return null
    const matchStrategy = this.asString(this.readPath(payload as Record<string, unknown>, 'matchStrategy')) || 'heuristic'
    return { id, matchStrategy: `hint_${matchStrategy}` }
  }

  private async executeElementActionFallback(
    action: BrowserScriptRunAction,
    actionType: 'click' | 'input' | 'select'
  ): Promise<{ success: boolean; error?: string }> {
    const selector = this.asString(this.readValue(action, 'selector'))
    const xpath = this.asString(this.readValue(action, 'xpath'))
    const tagName = this.asString(this.readValue(action, 'tag_name', 'tagName')).toLowerCase()
    const text = this.asString(this.readValue(action, 'text'))
    const x = this.asNumber(this.readValue(action, 'x'))
    const y = this.asNumber(this.readValue(action, 'y'))
    const inputValue = this.asString(this.readValue(action, 'value'))
    const selectLabel = this.asString(this.readValue(action, 'text'))

    const accessibility = this.readPath(action, 'accessibility') as Record<string, unknown> | undefined
    const accRole = this.asString(accessibility?.role).toLowerCase()
    const accName = this.asString(accessibility?.name)

    const rawAttrs = this.readValue(action, 'attrs')
    const attrs: Record<string, string> = {}
    if (rawAttrs && typeof rawAttrs === 'object' && !Array.isArray(rawAttrs)) {
      for (const [key, value] of Object.entries(rawAttrs as Record<string, unknown>)) {
        const normalizedKey = this.asString(key).trim()
        if (!normalizedKey) continue
        const normalizedValue = this.asString(value).trim()
        if (!normalizedValue) continue
        attrs[normalizedKey] = normalizedValue
      }
    }

    const script = `
      (() => {
        const TARGET = ${JSON.stringify({
          actionType,
          selector,
          xpath,
          tagName,
          text,
          x,
          y,
          role: accRole,
          name: accName,
          value: inputValue,
          label: selectLabel,
          attrs,
        })};

        const normalize = (value) => String(value || '').replace(/\\s+/g, ' ').trim().toLowerCase();
        const safeAttr = (el, key) => {
          try { return el.getAttribute(key) || ''; } catch (_) { return ''; }
        };
        const inferRole = (el) => {
          const role = safeAttr(el, 'role');
          if (role) return role.toLowerCase();
          const tag = (el.tagName || '').toLowerCase();
          if (tag === 'a') return 'link';
          if (tag === 'button') return 'button';
          if (tag === 'input' || tag === 'textarea') return 'textbox';
          if (tag === 'select') return 'combobox';
          return '';
        };
        const isVisible = (el) => {
          if (!el || !el.isConnected) return false;
          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden') return false;
          if (parseFloat(style.opacity || '1') <= 0.01) return false;
          const rect = el.getBoundingClientRect();
          return rect.width >= 2 && rect.height >= 2;
        };
        const getName = (el) => {
          const aria = safeAttr(el, 'aria-label');
          if (aria) return aria;
          const placeholder = safeAttr(el, 'placeholder');
          if (placeholder) return placeholder;
          const title = safeAttr(el, 'title');
          if (title) return title;
          return (el.textContent || '').trim();
        };
        const isEditable = (el) => {
          const tag = (el.tagName || '').toLowerCase();
          return tag === 'input' || tag === 'textarea' || el.isContentEditable || inferRole(el) === 'textbox';
        };
        const setInputValue = (el, value) => {
          const tag = (el.tagName || '').toLowerCase();
          if (el.isContentEditable) {
            el.textContent = value;
            return true;
          }
          if (tag === 'input') {
            const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
            if (desc && typeof desc.set === 'function') desc.set.call(el, value);
            else el.value = value;
            return true;
          }
          if (tag === 'textarea') {
            const desc = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
            if (desc && typeof desc.set === 'function') desc.set.call(el, value);
            else el.value = value;
            return true;
          }
          return false;
        };

        const normalizeName = normalize(TARGET.name);
        const normalizeText = normalize(TARGET.text);
        const targetRole = normalize(TARGET.role);
        const candidates = [];
        const seen = new Set();
        const addCandidate = (el, strategy, bonus = 0) => {
          if (!el || el.nodeType !== 1) return;
          if (seen.has(el)) return;
          seen.add(el);
          let score = bonus;
          const tag = (el.tagName || '').toLowerCase();
          const role = inferRole(el);
          const name = normalize(getName(el));
          const textValue = normalize(el.textContent || '');
          if (isVisible(el)) score += 8;
          if (TARGET.tagName && tag === TARGET.tagName) score += 24;
          if (targetRole && role === targetRole) score += 20;
          if (normalizeName) {
            if (name === normalizeName) score += 40;
            else if (name && (name.includes(normalizeName) || normalizeName.includes(name))) score += 26;
          }
          if (normalizeText) {
            if (textValue === normalizeText) score += 24;
            else if (textValue && (textValue.includes(normalizeText) || normalizeText.includes(textValue))) score += 16;
          }
          if (TARGET.actionType === 'input' && isEditable(el)) score += 18;
          if (TARGET.actionType === 'click' && typeof el.click === 'function') score += 10;

          const attrs = TARGET.attrs && typeof TARGET.attrs === 'object' ? TARGET.attrs : {};
          for (const key of Object.keys(attrs)) {
            const expected = normalize(attrs[key]);
            if (!expected) continue;
            const actual = normalize(safeAttr(el, key));
            if (!actual) continue;
            if (actual === expected) score += 14;
            else if (actual.includes(expected) || expected.includes(actual)) score += 8;
          }
          candidates.push({ el, score, strategy });
        };

        if (TARGET.actionType === 'input') {
          const active = document.activeElement;
          if (active && active.nodeType === 1) addCandidate(active, 'active_element', 34);
        }

        if (TARGET.selector && TARGET.selector !== 'unknown') {
          try {
            const list = document.querySelectorAll(TARGET.selector);
            if (list && list.length) {
              list.forEach((node, idx) => addCandidate(node, idx === 0 ? 'selector_first' : 'selector_list', idx === 0 ? 44 : 36));
            } else {
              addCandidate(document.querySelector(TARGET.selector), 'selector', 44);
            }
          } catch (_) {}
        }

        if (TARGET.xpath && TARGET.xpath !== '//*') {
          try {
            const node = document.evaluate(TARGET.xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
            addCandidate(node && node.nodeType === 1 ? node : null, 'xpath', 46);
          } catch (_) {}
        }

        if ((TARGET.x || TARGET.y) && Number.isFinite(TARGET.x) && Number.isFinite(TARGET.y)) {
          const px = Math.max(0, Math.round(TARGET.x));
          const py = Math.max(0, Math.round(TARGET.y));
          const point = document.elementFromPoint(px, py);
          addCandidate(point, 'point', 34);
          if (point && typeof point.closest === 'function') {
            addCandidate(point.closest('input,textarea,button,a,select,video,[role],[contenteditable="true"]'), 'point_ancestor', 28);
          }
        }

        const pool = [
          'input,textarea,button,a,select,video,[role],[contenteditable="true"]',
          '[aria-label],[placeholder],[title],[name],label'
        ];
        if (TARGET.tagName) pool.push(TARGET.tagName);
        if (targetRole === 'textbox') pool.push('input,textarea,[role="textbox"],[contenteditable="true"]');
        for (const sel of pool) {
          try {
            document.querySelectorAll(sel).forEach((node) => addCandidate(node, 'pool', 0));
          } catch (_) {}
        }

        if (!candidates.length) return { ok: false, error: 'fallback 未找到候选元素' };
        candidates.sort((a, b) => b.score - a.score);
        const best = candidates[0];
        if (!best || best.score < 24) return { ok: false, error: 'fallback 候选置信度不足' };
        let el = best.el;

        try {
          if (typeof el.scrollIntoView === 'function') {
            el.scrollIntoView({ block: 'center', inline: 'center' });
          }
        } catch (_) {}

        if (TARGET.actionType === 'click') {
          const eventOpts = { bubbles: true, cancelable: true, view: window };
          try {
            el.dispatchEvent(new MouseEvent('mouseover', eventOpts));
            el.dispatchEvent(new MouseEvent('mousedown', eventOpts));
            el.dispatchEvent(new MouseEvent('mouseup', eventOpts));
            if (typeof el.click === 'function') el.click();
            else el.dispatchEvent(new MouseEvent('click', eventOpts));
            return { ok: true, strategy: best.strategy, score: best.score };
          } catch (error) {
            return { ok: false, error: String(error && error.message ? error.message : error) };
          }
        }

        if (TARGET.actionType === 'input') {
          if (!isEditable(el) && typeof el.querySelector === 'function') {
            const inner = el.querySelector('input,textarea,[role="textbox"],[contenteditable="true"]');
            if (inner) el = inner;
          }
          if (!isEditable(el)) return { ok: false, error: 'fallback 找到元素但不可输入' };
          try {
            if (typeof el.focus === 'function') el.focus({ preventScroll: true });
            const written = setInputValue(el, String(TARGET.value || ''));
            if (!written) return { ok: false, error: 'fallback 输入赋值失败' };
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof el.blur === 'function') el.blur();
            return { ok: true, strategy: best.strategy, score: best.score };
          } catch (error) {
            return { ok: false, error: String(error && error.message ? error.message : error) };
          }
        }

        if (TARGET.actionType === 'select') {
          if ((el.tagName || '').toLowerCase() !== 'select' && typeof el.querySelector === 'function') {
            const innerSelect = el.querySelector('select');
            if (innerSelect) el = innerSelect;
          }
          if ((el.tagName || '').toLowerCase() !== 'select') return { ok: false, error: 'fallback 找到元素但不是 select' };
          try {
            const options = Array.from(el.options || []);
            const byValue = String(TARGET.value || '');
            const byLabel = String(TARGET.label || '');
            let target = null;
            if (byValue) target = options.find((opt) => String(opt.value) === byValue) || null;
            if (!target && byLabel) {
              target = options.find((opt) => String(opt.label || opt.textContent || '').trim() === byLabel) || null;
            }
            if (!target && options.length > 0) target = options[0];
            if (!target) return { ok: false, error: 'fallback select option 未找到' };
            el.value = target.value;
            target.selected = true;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            return { ok: true, strategy: best.strategy, score: best.score };
          } catch (error) {
            return { ok: false, error: String(error && error.message ? error.message : error) };
          }
        }

        return { ok: false, error: 'fallback 不支持的动作类型' };
      })()
    `

    const result = await this.runTool('browser_evaluate', { script })
    if (!result.success) return { success: false, error: this.toolError(result, 'fallback 执行失败') }
    const payload = this.extractEvaluateResult(result)
    if (!payload || typeof payload !== 'object') return { success: false, error: 'fallback 返回格式无效' }
    const ok = this.readPath(payload as Record<string, unknown>, 'ok') === true
    if (!ok) {
      const error = this.asString(this.readPath(payload as Record<string, unknown>, 'error')) || 'fallback 执行失败'
      return { success: false, error }
    }
    return { success: true }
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
    const stepDelayMsRaw = this.asNumber(this.readValue(input, 'stepDelayMs', 'step_delay_ms'))
    const stepDelayMs = Math.min(5000, Math.max(0, stepDelayMsRaw > 0 ? Math.floor(stepDelayMsRaw) : 350))
    const waitForPageReadyRaw = this.readValue(input, 'waitForPageReady', 'wait_for_page_ready')
    const waitForPageReady = waitForPageReadyRaw === undefined ? true : Boolean(waitForPageReadyRaw)
    const pageReadyTimeoutRaw = this.asNumber(this.readValue(input, 'pageReadyTimeoutMs', 'page_ready_timeout_ms'))
    const pageReadyStableRaw = this.asNumber(this.readValue(input, 'pageReadyStableMs', 'page_ready_stable_ms'))
    const pageReadyPollRaw = this.asNumber(this.readValue(input, 'pageReadyPollMs', 'page_ready_poll_ms'))
    const pageReadyTimeoutMs = Math.min(60000, Math.max(1000, pageReadyTimeoutRaw > 0 ? Math.floor(pageReadyTimeoutRaw) : 15000))
    const pageReadyStableMs = Math.min(5000, Math.max(100, pageReadyStableRaw > 0 ? Math.floor(pageReadyStableRaw) : 600))
    const pageReadyPollMs = Math.min(1000, Math.max(50, pageReadyPollRaw > 0 ? Math.floor(pageReadyPollRaw) : 150))
    return {
      closeOnFinish: Boolean(input?.closeOnFinish),
      stopOnError: Boolean(input?.stopOnError),
      maxStepRetry,
      stepDelayMs,
      showOverlayPanel: Boolean(input?.showOverlayPanel),
      openInNewTab: Boolean(input?.openInNewTab),
      waitForPageReady,
      pageReadyTimeoutMs,
      pageReadyStableMs,
      pageReadyPollMs,
    }
  }

  private async applyStepDelay(
    actionType: string,
    isLastStep: boolean,
    stepDelayMs: number,
    runState: ActiveRunState
  ): Promise<void> {
    if (isLastStep) return
    if (stepDelayMs <= 0) return
    if (actionType === 'wait' || actionType === 'sleep') return
    await this.sleep(stepDelayMs, runState)
  }

  private async waitForPageReady(
    reason: string,
    options: ScriptRunOptions,
    runState: ActiveRunState
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    if (!options.waitForPageReady) return { ok: true }

    const startedAt = Date.now()
    let stableSince = 0
    let lastHref = ''
    let lastReadyState = ''
    let lastError = ''

    while (Date.now() - startedAt <= options.pageReadyTimeoutMs) {
      this.throwIfAborted(runState)
      const result = await this.runTool('browser_evaluate', {
        script: `(() => ({
          readyState: document.readyState || 'loading',
          href: location.href || '',
          hasBody: Boolean(document.body)
        }))()`,
      })
      this.throwIfAborted(runState)

      if (!result.success) {
        lastError = this.toolError(result, '读取页面就绪状态失败')
      } else {
        const value = this.extractEvaluateResult(result) as Record<string, unknown> | undefined
        const readyState = this.asString(this.readPath(value, 'readyState')).toLowerCase()
        const href = this.asString(this.readPath(value, 'href'))
        const hasBody = Boolean(this.readPath(value, 'hasBody'))
        const domReady = hasBody && (readyState === 'interactive' || readyState === 'complete')

        lastReadyState = readyState || 'unknown'

        if (href && href !== lastHref) {
          lastHref = href
          stableSince = 0
        }

        if (domReady) {
          if (!stableSince) stableSince = Date.now()
          if (Date.now() - stableSince >= options.pageReadyStableMs) {
            return { ok: true }
          }
        } else {
          stableSince = 0
        }
      }

      await this.sleep(options.pageReadyPollMs, runState)
    }

    const timeoutSeconds = Math.round(options.pageReadyTimeoutMs / 1000)
    const detail = lastError || `readyState=${lastReadyState || 'unknown'}`
    return {
      ok: false,
      error: `${reason} 后等待页面就绪超时（${timeoutSeconds}s）：${detail}`,
    }
  }

  private async sleep(ms: number, runState?: ActiveRunState): Promise<void> {
    if (ms <= 0) return
    const endAt = Date.now() + ms
    while (Date.now() < endAt) {
      if (runState) {
        this.throwIfAborted(runState)
      }
      const remaining = endAt - Date.now()
      await new Promise<void>((resolve) => {
        setTimeout(resolve, Math.min(remaining, 100))
      })
    }
    if (runState) {
      this.throwIfAborted(runState)
    }
  }

  private normalizeVariables(input?: Record<string, string>): Record<string, string> {
    const result: Record<string, string> = {}
    if (!input || typeof input !== 'object') return result
    for (const [key, value] of Object.entries(input)) {
      result[key] = String(value)
    }
    const expanded = { ...result }
    for (let i = 0; i < 5; i += 1) {
      let changed = false
      for (const key of Object.keys(expanded)) {
        const next = this.resolveTemplate(expanded[key], expanded)
        if (next !== expanded[key]) {
          expanded[key] = next
          changed = true
        }
      }
      if (!changed) break
    }
    return expanded
  }

  private resolveActionVariables(action: BrowserScriptRunAction, variables: Record<string, string>): BrowserScriptRunAction {
    return this.resolveTemplateValue(action, variables) as BrowserScriptRunAction
  }

  private resolveTemplateValue(value: unknown, variables: Record<string, string>): unknown {
    if (typeof value === 'string') {
      return this.resolveTemplate(value, variables)
    }
    if (Array.isArray(value)) {
      return value.map((item) => this.resolveTemplateValue(item, variables))
    }
    if (value && typeof value === 'object') {
      const next: Record<string, unknown> = {}
      for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
        next[key] = this.resolveTemplateValue(item, variables)
      }
      return next
    }
    return value
  }

  private resolveTemplate(input: string, variables: Record<string, string>): string {
    if (!input) return ''
    let output = input
    const resolveKey = (rawKey: string): string | null => {
      const key = rawKey.trim()
      if (!key) return null
      if (Object.prototype.hasOwnProperty.call(variables, key)) {
        return variables[key]
      }
      return null
    }
    output = output.replace(/\$\{([^{}]+)\}/g, (_match, rawKey: string) => {
      const resolved = resolveKey(rawKey)
      return resolved === null ? _match : resolved
    })
    output = output.replace(/\{\{([^{}]+)\}\}/g, (_match, rawKey: string) => {
      const resolved = resolveKey(rawKey)
      return resolved === null ? _match : resolved
    })
    return output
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
    if (operator === 'contains') {
      return String(actual || '').includes(expected)
    }
    if (operator === 'not_contains') {
      return !String(actual || '').includes(expected)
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

  private getActionDisplayText(actionType: string): string {
    const actionTextMap: Record<string, string> = {
      click: '点击元素',
      input: '输入文本',
      select: '选择选项',
      navigate: '页面导航',
      wait: '等待加载',
      sleep: '延迟等待',
      extract_text: '提取文本',
      extract_html: '提取 HTML',
      extract_attribute: '提取属性',
      execute_js: '执行 JS',
      upload_file: '上传文件',
      scroll: '滚动页面',
      keyboard: '键盘事件',
      open_tab: '打开新标签页',
      switch_tab: '切换标签页',
      switch_active_tab: '切换到活跃标签页',
    }
    return actionTextMap[actionType] || `执行 ${actionType || 'unknown'}`
  }

  private throwIfAborted(runState: ActiveRunState): void {
    if (this.activeRunState !== runState || runState.aborted) {
      throw new Error('__script_run_aborted__')
    }
  }

  private isAbortError(error: unknown): boolean {
    return error instanceof Error && error.message === '__script_run_aborted__'
  }

  private emitOverlaySnapshot(snapshot: ScriptRunOverlaySnapshot): void {
    if (!this.emitOverlayState) return
    const cloned = {
      ...snapshot,
      steps: snapshot.steps.map((step) => ({ ...step })),
    }
    try {
      this.emitOverlayState(cloned)
    } catch (error) {
      console.warn('[ScriptRunner] 发送回放面板状态失败', error)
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
