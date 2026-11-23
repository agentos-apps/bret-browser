import type { WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import {
  AgentEventType,
  AgentOSSDK,
  ContentType,
  ModelTask,
  asJsonMap,
  ensureError,
  type AgentEvent,
  type AgentMessage,
  type AgentMessageChunk,
  type Capability,
  type Content,
  type FunctionCall,
  type HistoryTurnSummary,
  type ModelBillingType,
  type ModelSource,
  type ToolReturn,
  type UserTask,
} from 'agentos-sdk-ts'
import { getOpenToolFunctionsForSurface, type AgentSurface } from '../agent-runtime/toolRegistry'
import {
  getDocumentConverterFunctions,
  loadDocumentConverterOpenSpec,
  withTemporaryHtmlDocument,
  type DocumentConverterToolkit,
} from '../agent-runtime/documentConverterTool'
import { BRET_AGENTOS_APP_BUNDLE } from '../agent-runtime/appBundle'
import type { AgentExecutor } from './AgentExecutor'
import { LocalAgentDatabase, type LocalAgentSession } from './LocalAgentDatabase'
import { logMainError, logMainInfo, logMainWarn } from '../utils/logger'
import type { AgentPageContext } from '../../../shared/agentPageContext'
import type { BrowserSettings } from '../../../shared/contracts/browserSettings'

type MessageContext = {
  type?: string
  title?: string
  content?: string
  priority?: number
  ephemeral?: boolean
}

type ImageAttachment = {
  name?: string
  mimeType?: string
  dataUrl: string
}

type ModelListItem = {
  id: string
  name: string
  alias: string
  description?: string
  isRemote?: boolean
  isCustom?: boolean
  source?: ModelSource
  appBundleId?: string
  appName?: string
  isBenefitCard?: boolean
  benefitCardId?: string
  benefitCardName?: string
  billingType?: ModelBillingType
  contextWindowSize?: number
  isVisionLanguage: boolean
  supportsTextInference: boolean
}

type ActiveRun = {
  runId: string
  rootSessionId: string
  sender: WebContents
  surface: AgentSurface
  pageContext?: AgentPageContext
  aborted: boolean
  abortController: AbortController
  taskId?: string
  streamedAssistantText: string
  streamedReasoningText: string
}

type AgentRunSnapshot = {
  runId: string
  sessionId: string
  status: 'running' | 'done' | 'error' | 'aborted'
  assistantText: string
  reasoningText: string
  error?: string
  finishedAt?: number
}

type AgentToolCallStreamChunk = {
  type: 'tool_call'
  tool_call: {
    id?: string
    tool_name?: string
    status?: string
    message?: string
    instructions?: string
    arguments?: Record<string, unknown>
    result?: string
  }
  activity?: {
    id?: string
    text?: string
    status?: string
  }
}

type AgentTextStreamChunk = {
  type: 'message' | 'reasoning' | 'agent_result'
  content?: string
  mode?: 'append' | 'replace'
  sessionId?: string
  taskId?: string
  parentTaskId?: string
}

type AgentTaskStatusStreamChunk = {
  type: 'task_status'
  status: string
  taskId?: string
  error?: string
}

const DEFAULT_AGENTOS_BASE_URL = process.env.BRET_AGENTOS_BASE_URL || process.env.AGENTOS_BASE_URL || 'http://127.0.0.1:8888'
const FIRST_MODEL_PROGRESS_TIMEOUT_MS = 60_000

type AgentExecutionLimits = Pick<
  Capability,
  | 'maxLlmRequests'
  | 'maxToolRounds'
  | 'maxToolCalls'
  | 'maxConsecutiveIdenticalToolRounds'
  | 'maxTaskDurationSeconds'
>

const AGENT_EXECUTION_LIMITS = {
  sidebar: {
    maxLlmRequests: 64,
    maxToolRounds: 32,
    maxToolCalls: 96,
    maxConsecutiveIdenticalToolRounds: 3,
    maxTaskDurationSeconds: 600,
  },
  fullpage: {
    maxLlmRequests: 64,
    maxToolRounds: 32,
    maxToolCalls: 96,
    maxConsecutiveIdenticalToolRounds: 3,
    maxTaskDurationSeconds: 600,
  },
} satisfies Record<AgentSurface, AgentExecutionLimits>

function getAgentExecutionLimits(surface: AgentSurface): AgentExecutionLimits {
  return AGENT_EXECUTION_LIMITS[surface]
}

type LocalAgentServiceOptions = {
  getBrowserSettings?: () => BrowserSettings
  documentConverterToolkit?: DocumentConverterToolkit
  /**
   * UI prompt for takeScreenshot: copy / save / skip, styled like Agent sidebar modals.
   * When unset, takeScreenshot skips the prompt (same as "skip").
   */
  promptTakeScreenshotAction?: (
    dataUrl: string
  ) => Promise<{ choice: 'skip' | 'copy' | 'save' | 'cancel'; detail?: string; savedPath?: string }>
}

export class LocalAgentService {
  private readonly db = new LocalAgentDatabase()
  private readonly activeRuns = new Map<string, ActiveRun>()
  private readonly completedRuns = new Map<string, AgentRunSnapshot>()
  private sdkReadyPromise: Promise<void> | null = null

  constructor(
    private readonly executor: AgentExecutor,
    private readonly sdk: AgentOSSDK = new AgentOSSDK({ baseUrl: DEFAULT_AGENTOS_BASE_URL, receiveTimeout: 0 }),
    private readonly options: LocalAgentServiceOptions = {},
  ) {}

  async createSession(
    sourceUrl?: string,
    requestedSurface?: AgentSurface,
    pageContext?: AgentPageContext | null,
  ): Promise<LocalAgentSession> {
    await this.ensureSdkReady()
    const surface = requestedSurface || this.resolveSurface(sourceUrl)
    logMainInfo('LocalAgentService', '初始化会话能力', {
      sourceUrl,
      requestedSurface,
      surface,
      tools: getOpenToolFunctionsForSurface(surface).map((tool) => tool.name),
    })
    const sessionId = await this.initRemoteSession(surface)
    return this.db.createSession(sessionId, surface, surface === 'sidebar' ? pageContext : null)
  }

  listSessions(): LocalAgentSession[] {
    return this.db.listSessions()
  }

  getSession(sessionId: string): LocalAgentSession | null {
    return this.db.getSession(sessionId)
  }

  findLatestSessionForSite(siteKey: string): LocalAgentSession | null {
    return this.db.findLatestSessionBySiteKey(siteKey)
  }

  findSessionByBoundTabId(tabId: number): LocalAgentSession | null {
    return this.db.findSessionByBoundTabId(tabId)
  }

  bindSessionTab(sessionId: string, tabId: number | null): LocalAgentSession | null {
    return this.db.bindSessionTab(sessionId, tabId)
  }

  bindSessionContext(sessionId: string, pageContext?: AgentPageContext | null): LocalAgentSession | null {
    if (!pageContext) return this.db.getSession(sessionId)
    return this.db.bindSessionContext(sessionId, pageContext)
  }

  renameSession(sessionId: string, title: string): LocalAgentSession | null {
    return this.db.renameSession(sessionId, title)
  }

  async getHistorySummary(sessionId: string, page = 1, pageSize = 30): Promise<HistoryTurnSummary[]> {
    await this.ensureSdkReady()
    if (!this.db.getSession(sessionId)) return []
    return this.sdk.agentkit.historySummary({ sessionId, page, pageSize })
  }

  async getHistoryProcess(sessionId: string, originalTaskId: string, page = 1, pageSize = 50): Promise<AgentMessage[]> {
    await this.ensureSdkReady()
    if (!this.db.getSession(sessionId)) return []
    return this.sdk.agentkit.historyProcess({ sessionId, originalTaskId, page, pageSize })
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.ensureSdkReady()
    try {
      await this.sdk.agentkit.clear({ sessionId })
    } catch (error) {
      if (!isSessionExpiredError(error)) throw error
    }
    this.db.deleteSession(sessionId)
  }

  async listModels(): Promise<ModelListItem[]> {
    await this.ensureSdkReady()
    const models = await this.sdk.modelkit.listModelsByTask(ModelTask.chat)
    return models
      .map((model) => {
        const isVisionLanguage =
          Boolean(model.capabilities?.vision) ||
          (model.input ?? []).includes('image') ||
          (model.input ?? []).includes('video')
        return {
          id: model.id,
          name: model.name,
          alias: model.alias,
          description: model.description,
          isRemote: Boolean(model.isRemote),
          isCustom: Boolean(model.isCustom),
          source: model.source,
          appBundleId: model.appBundleId,
          appName: model.appName,
          isBenefitCard: model.isBenefitCard,
          benefitCardId: model.benefitCardId,
          benefitCardName: model.benefitCardName,
          billingType: model.billingType,
          contextWindowSize: model.contextWindowSize,
          isVisionLanguage,
          supportsTextInference: true,
        }
      })
  }

  async startRun(
    sender: WebContents,
    sourceUrl: string | undefined,
    requestedSurface: AgentSurface | undefined,
    pageContext: AgentPageContext | null | undefined,
    input: {
      sessionId: string
      message: string
      modelId?: string
      attachments?: ImageAttachment[]
      contexts?: MessageContext[]
      surface?: AgentSurface
    }
  ): Promise<{ runId: string; sessionId: string }> {
    await this.ensureSdkReady()
    const session = this.db.getSession(input.sessionId)
    if (!session) {
      throw new Error(`Session not found: ${input.sessionId}`)
    }

    const runId = randomUUID()
    const surface = requestedSurface || input.surface || session.surface || this.resolveSurface(sourceUrl)
    const title = session.title === '新聊天'
      ? input.message.trim()
        ? deriveSessionTitle(input.message)
        : input.attachments?.length
          ? '[图片]'
          : undefined
      : undefined
    if (surface === 'sidebar' && pageContext) {
      this.db.bindSessionContext(session.id, pageContext)
      if (typeof pageContext.tabId === 'number') {
        this.db.bindSessionTab(session.id, pageContext.tabId)
      }
    }
    this.db.touchSession(session.id, { title, updatedAt: Date.now() })
    logMainInfo('LocalAgentService', '启动会话运行', {
      sessionId: session.id,
      sourceUrl,
      requestedSurface,
      surface,
      ...(surface === 'sidebar' && pageContext ? { pageContext } : {}),
    })
    const activeRun: ActiveRun = {
      runId,
      rootSessionId: session.id,
      sender,
      surface,
      ...(surface === 'sidebar' && pageContext ? { pageContext } : {}),
      aborted: false,
      abortController: new AbortController(),
      streamedAssistantText: '',
      streamedReasoningText: '',
    }
    this.activeRuns.set(runId, activeRun)

    void this.runAgent(activeRun, input).finally(() => {
      this.activeRuns.delete(runId)
      this.db.touchSession(session.id, { updatedAt: Date.now() })
    })

    return {
      runId,
      sessionId: session.id,
    }
  }

  stopRun(runId?: string): { ok: boolean; stopped: boolean; runId: string | null } {
    if (runId) {
      const activeRun = this.activeRuns.get(runId)
      if (!activeRun) {
        return { ok: true, stopped: false, runId: null }
      }
      this.abortRun(activeRun)
      return { ok: true, stopped: true, runId }
    }

    const first = this.activeRuns.values().next().value as ActiveRun | undefined
    if (!first) {
      return { ok: true, stopped: false, runId: null }
    }
    this.abortRun(first)
    return { ok: true, stopped: true, runId: first.runId }
  }

  getRunSnapshot(runId: string): AgentRunSnapshot | null {
    const activeRun = this.activeRuns.get(runId)
    if (activeRun) {
      return this.buildRunSnapshot(activeRun, 'running')
    }

    this.pruneCompletedRuns()
    return this.completedRuns.get(runId) || null
  }

  private async ensureSdkReady(): Promise<void> {
    if (!this.sdkReadyPromise) {
      this.sdkReadyPromise = this.sdk.agentos.registerBundle(BRET_AGENTOS_APP_BUNDLE).then(() => undefined).catch((error) => {
        this.sdkReadyPromise = null
        throw error
      })
    }
    await this.sdkReadyPromise
  }

  private abortRun(activeRun: ActiveRun): void {
    activeRun.aborted = true
    activeRun.abortController.abort()
    void this.sdk.agentkit.stop({
      sessionId: activeRun.rootSessionId,
      taskId: activeRun.taskId,
    }).catch(() => undefined)
  }

  private async runAgent(
    activeRun: ActiveRun,
    input: {
      sessionId: string
      message: string
      modelId?: string
      attachments?: ImageAttachment[]
      contexts?: MessageContext[]
    }
  ): Promise<void> {
    const startedAt = Date.now()
    let receivedFirstEvent = false
    let receivedModelProgress = false
    let firstProgressTimedOut = false
    let firstProgressTimer: ReturnType<typeof setTimeout> | undefined
    try {
      const modelId = await this.getModelId(input.modelId)
      const userTask = this.buildUserTask(
        modelId,
        input.message,
        input.contexts,
        input.attachments,
        activeRun.pageContext,
      )

      const stream = await this.openChatStream(activeRun, userTask)
      firstProgressTimer = setTimeout(() => {
        if (receivedModelProgress || activeRun.aborted) return
        firstProgressTimedOut = true
        logMainWarn('LocalAgentService', '等待首个模型响应超时，停止会话运行', {
          runId: activeRun.runId,
          sessionId: activeRun.rootSessionId,
          taskId: activeRun.taskId,
          timeoutMs: FIRST_MODEL_PROGRESS_TIMEOUT_MS,
        })
        activeRun.abortController.abort()
        void this.sdk.agentkit.stop({
          sessionId: activeRun.rootSessionId,
          taskId: activeRun.taskId,
        }).catch(() => undefined)
      }, FIRST_MODEL_PROGRESS_TIMEOUT_MS)

      for await (const event of stream) {
        this.throwIfAborted(activeRun)
        if (!receivedFirstEvent) {
          receivedFirstEvent = true
          const waitMs = Date.now() - startedAt
          const log = waitMs >= 5000 ? logMainWarn : logMainInfo
          log('LocalAgentService', '收到首个会话流事件', {
            runId: activeRun.runId,
            sessionId: activeRun.rootSessionId,
            waitMs,
          })
        }
        if (!receivedModelProgress && this.isModelProgressEvent(event)) {
          receivedModelProgress = true
          if (firstProgressTimer) clearTimeout(firstProgressTimer)
          firstProgressTimer = undefined
          logMainInfo('LocalAgentService', '收到首个模型进展事件', {
            runId: activeRun.runId,
            sessionId: activeRun.rootSessionId,
            waitMs: Date.now() - startedAt,
          })
        }
        this.logRawAgentEvent(activeRun, event)

        if (event.agentEventType === AgentEventType.chunk) {
          this.handleAgentMessageChunk(activeRun, asJsonMap<AgentMessageChunk>(event.data))
          continue
        }

        if (event.agentEventType === AgentEventType.message) {
          this.handleAgentMessage(activeRun, asJsonMap<AgentMessage>(event.data))
          continue
        }

        if (event.agentEventType === AgentEventType.functionCall) {
          await this.handleFunctionCallEvent(activeRun, asJsonMap<Record<string, unknown>>(event.data))
        }
      }

      if (firstProgressTimedOut) {
        throw new Error(formatFirstModelProgressTimeout(FIRST_MODEL_PROGRESS_TIMEOUT_MS))
      }

      this.saveCompletedRun(activeRun, 'done')
      this.sendChunk(activeRun, { type: 'done' })
    } catch (error) {
      if (!receivedFirstEvent) {
        logMainWarn('LocalAgentService', '首个会话流事件前运行失败', {
          runId: activeRun.runId,
          sessionId: activeRun.rootSessionId,
          waitMs: Date.now() - startedAt,
          error: ensureError(error).message,
        })
      }
      if (activeRun.aborted) {
        this.saveCompletedRun(activeRun, 'aborted')
        this.sendChunk(activeRun, { type: 'error', error: '__agent_aborted__' })
        this.sendChunk(activeRun, { type: 'done' })
        return
      }

      const errorMessage = firstProgressTimedOut
        ? formatFirstModelProgressTimeout(FIRST_MODEL_PROGRESS_TIMEOUT_MS)
        : ensureError(error).message
      this.saveCompletedRun(activeRun, 'error', errorMessage)
      this.sendChunk(activeRun, {
        type: 'error',
        error: errorMessage,
      })
      this.sendChunk(activeRun, { type: 'done' })
    } finally {
      if (firstProgressTimer) clearTimeout(firstProgressTimer)
    }
  }

  private buildRunSnapshot(
    activeRun: ActiveRun,
    status: AgentRunSnapshot['status'],
    error?: string,
  ): AgentRunSnapshot {
    return {
      runId: activeRun.runId,
      sessionId: activeRun.rootSessionId,
      status,
      assistantText: activeRun.streamedAssistantText,
      reasoningText: activeRun.streamedReasoningText,
      ...(error ? { error } : {}),
      ...(status === 'running' ? {} : { finishedAt: Date.now() }),
    }
  }

  private saveCompletedRun(
    activeRun: ActiveRun,
    status: Exclude<AgentRunSnapshot['status'], 'running'>,
    error?: string,
  ): void {
    this.completedRuns.set(activeRun.runId, this.buildRunSnapshot(activeRun, status, error))
    this.pruneCompletedRuns()
  }

  private pruneCompletedRuns(): void {
    const cutoff = Date.now() - 5 * 60 * 1000
    for (const [runId, snapshot] of this.completedRuns) {
      if ((snapshot.finishedAt || 0) < cutoff) this.completedRuns.delete(runId)
    }
  }

  private async openChatStream(activeRun: ActiveRun, userTask: UserTask): Promise<AsyncGenerator<AgentEvent>> {
    return this.sdk.withAppAuthRetry((token) =>
      Promise.resolve(this.sdk.agentKit.chat(token, activeRun.rootSessionId, userTask, activeRun.abortController.signal))
    )
  }

  private isModelProgressEvent(event: AgentEvent): boolean {
    if (event.agentEventType === AgentEventType.functionCall) return true
    if (event.agentEventType !== AgentEventType.chunk && event.agentEventType !== AgentEventType.message) return false

    const payload = asJsonMap<Record<string, unknown>>(event.data)
    const type = String(payload.type || '').toLowerCase()
    const role = String(payload.role || '').toLowerCase()
    const to = String(payload.to || '').toLowerCase()
    const content = payload.part ?? payload.content

    if (type.includes('taskstatus')) {
      const status = this.extractTaskStatus(content).toLowerCase()
      return ['toolsstart', 'toolsdone', 'done', 'completed', 'error', 'exception', 'failed'].includes(status)
    }
    if (payload.completions && typeof payload.completions === 'object') return true
    if (role === 'assistant') return true
    if (type.includes('reason')) return Boolean(this.extractText(content) || payload.reasoningContent)
    return type.includes('text') && role === 'agent' && to === 'user' && Boolean(this.extractText(content))
  }

  private async initRemoteSession(surface: AgentSurface): Promise<string> {
    const capability = await this.buildCapability(surface)
    const response = await this.sdk.agentkit.initSession({ capability }) as { sessionId?: string }
    return typeof response?.sessionId === 'string' && response.sessionId.trim()
      ? response.sessionId.trim()
      : randomUUID()
  }

  private buildUserTask(
    modelId: string | undefined,
    currentMessage: string,
    contexts?: MessageContext[],
    attachments?: ImageAttachment[],
    pageContext?: AgentPageContext
  ): UserTask {
    const inheritedContextText = Array.isArray(contexts) && contexts.length > 0
      ? contexts
          .slice()
          .sort((a, b) => (b.priority || 0) - (a.priority || 0))
          .map((context) => {
            const title = context.title ? `${context.title}\n` : ''
            return `[Context:${context.type || 'generic'}]\n${title}${context.content || ''}`.trim()
          })
          .join('\n\n')
      : ''
    const pageContextText = buildPageContextPrompt(pageContext)
    const contextText = [pageContextText, inheritedContextText].filter(Boolean).join('\n\n')

    const content: Content[] = []
    if (currentMessage.trim()) {
      content.push({ type: ContentType.text, message: currentMessage })
    }

    for (const attachment of attachments || []) {
      if (typeof attachment?.dataUrl === 'string' && attachment.dataUrl.startsWith('data:image/')) {
        content.push({ type: ContentType.imageUrl, message: attachment.dataUrl })
      }
    }

    return {
      content,
      isChunk: true,
      extraSystemPrompt: contextText || undefined,
      llmConfig: modelId
        ? { modelId, supportsToolCall: true, supportsReasoning: true }
        : undefined,
    }
  }

  private async buildCapability(surface: AgentSurface): Promise<Capability> {
    const modelId = await this.getModelId()
    const isSidebar = surface === 'sidebar'
    const documentConverterOpenSpec = isSidebar
      ? await this.loadConfiguredDocumentConverter()
      : null
    const documentConverterFunctions = getDocumentConverterFunctions(documentConverterOpenSpec)
    return {
      ...getAgentExecutionLimits(surface),
      systemPrompt: [
        'You are Bret, a browser-side AI assistant.',
        'Answer general questions directly when they do not require browser interaction.',
        isSidebar
          ? 'When browser interaction or page-specific information is needed, use page tools instead of guessing.'
          : 'In fullpage mode, answer general questions directly. If browser interaction is needed, use only the provided entry tools to open a target page in a new tab. Do not assume sidebar mode will open automatically.',
        'Operate only on the active tab unless a tab switch is explicitly required.',
        buildPageReadingStrategyPrompt(isSidebar, Boolean(documentConverterOpenSpec)),
        isSidebar
          ? 'Prefer snapshot before clicking, typing, selecting, or any other DOM interaction.'
          : 'Do not pretend to operate on page elements from fullpage mode.',
        'Respond in the same language as the user.',
      ].join(' '),
      llmConfig: modelId
        ? { modelId, supportsToolCall: true, supportsReasoning: true }
        : undefined,
      callbackOpenTool: {
        opentool: JSON.stringify({
          opentool: '0.1.0',
          info: {
            title: 'Bret Browser Tools',
            version: '0.1.0',
            description: isSidebar
              ? 'Sidebar page tools provided by Bret.'
              : 'Fullpage navigation entry tools provided by Bret.',
          },
          functions: [
            ...getOpenToolFunctionsForSurface(surface),
            ...documentConverterFunctions,
          ],
        }),
      },
      enableThinking: true,
    }
  }

  private async loadConfiguredDocumentConverter() {
    const selectedToolId = this.options.getBrowserSettings?.().documentConverterToolId
    const toolkit = this.options.documentConverterToolkit
    if (!selectedToolId || !toolkit) return null

    try {
      return await loadDocumentConverterOpenSpec(toolkit, selectedToolId)
    } catch (error) {
      logMainError('LocalAgentService', '加载文档转换工具失败，继续创建无该工具的会话', error, {
        selectedToolId,
      })
      return null
    }
  }

  private resolveSurface(currentUrl?: string): AgentSurface {
    if (!currentUrl) return 'fullpage'
    try {
      const parsed = new URL(currentUrl)
      return parsed.searchParams.get('surface') === 'sidebar' ? 'sidebar' : 'fullpage'
    } catch {
      return 'fullpage'
    }
  }

  private handleAgentMessageChunk(activeRun: ActiveRun, chunk: AgentMessageChunk): void {
    if (chunk.taskId) {
      activeRun.taskId = chunk.taskId
    }

    const type = String(chunk.type || '')
    const loweredType = type.toLowerCase()
    const role = String(chunk.role || '').toLowerCase()
    const to = String(chunk.to || '').toLowerCase()
    const text = this.extractText(chunk.part)

    if (loweredType.includes('taskstatus')) {
      const status = this.extractTaskStatus(chunk.part)
      if (status) {
        this.sendTaskStatus(activeRun, status, chunk.taskId, extractTaskError(chunk.part))
      }
      return
    }

    if (loweredType.includes('reason')) {
      if (text) {
        activeRun.streamedReasoningText += text
        this.sendTextChunk(activeRun, 'reasoning', text, 'append', {
          sessionId: chunk.sessionId,
          taskId: chunk.taskId,
          parentTaskId: chunk.parentTaskId,
        })
      }
      return
    }

    if (loweredType.includes('text') && role === 'agent' && to === 'user' && text && !this.shouldSuppressAgentText(loweredType, text)) {
      const isChildResult = isChildAgentOutput(chunk.sessionId, chunk.parentTaskId, activeRun.rootSessionId)
      if (!isChildResult) activeRun.streamedAssistantText += text
      this.sendTextChunk(activeRun, isChildResult ? 'agent_result' : 'message', text, 'append', {
        sessionId: chunk.sessionId,
        taskId: chunk.taskId,
        parentTaskId: chunk.parentTaskId,
      })
      return
    }

    return
  }

  private handleAgentMessage(activeRun: ActiveRun, message: AgentMessage): void {
    if (message.taskId) {
      activeRun.taskId = message.taskId
    }

    const totalTokens = message.completions?.usage?.totalTokens
    if (typeof totalTokens === 'number' && Number.isFinite(totalTokens)) {
      const usageChunk: Record<string, unknown> = {
        type: 'usage',
        usage: { totalTokens },
      }
      const actualModel = typeof message.completions?.model === 'string' ? message.completions.model.trim() : ''
      if (actualModel) {
        usageChunk.actualModelId = actualModel
      }
      this.sendChunk(activeRun, usageChunk)
    }

    const type = String(message.type || '')
    const loweredType = type.toLowerCase()
    const role = String(message.role || '').toLowerCase()
    const to = String(message.to || '').toLowerCase()
    const reasoningText = typeof message.reasoningContent === 'string' ? message.reasoningContent : ''
    const contentText = this.extractText(message.content)

    if (loweredType.includes('taskstatus')) {
      const status = this.extractTaskStatus(message.content)
      if (status) {
        this.sendTaskStatus(activeRun, status, message.taskId, extractTaskError(message.content))
      }
      return
    }

    if (reasoningText && loweredType.includes('reason') && !this.shouldSuppressAgentText(loweredType, reasoningText)) {
      if (reasoningText !== activeRun.streamedReasoningText) {
        activeRun.streamedReasoningText = reasoningText
        this.sendTextChunk(activeRun, 'reasoning', reasoningText, 'replace', {
          sessionId: message.sessionId,
          taskId: message.taskId,
          parentTaskId: message.parentTaskId,
        })
      }
      return
    }

    if (loweredType.includes('reason')) {
      if (contentText && !this.shouldSuppressAgentText(loweredType, contentText)) {
        if (contentText !== activeRun.streamedReasoningText) {
          activeRun.streamedReasoningText = contentText
          this.sendTextChunk(activeRun, 'reasoning', contentText, 'replace', {
            sessionId: message.sessionId,
            taskId: message.taskId,
            parentTaskId: message.parentTaskId,
          })
        }
      }
      return
    }

    if (loweredType.includes('text') && role === 'agent' && to === 'user' && contentText && !this.shouldSuppressAgentText(loweredType, contentText)) {
      const isChildResult = isChildAgentOutput(message.sessionId, message.parentTaskId, activeRun.rootSessionId)
      if (isChildResult) {
        this.sendTextChunk(activeRun, 'agent_result', contentText, 'replace', {
          sessionId: message.sessionId,
          taskId: message.taskId,
          parentTaskId: message.parentTaskId,
        })
      } else if (contentText !== activeRun.streamedAssistantText) {
        activeRun.streamedAssistantText = contentText
        this.sendTextChunk(activeRun, 'message', contentText, 'replace', {
          sessionId: message.sessionId,
          taskId: message.taskId,
          parentTaskId: message.parentTaskId,
        })
      }
    }
  }

  private async handleFunctionCallEvent(activeRun: ActiveRun, payload: Record<string, unknown>): Promise<void> {
    const functionCallJson = payload.functionCall
    if (!functionCallJson || typeof functionCallJson !== 'object' || Array.isArray(functionCallJson)) {
      throw new TypeError('Invalid functionCall event payload: missing functionCall object.')
    }

    const functionCall = functionCallJson as FunctionCall
    const callbackSessionId = resolveEventSessionId(payload, activeRun.rootSessionId)
    const args = functionCall.arguments && typeof functionCall.arguments === 'object' && !Array.isArray(functionCall.arguments)
      ? functionCall.arguments as Record<string, unknown>
      : {}
    const compactArgs = compactJson(args)
    const callText = `-> ${functionCall.name}: ${compactArgs}`

    this.sendToolActivity(activeRun, {
      id: functionCall.id,
      tool_name: functionCall.name,
      status: 'calling',
      arguments: args,
    }, callText)

    const documentConverter = await this.callConfiguredDocumentConverter(functionCall, args)
    const targetTabId = activeRun.surface === 'sidebar' && typeof activeRun.pageContext?.tabId === 'number'
      ? activeRun.pageContext.tabId
      : null
    this.executor.setToolTargetTabId(targetTabId)
    let browserToolResult: Awaited<ReturnType<AgentExecutor['executeTool']>> | null = null
    try {
      browserToolResult = documentConverter
        ? null
        : await this.executor.executeTool({
            name: functionCall.name as any,
            args,
          })
    } finally {
      this.executor.setToolTargetTabId(null)
    }
    let callbackResult: unknown = documentConverter
      ? documentConverter.result
      : normalizeToolResultForCallback(browserToolResult)
    let agentVisibleResult: unknown = documentConverter
      ? summarizeStructuredValue(documentConverter.result, {
          maxDepth: 4,
          maxItems: 12,
          maxStringLength: 600,
        })
      : sanitizeToolResultForAgent(browserToolResult)
    const succeeded = documentConverter ? documentConverter.success : Boolean(browserToolResult?.success)
    const errorMessage = documentConverter?.errorMessage || browserToolResult?.error?.message

    if (
      !documentConverter &&
      functionCall.name === 'takeScreenshot' &&
      succeeded &&
      browserToolResult &&
      typeof browserToolResult === 'object' &&
      !Array.isArray(browserToolResult) &&
      (browserToolResult as { success?: boolean }).success === true
    ) {
      const dataUrl = extractFirstPngDataUrl((browserToolResult as { attachments?: unknown }).attachments)
      if (dataUrl && this.options.promptTakeScreenshotAction) {
        const action = await this.options.promptTakeScreenshotAction(dataUrl)
        const extra: Record<string, unknown> = { userScreenshotAction: action }
        if (callbackResult && typeof callbackResult === 'object' && !Array.isArray(callbackResult)) {
          callbackResult = { ...(callbackResult as Record<string, unknown>), ...extra }
        }
        if (agentVisibleResult && typeof agentVisibleResult === 'object' && !Array.isArray(agentVisibleResult)) {
          agentVisibleResult = { ...(agentVisibleResult as Record<string, unknown>), ...extra }
        }
      }
    }

    await this.sdk.agentkit.callback({
      sessionId: callbackSessionId,
      toolReturn: {
        id: functionCall.id,
        result: callbackResult,
      } as ToolReturn,
    })

    const resultText = `<- ${compactJson(agentVisibleResult)}`
    this.sendToolActivity(activeRun, {
      id: functionCall.id,
      tool_name: functionCall.name,
      status: succeeded ? 'completed' : 'failed',
      arguments: args,
      result: JSON.stringify(agentVisibleResult),
      message: succeeded ? '调用成功' : errorMessage || '调用失败',
    }, resultText)
  }

  private async callConfiguredDocumentConverter(
    functionCall: FunctionCall,
    args: Record<string, unknown>,
  ): Promise<{ result: unknown; success: boolean; errorMessage?: string } | null> {
    if (functionCall.name !== 'convert') return null

    const toolId = this.options.getBrowserSettings?.().documentConverterToolId?.trim()
    const toolkit = this.options.documentConverterToolkit
    if (!toolId || !toolkit) {
      const errorMessage = 'Configured document converter is unavailable.'
      return { result: { error: errorMessage }, success: false, errorMessage }
    }

    try {
      const page = await this.executor.serializeCurrentPageHtml()
      if (!page) {
        const errorMessage = 'The active page HTML is unavailable.'
        return { result: { error: errorMessage }, success: false, errorMessage }
      }

      const maxChars = typeof args.maxChars === 'number' && Number.isInteger(args.maxChars)
        ? args.maxChars
        : undefined
      const result = await withTemporaryHtmlDocument(page.html, (source) => toolkit.callTool(toolId, {
        id: functionCall.id,
        name: functionCall.name,
        arguments: {
          source,
          sourceType: 'local',
          ...(maxChars === undefined ? {} : { maxChars }),
        },
      }))
      const errorMessage = readExternalToolFailure(result)
      return {
        result: exposeLoadedPageSource(result, page.url, page.title),
        success: !errorMessage,
        ...(errorMessage ? { errorMessage } : {}),
      }
    } catch (error) {
      const errorMessage = ensureError(error).message
      return {
        result: { error: errorMessage },
        success: false,
        errorMessage,
      }
    }
  }

  private sendToolActivity(
    activeRun: ActiveRun,
    toolCall: AgentToolCallStreamChunk['tool_call'],
    text: string
  ): void {
    this.sendChunk(activeRun, {
      type: 'tool_call',
      tool_call: toolCall,
      activity: {
        id: toolCall.id,
        text,
        status: toolCall.status,
      },
    })
  }

  private sendTaskStatus(activeRun: ActiveRun, status: string, taskId?: string, error?: string): void {
    const normalizedStatus = status.toLowerCase()
    if (normalizedStatus === 'error' || normalizedStatus === 'exception' || normalizedStatus === 'failed') {
      logMainWarn('LocalAgentService', 'AgentOS 会话任务失败', {
        runId: activeRun.runId,
        sessionId: activeRun.rootSessionId,
        taskId,
        status,
        error: error || 'task_failed',
      })
    }
    const chunk: AgentTaskStatusStreamChunk = {
      type: 'task_status',
      status,
      ...(taskId ? { taskId } : {}),
      ...(error ? { error } : {}),
    }
    this.sendChunk(activeRun, chunk)
  }

  private sendTextChunk(
    activeRun: ActiveRun,
    type: AgentTextStreamChunk['type'],
    content: string,
    mode: AgentTextStreamChunk['mode'],
    metadata: Pick<AgentTextStreamChunk, 'sessionId' | 'taskId' | 'parentTaskId'> = {},
  ): void {
    const chunk: AgentTextStreamChunk = { type, content, mode, ...metadata }
    this.sendChunk(activeRun, chunk)
  }

  private extractText(value: unknown): string {
    if (typeof value === 'string') {
      return value
    }
    if (Array.isArray(value)) {
      return value.map((item) => this.extractText(item)).join('')
    }
    if (!value || typeof value !== 'object') {
      return ''
    }

    const record = value as Record<string, unknown>
    if (typeof record.message === 'string') return record.message
    if (typeof record.text === 'string') return record.text
    if (typeof record.content === 'string') return record.content
    if (typeof record.reasoningContent === 'string') return record.reasoningContent
    if (typeof record.delta === 'string') return record.delta
    if (typeof record.value === 'string') return record.value
    if (typeof record.outputText === 'string') return record.outputText
    if (typeof record.reasoning === 'string') return record.reasoning
    if (record.part !== undefined) return this.extractText(record.part)
    if (record.content !== undefined) return this.extractText(record.content)
    if (record.delta !== undefined) return this.extractText(record.delta)
    if (record.value !== undefined) return this.extractText(record.value)

    for (const nested of Object.values(record)) {
      const text = this.extractText(nested)
      if (text) return text
    }
    return ''
  }

  private shouldSuppressAgentText(messageType: string, text: string): boolean {
    const loweredType = String(messageType || '').toLowerCase()
    if (
      loweredType.includes('taskstatus') ||
      loweredType.includes('planning') ||
      loweredType.includes('functioncall') ||
      loweredType.includes('systemprompt') ||
      loweredType.includes('usertask')
    ) {
      return true
    }

    const normalized = String(text || '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()

    if (!normalized) {
      return true
    }

    const looksLikeSystemPrompt =
      normalized.includes('you are bret, a browser-side ai assistant') &&
      normalized.includes('respond in the same language as the user') &&
      (
        normalized.includes('answer general questions directly when they do not require browser interaction') ||
        normalized.includes('when browser interaction or page-specific information is needed, use page tools instead of guessing') ||
        normalized.includes('if browser interaction is needed, use only the provided entry tools to open a target page in a new tab. do not assume sidebar mode will open automatically.')
      )

    if (looksLikeSystemPrompt) {
      return true
    }

    return normalized.startsWith('[user request]') || normalized.startsWith('[context:')
  }

  private extractTaskStatus(value: unknown): string {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return ''
    }
    const record = value as Record<string, unknown>
    return typeof record.status === 'string' ? record.status : ''
  }

  private async getModelId(selectedModelId?: string): Promise<string | undefined> {
    if (selectedModelId && selectedModelId.trim()) {
      return selectedModelId.trim()
    }

    const preferred = process.env.BRET_AGENTOS_MODEL || process.env.AGENTOS_MODEL
    if (preferred && preferred.trim()) {
      return preferred.trim()
    }

    return undefined
  }

  private sendChunk(activeRun: ActiveRun, chunk: Record<string, unknown>): void {
    if (activeRun.sender.isDestroyed()) {
      return
    }
    activeRun.sender.send('agent:stream-event', {
      runId: activeRun.runId,
      chunk,
    })
  }

  private throwIfAborted(activeRun: ActiveRun): void {
    if (activeRun.aborted) {
      throw new Error('__agent_aborted__')
    }
  }

  private logRawAgentEvent(
    activeRun: ActiveRun,
    event: {
      agentEventType?: string
      data?: unknown
    }
  ): void {
    try {
      const rawData = event?.data
      const parsed = typeof rawData === 'string' ? safeJsonParse(rawData) : rawData
      const parsedRecord = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed as Record<string, unknown>
        : null
      const summary = parsedRecord
        ? {
            agentEventType: event?.agentEventType,
            runId: activeRun.runId,
            sessionId: activeRun.rootSessionId,
            type: typeof parsedRecord.type === 'string' ? parsedRecord.type : undefined,
            role: typeof parsedRecord.role === 'string' ? parsedRecord.role : undefined,
            to: typeof parsedRecord.to === 'string' ? parsedRecord.to : undefined,
            taskId: typeof parsedRecord.taskId === 'string' ? parsedRecord.taskId : undefined,
            data: summarizeEventForLog(parsedRecord),
          }
        : {
            agentEventType: event?.agentEventType,
            runId: activeRun.runId,
            sessionId: activeRun.rootSessionId,
            data: summarizeEventForLog(parsed),
          }

      console.info('[AgentOS stream]', JSON.stringify(summary, null, 2))
    } catch (error) {
      console.info('[AgentOS stream]', {
        agentEventType: event?.agentEventType,
        runId: activeRun.runId,
        sessionId: activeRun.rootSessionId,
        logError: ensureError(error).message,
      })
    }
  }
}

function compactJson(value: unknown): string {
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function normalizeToolResultForCallback(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value

  const source = value as Record<string, unknown>
  const success = source.success
  const normalized: Record<string, unknown> = {}

  if (success === true) {
    normalized.ok = true
  }

  if (source.error !== undefined) {
    normalized.error = summarizeStructuredValue(source.error, {
      maxDepth: 4,
      maxItems: 12,
      maxStringLength: 1200,
    })
  }
  if (source.extracted_content !== undefined) {
    normalized.extracted_content = summarizeStructuredValue(source.extracted_content, {
      maxDepth: 1,
      maxItems: 1,
      maxStringLength: 3200,
    })
  }
  if (source.attachments !== undefined) {
    normalized.attachments = summarizeStructuredValue(source.attachments, {
      maxDepth: 2,
      maxItems: 8,
      maxStringLength: 500,
    })
  }
  if (source.metadata !== undefined) {
    normalized.metadata = summarizeMetadata(source.metadata, {
      maxDepth: 4,
      maxItems: 12,
      maxStringLength: 800,
      pageContentLength: 1200,
    })
  }

  return Object.keys(normalized).length ? normalized : value
}

function sanitizeToolResultForAgent(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value

  const source = value as Record<string, unknown>
  const sanitized: Record<string, unknown> = {}

  for (const [key, entry] of Object.entries(source)) {
    if ((key === 'success' || key === 'ok') && entry === true) continue
    if ((key === 'success' || key === 'ok') && entry === false) continue
    if (entry === undefined) continue
    if (key === 'metadata') {
      sanitized[key] = summarizeMetadata(entry, {
        maxDepth: 3,
        maxItems: 8,
        maxStringLength: 240,
        pageContentLength: 240,
      })
      continue
    }
    sanitized[key] = summarizeStructuredValue(entry, {
      maxDepth: 3,
      maxItems: 8,
      maxStringLength: key === 'extracted_content' ? 600 : 240,
    })
  }

  return sanitized
}

function summarizeMetadata(
  value: unknown,
  options: {
    maxDepth: number
    maxItems: number
    maxStringLength: number
    pageContentLength: number
  }
): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return summarizeStructuredValue(value, options)
  }

  const source = value as Record<string, unknown>
  const normalized: Record<string, unknown> = {}

  for (const [key, entry] of Object.entries(source)) {
    if (entry === undefined) continue
    if (key === 'page') {
      normalized[key] = summarizePageSnapshot(entry, options)
      continue
    }
    normalized[key] = summarizeStructuredValue(entry, options)
  }

  return normalized
}

function summarizePageSnapshot(
  value: unknown,
  options: {
    maxDepth: number
    maxItems: number
    maxStringLength: number
    pageContentLength: number
  }
): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return summarizeStructuredValue(value, options)
  }

  const page = value as Record<string, unknown>
  const summary: Record<string, unknown> = {}

  if (typeof page.url === 'string' && page.url) summary.url = page.url
  if (typeof page.title === 'string' && page.title) summary.title = page.title
  if (page.content !== undefined) {
    summary.contentPreview = summarizeStructuredValue(page.content, {
      ...options,
      maxDepth: 1,
      maxItems: 1,
      maxStringLength: options.pageContentLength,
    })
  }
  if (Array.isArray(page.elements)) summary.elementCount = page.elements.length
  if (Array.isArray(page.frames)) summary.frameCount = page.frames.length
  if (page.viewport !== undefined) {
    summary.viewport = summarizeStructuredValue(page.viewport, {
      ...options,
      maxDepth: 2,
      maxItems: 6,
    })
  }
  if (page.scroll !== undefined) {
    summary.scroll = summarizeStructuredValue(page.scroll, {
      ...options,
      maxDepth: 2,
      maxItems: 6,
    })
  }
  if (page.activeModal !== undefined && page.activeModal !== null) {
    summary.activeModal = summarizeStructuredValue(page.activeModal, {
      ...options,
      maxDepth: 2,
      maxItems: 6,
    })
  }
  if (page.pageRevision !== undefined) {
    summary.pageRevision = page.pageRevision
  }

  return summary
}

function summarizeStructuredValue(
  value: unknown,
  options: {
    maxDepth: number
    maxItems: number
    maxStringLength: number
  },
  depth = 0
): unknown {
  if (typeof value === 'string') {
    return truncateText(value, options.maxStringLength)
  }
  if (value === null || value === undefined) {
    return value
  }
  if (typeof value !== 'object') {
    return value
  }
  if (depth >= options.maxDepth) {
    return '[truncated]'
  }
  if (Array.isArray(value)) {
    return value
      .slice(0, options.maxItems)
      .map((item) => summarizeStructuredValue(item, options, depth + 1))
  }

  const entries = Object.entries(value as Record<string, unknown>).slice(0, options.maxItems)
  const normalized: Record<string, unknown> = {}
  for (const [key, entry] of entries) {
    if (entry === undefined) continue
    normalized[key] = summarizeStructuredValue(entry, options, depth + 1)
  }
  return normalized
}

function truncateText(value: string, maxLength: number): string {
  const normalized = String(value || '')
  if (normalized.length <= maxLength) return normalized
  return `${normalized.slice(0, maxLength)}… [truncated ${normalized.length - maxLength} chars]`
}

function readExternalToolFailure(value: unknown): string | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const code = typeof record.code === 'number' ? record.code : undefined
  const message = typeof record.message === 'string' ? record.message.trim() : ''
  if (code !== undefined && code >= 400) return message || `Tool failed with code ${code}.`
  if (typeof record.error === 'string' && record.error.trim()) return record.error.trim()
  if (record.error && typeof record.error === 'object' && !Array.isArray(record.error)) {
    const nested = record.error as Record<string, unknown>
    const nestedMessage = typeof nested.message === 'string' ? nested.message.trim() : ''
    const nestedCode = typeof nested.code === 'string' || typeof nested.code === 'number'
      ? String(nested.code)
      : ''
    return [nestedCode, nestedMessage].filter(Boolean).join(': ') || 'Tool execution failed.'
  }
  return undefined
}

function exposeLoadedPageSource(value: unknown, url: string, title: string): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  const record = value as Record<string, unknown>
  if (readExternalToolFailure(record)) return value
  return {
    ...record,
    source: url,
    sourceType: 'loaded-page',
    metadata: {
      ...(record.metadata && typeof record.metadata === 'object' && !Array.isArray(record.metadata)
        ? record.metadata as Record<string, unknown>
        : {}),
      title,
      capturedFromLoadedPage: true,
    },
  }
}

function summarizeEventForLog(value: unknown): unknown {
  return summarizeMetadata(value, {
    maxDepth: 4,
    maxItems: 12,
    maxStringLength: 500,
    pageContentLength: 400,
  })
}

function safeJsonParse(value: string): unknown {
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

function resolveEventSessionId(payload: Record<string, unknown>, rootSessionId: string): string {
  return typeof payload.sessionId === 'string' && payload.sessionId.trim()
    ? payload.sessionId.trim()
    : rootSessionId
}

function isChildAgentOutput(sessionId: unknown, parentTaskId: unknown, rootSessionId: string): boolean {
  const normalizedSessionId = typeof sessionId === 'string' ? sessionId.trim() : ''
  const normalizedParentTaskId = typeof parentTaskId === 'string' ? parentTaskId.trim() : ''
  return Boolean(
    normalizedParentTaskId ||
    (normalizedSessionId && normalizedSessionId !== rootSessionId),
  )
}

function extractTaskError(value: unknown): string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ''
  const record = value as Record<string, unknown>
  if (typeof record.error === 'string' && record.error.trim()) return record.error.trim()
  if (typeof record.message === 'string' && record.message.trim()) return record.message.trim()

  const description = record.description
  if (typeof description === 'string' && description.trim()) return description.trim()
  if (!description || typeof description !== 'object' || Array.isArray(description)) return ''

  const details = description as Record<string, unknown>
  if (typeof details.message === 'string' && details.message.trim()) return details.message.trim()
  const code = typeof details.code === 'string' && details.code.trim() ? details.code.trim() : 'task_failed'
  const fields = ['limit', 'configured', 'observed']
    .filter((key) => details[key] !== undefined && details[key] !== null && String(details[key]).trim())
    .map((key) => `${key}=${String(details[key])}`)
  return fields.length ? `${code} (${fields.join(', ')})` : code
}

function formatFirstModelProgressTimeout(timeoutMs: number): string {
  return `model_first_response_timeout (no model output within ${Math.round(timeoutMs / 1000)} seconds)`
}

function deriveSessionTitle(message: string): string {
  const firstLine = message
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean) || '新聊天'
  return firstLine.length > 20 ? `${firstLine.slice(0, 20)}…` : firstLine
}

function buildPageContextPrompt(pageContext?: AgentPageContext): string {
  if (!pageContext?.url || !pageContext.siteKey) return ''
  return [
    '[Current browser context — authoritative for this turn]',
    ...(typeof pageContext.tabId === 'number' ? [`TabId: ${pageContext.tabId}`] : []),
    `URL: ${pageContext.url}`,
    `Domain: ${pageContext.siteKey}`,
    ...(pageContext.title ? [`Title: ${pageContext.title}`] : []),
    '',
    'The page context above is current for this request. Do not assume that the website from an earlier turn is still active.',
  ].join('\n')
}

function buildPageReadingStrategyPrompt(isSidebar: boolean, hasDocumentConverter: boolean): string {
  if (!isSidebar) {
    return 'Fullpage mode does not have direct access to the current page content.'
  }
  if (!hasDocumentConverter) {
    return 'Use snapshot when current page content is needed.'
  }
  return [
    'When current page content is needed, choose exactly one primary reading method.',
    'For article or document-style content, prefer the MarkItDown convert function; Bret will convert the HTML already loaded in the active tab without fetching its URL again. Use a bounded maxChars appropriate to the task to save tokens and context.',
    'Use snapshot instead for DOM-specific details, stable element IDs, or any follow-up interaction.',
    'Do not call both reading methods unless the first one fails or lacks required information; if convert reports that the loaded page HTML is unavailable, immediately fall back to snapshot.',
  ].join(' ')
}

function extractFirstPngDataUrl(attachments: unknown): string | null {
  if (!Array.isArray(attachments)) return null
  for (const item of attachments) {
    if (typeof item === 'string' && item.startsWith('data:image/png;base64,')) return item
  }
  return null
}

function isSessionExpiredError(error: unknown): boolean {
  const message = ensureError(error).message
  const normalized = String(message || '').toLowerCase()
  const status = typeof (error as { status?: unknown } | null)?.status === 'number'
    ? Number((error as { status?: number }).status)
    : null
  const nestedError = typeof (error as { data?: { error?: unknown } } | null)?.data?.error === 'string'
    ? String((error as { data?: { error?: string } }).data?.error || '')
    : ''
  const combined = `${normalized}\n${nestedError.toLowerCase()}`

  if (
    combined.includes('session expired') ||
    combined.includes('session timeout') ||
    combined.includes('session not found') ||
    combined.includes('invalid session') ||
    combined.includes('会话过期') ||
    combined.includes('会话已过期')
  ) {
    return true
  }

  return (status === 404 || status === 502) &&
    combined.includes('status code of 404')
}

export const __testables = {
  FIRST_MODEL_PROGRESS_TIMEOUT_MS,
  getAgentExecutionLimits,
  extractTaskError,
  formatFirstModelProgressTimeout,
  buildPageContextPrompt,
  buildPageReadingStrategyPrompt,
  isChildAgentOutput,
  isSessionExpiredError,
  normalizeToolResultForCallback,
  readExternalToolFailure,
  exposeLoadedPageSource,
  resolveEventSessionId,
  sanitizeToolResultForAgent,
}
