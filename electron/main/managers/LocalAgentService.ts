import type { WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import {
  AgentEventType,
  AgentOSSDK,
  ContentType,
  asJsonMap,
  ensureError,
  type AgentMessage,
  type AgentMessageChunk,
  type Capability,
  type Content,
  type FunctionCall,
  type ToolReturn,
  type UserTask,
} from 'agentos-sdk-ts'
import type { AgentExecutor } from './AgentExecutor'
import { LocalAgentDatabase } from './LocalAgentDatabase'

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
  contextWindowSize?: number
  isVisionLanguage: boolean
  supportsTextInference: boolean
}

type CompletionUsage = {
  totalTokens?: number
}

type SessionSnapshot = {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messages: unknown[]
}

type ActiveRun = {
  runId: string
  sessionId: string
  sender: WebContents
  aborted: boolean
  abortController: AbortController
  taskId?: string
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

type AgentTaskStatusStreamChunk = {
  type: 'task_status'
  status: string
  taskId?: string
  error?: string
}

type JsonSchema = {
  type?: string | string[]
  description?: string
  properties?: Record<string, JsonSchema>
  items?: JsonSchema
  enum?: unknown[]
  required?: string[]
  additionalProperties?: boolean
}

type AgentSurface = 'sidebar' | 'fullpage'

const DEFAULT_AGENTOS_BASE_URL = process.env.BRET_AGENTOS_BASE_URL || process.env.AGENTOS_BASE_URL || 'http://127.0.0.1:8888'
const DEFAULT_AGENTOS_BUNDLE_ID = process.env.BRET_AGENTOS_BUNDLE_ID || 'com.litevar.bretBrowser'
const DEFAULT_AGENTOS_APP_GROUP_ID = process.env.BRET_AGENTOS_APP_GROUP_ID || 'com.litevar.bretBrowser.shared'

const SIDEBAR_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'snapshot',
      description: 'Inspect the active page and return a semantic snapshot with stable element IDs before interacting.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'elementAction',
      description: 'Interact with an element on the active page by stable element ID.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['click', 'input', 'select', 'focus', 'blur', 'hover', 'scrollIntoView'] },
          id: { type: ['string', 'number'] },
          value: { type: 'string' },
          label: { type: 'string' },
          clear: { type: 'boolean' },
          align: { type: 'string', enum: ['start', 'center', 'end', 'nearest'] },
          frameId: { type: 'number' },
        },
        required: ['action', 'id'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'navigate',
      description: 'Navigate the active tab or open a URL in a new tab.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['to', 'back', 'forward', 'refresh'] },
          url: { type: 'string' },
          newTab: { type: 'boolean' },
        },
        required: ['action'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'tabs',
      description: 'List, create, switch, or close browser tabs.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['list', 'new', 'close', 'switch'] },
          id: { type: ['string', 'number'] },
          url: { type: 'string' },
        },
        required: ['action'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'keyboard',
      description: 'Type text, press keys, or send keyboard shortcuts to the active page.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['press', 'type', 'shortcut'] },
          key: { type: 'string' },
          text: { type: 'string' },
          modifiers: { type: 'array', items: { type: 'string' } },
        },
        required: ['action'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'pageAction',
      description: 'Scroll or wait on the active page when a specific element action is not needed.',
      parameters: {
        type: 'object',
        properties: {
          action: { type: 'string', enum: ['scroll', 'wait'] },
          direction: { type: 'string', enum: ['up', 'down', 'left', 'right'] },
          amount: { type: 'number' },
          x: { type: 'number' },
          y: { type: 'number' },
          ms: { type: 'number' },
        },
        required: ['action'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'takeScreenshot',
      description: 'Capture the active page for visual confirmation.',
      parameters: {
        type: 'object',
        properties: {
          rect: {
            type: 'object',
            properties: {
              x: { type: 'number' },
              y: { type: 'number' },
              width: { type: 'number' },
              height: { type: 'number' },
            },
            required: ['x', 'y', 'width', 'height'],
            additionalProperties: false,
          },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'getPageInfo',
      description: 'Read high-level metadata about the active page.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'extract',
      description: 'Extract data from the active page by element id or script.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: ['string', 'number'] },
          script: { type: 'string' },
          frameId: { type: 'number' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'waitFor',
      description: 'Wait for a specific element or text to appear on the active page.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: ['string', 'number'] },
          text: { type: 'string' },
          timeoutMs: { type: 'number' },
          intervalMs: { type: 'number' },
          frameId: { type: 'number' },
        },
        additionalProperties: false,
      },
    },
  },
] as const

const FULLPAGE_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'navigateToUrl',
      description: 'Open a URL in a page tab, then switch into sidebar mode to continue working on that page.',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string' },
        },
        required: ['url'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'searchWeb',
      description: 'Search the web for a query, open the results page in a page tab, then switch into sidebar mode.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string' },
        },
        required: ['query'],
        additionalProperties: false,
      },
    },
  },
] as const

export class LocalAgentService {
  private readonly db = new LocalAgentDatabase()
  private readonly activeRuns = new Map<string, ActiveRun>()
  private modelIdPromise: Promise<string> | null = null
  private sdkReadyPromise: Promise<void> | null = null

  constructor(
    private readonly executor: AgentExecutor,
    private readonly sdk: AgentOSSDK = new AgentOSSDK({ baseUrl: DEFAULT_AGENTOS_BASE_URL, receiveTimeout: 0 }),
  ) {}

  async createSession(sender?: WebContents): Promise<SessionSnapshot> {
    await this.ensureSdkReady()
    const capability = await this.buildCapability(this.resolveSurface(sender))
    const response = await this.sdk.agentkit.initSession({ capability }) as { sessionId?: string }
    const sessionId = typeof response?.sessionId === 'string' && response.sessionId.trim()
      ? response.sessionId.trim()
      : randomUUID()
    return this.db.createSession(sessionId)
  }

  listSessions(): SessionSnapshot[] {
    return this.db.listSessions()
  }

  getSession(sessionId: string): SessionSnapshot | null {
    return this.db.getSession(sessionId)
  }

  upsertSession(snapshot: SessionSnapshot): SessionSnapshot {
    return this.db.upsertSession(snapshot)
  }

  deleteSession(sessionId: string): void {
    this.db.deleteSession(sessionId)
  }

  async listModels(): Promise<ModelListItem[]> {
    await this.ensureSdkReady()
    const models = await this.sdk.llmkit.listModels()
    return models
      .filter((model) => model.supportsTextInference)
      .map((model) => ({
        id: model.id,
        name: model.name,
        alias: model.alias,
        description: model.description,
        isRemote: model.isRemote,
        isCustom: model.isCustom,
        contextWindowSize: model.contextWindowSize,
        isVisionLanguage: model.isVisionLanguage,
        supportsTextInference: model.supportsTextInference,
      }))
  }

  async startRun(
    sender: WebContents,
    input: {
      sessionId: string
      message: string
      modelId?: string
      attachments?: ImageAttachment[]
      contexts?: MessageContext[]
    }
  ): Promise<{ runId: string }> {
    await this.ensureSdkReady()

    const runId = randomUUID()
    const activeRun: ActiveRun = {
      runId,
      sessionId: input.sessionId,
      sender,
      aborted: false,
      abortController: new AbortController(),
    }
    this.activeRuns.set(runId, activeRun)

    void this.runAgent(activeRun, input).finally(() => {
      this.activeRuns.delete(runId)
    })

    return { runId }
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

  private async ensureSdkReady(): Promise<void> {
    if (!this.sdkReadyPromise) {
      this.sdkReadyPromise = this.sdk.agentos.registerBundle({
        bundleId: DEFAULT_AGENTOS_BUNDLE_ID,
        appGroupId: DEFAULT_AGENTOS_APP_GROUP_ID,
      }).then(() => undefined).catch((error) => {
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
      sessionId: activeRun.sessionId,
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
    try {
      const modelId = await this.getModelId(input.modelId)
      const userTask = this.buildUserTask(
        modelId,
        input.message,
        input.contexts,
        input.attachments,
        this.resolveSurface(activeRun.sender)
      )

      const stream = await this.sdk.withAppAuthRetry((token) =>
        Promise.resolve(this.sdk.agentKit.chat(token, input.sessionId, userTask, activeRun.abortController.signal))
      )

      for await (const event of stream) {
        this.throwIfAborted(activeRun)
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

      this.sendChunk(activeRun, { type: 'done' })
    } catch (error) {
      if (activeRun.aborted) {
        this.sendChunk(activeRun, { type: 'error', error: '__agent_aborted__' })
        this.sendChunk(activeRun, { type: 'done' })
        return
      }

      this.sendChunk(activeRun, {
        type: 'error',
        error: ensureError(error).message,
      })
      this.sendChunk(activeRun, { type: 'done' })
    }
  }

  private buildUserTask(
    modelId: string,
    currentMessage: string,
    contexts?: MessageContext[],
    attachments?: ImageAttachment[],
    surface: AgentSurface = 'fullpage'
  ): UserTask {
    const isSidebar = surface === 'sidebar'
    const systemPrompt = [
      'You are Bret, a browser-side AI assistant.',
      isSidebar
        ? 'Use page tools whenever needed instead of guessing.'
        : 'In fullpage mode, you are a navigation entry point. Use only the provided entry tools to open a target page and move work into the sidebar.',
      'Operate only on the active tab unless a tab switch is explicitly required.',
      isSidebar
        ? 'Prefer snapshot before clicking, typing, selecting, or extracting.'
        : 'Do not claim to inspect or operate on page elements from fullpage mode.',
      'Respond in the same language as the user.',
    ].join(' ')

    const contextText = Array.isArray(contexts) && contexts.length > 0
      ? contexts
          .slice()
          .sort((a, b) => (b.priority || 0) - (a.priority || 0))
          .map((context) => {
            const title = context.title ? `${context.title}\n` : ''
            return `[Context:${context.type || 'generic'}]\n${title}${context.content || ''}`.trim()
          })
          .join('\n\n')
      : ''

    const text = contextText
      ? `${contextText}\n\n[User Request]\n${currentMessage}`
      : currentMessage

    const content: Content[] = []
    if (text.trim()) {
      content.push({ type: ContentType.text, message: text })
    }

    for (const attachment of attachments || []) {
      if (typeof attachment?.dataUrl === 'string' && attachment.dataUrl.startsWith('data:image/')) {
        content.push({ type: ContentType.imageUrl, message: attachment.dataUrl })
      }
    }

    return {
      content,
      isChunk: true,
      llmConfig: {
        modelId,
        supportsToolCall: true,
        supportsReasoning: true,
      },
    }
  }

  private async buildCapability(surface: AgentSurface): Promise<Capability> {
    const modelId = await this.getModelId()
    const isSidebar = surface === 'sidebar'
    const functions = isSidebar ? SIDEBAR_TOOLS : FULLPAGE_TOOLS
    return {
      systemPrompt: [
        'You are Bret, a browser-side AI assistant.',
        isSidebar
          ? 'Use page tools whenever needed instead of guessing.'
          : 'In fullpage mode, you are a navigation entry point. Use only the provided entry tools to open a target page and move work into the sidebar.',
        'Operate only on the active tab unless a tab switch is explicitly required.',
        isSidebar
          ? 'Prefer snapshot before clicking, typing, selecting, or extracting.'
          : 'Do not pretend to operate on page elements from fullpage mode.',
        'Respond in the same language as the user.',
      ].join(' '),
      llmConfig: {
        modelId,
        supportsToolCall: true,
        supportsReasoning: true,
      },
      callbackOpenTool: {
        opentool: JSON.stringify({
          opentool: '1.0.0',
          info: {
            title: 'Bret Browser Tools',
            version: '1.0.0',
            description: isSidebar
              ? 'Sidebar page tools provided by Bret.'
              : 'Fullpage navigation entry tools provided by Bret.',
          },
          functions: functions.map((tool) => ({
            name: tool.function.name,
            description: tool.function.description,
            parameters: toOpenToolParameters(tool.function.parameters as JsonSchema),
          })),
        }),
      },
      enableThinking: true,
    }
  }

  private resolveSurface(sender?: WebContents): AgentSurface {
    const currentUrl = typeof sender?.getURL === 'function' ? sender.getURL() : ''
    if (!currentUrl) return 'fullpage'
    try {
      const parsed = new URL(currentUrl)
      return parsed.searchParams.get('surface') === 'sidebar' ? 'sidebar' : 'fullpage'
    } catch {
      return 'fullpage'
    }
  }

  private handleAgentMessageChunk(activeRun: ActiveRun, chunk: AgentMessageChunk): void {
    if (typeof chunk.taskId === 'string' && chunk.taskId) {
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
        this.sendTaskStatus(activeRun, status, chunk.taskId)
      }
      return
    }

    if (loweredType.includes('reason')) {
      if (text) {
        this.sendChunk(activeRun, { type: 'reasoning', content: text })
      }
      return
    }

    if (loweredType.includes('text') && role === 'agent' && to === 'user' && text && !this.shouldSuppressAgentText(loweredType, text)) {
      this.sendChunk(activeRun, { type: 'message', content: text })
      return
    }

    return
  }

  private handleAgentMessage(activeRun: ActiveRun, message: AgentMessage): void {
    if (typeof message.taskId === 'string' && message.taskId) {
      activeRun.taskId = message.taskId
    }

    const totalTokens = message.completions?.usage?.totalTokens
    if (typeof totalTokens === 'number' && Number.isFinite(totalTokens)) {
      this.sendChunk(activeRun, {
        type: 'usage',
        usage: { totalTokens },
      })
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
        this.sendTaskStatus(activeRun, status, message.taskId, this.extractTaskError(message.content))
      }
      return
    }

    if (reasoningText && loweredType.includes('reason') && !this.shouldSuppressAgentText(loweredType, reasoningText)) {
      this.sendChunk(activeRun, { type: 'reasoning', content: reasoningText })
      return
    }

    if (loweredType.includes('reason')) {
      if (contentText && !this.shouldSuppressAgentText(loweredType, contentText)) {
        this.sendChunk(activeRun, { type: 'reasoning', content: contentText })
      }
      return
    }

    if (loweredType.includes('text') && role === 'agent' && to === 'user' && contentText && !this.shouldSuppressAgentText(loweredType, contentText)) {
      this.sendChunk(activeRun, { type: 'message', content: contentText })
    }
  }

  private async handleFunctionCallEvent(activeRun: ActiveRun, payload: Record<string, unknown>): Promise<void> {
    const functionCallJson = payload.functionCall
    if (!functionCallJson || typeof functionCallJson !== 'object' || Array.isArray(functionCallJson)) {
      throw new TypeError('Invalid functionCall event payload: missing functionCall object.')
    }

    const functionCall = functionCallJson as FunctionCall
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

    const toolResult = await this.executor.executeTool({
      name: functionCall.name as any,
      args,
    })

    await this.sdk.agentkit.callback({
      sessionId: activeRun.sessionId,
      toolReturn: {
        id: functionCall.id,
        result: toolResult,
      } as ToolReturn,
    })

    const resultText = `<- ${compactJson(toolResult)}`
    this.sendToolActivity(activeRun, {
      id: functionCall.id,
      tool_name: functionCall.name,
      status: toolResult.success ? 'completed' : 'failed',
      arguments: args,
      result: JSON.stringify(toolResult),
      message: toolResult.success ? '调用成功' : toolResult.error?.message || '调用失败',
    }, resultText)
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
    const chunk: AgentTaskStatusStreamChunk = {
      type: 'task_status',
      status,
      ...(taskId ? { taskId } : {}),
      ...(error ? { error } : {}),
    }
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
      (
        normalized.includes('use page tools whenever needed instead of guessing') ||
        normalized.includes('in fullpage mode, you are a navigation entry point')
      ) &&
      normalized.includes('respond in the same language as the user')

    if (looksLikeSystemPrompt) {
      return true
    }

    if (normalized.startsWith('[user request]') || normalized.startsWith('[context:')) {
      return true
    }

    return false
  }

  private extractTaskStatus(value: unknown): string {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return ''
    }
    const record = value as Record<string, unknown>
    return typeof record.status === 'string' ? record.status : ''
  }

  private extractTaskError(value: unknown): string {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return ''
    }
    const record = value as Record<string, unknown>
    if (typeof record.error === 'string') return record.error
    if (typeof record.message === 'string') return record.message
    return ''
  }

  private async getModelId(selectedModelId?: string): Promise<string> {
    if (selectedModelId && selectedModelId.trim()) {
      return selectedModelId.trim()
    }
    if (!this.modelIdPromise) {
      this.modelIdPromise = this.resolveModelId()
    }
    return await this.modelIdPromise
  }

  private async resolveModelId(): Promise<string> {
    await this.ensureSdkReady()

    const preferred = process.env.BRET_AGENTOS_MODEL || process.env.AGENTOS_MODEL
    if (preferred && preferred.trim()) {
      return preferred.trim()
    }

    const models = await this.sdk.llmkit.listModels()
    const textModel = models.find((model) => model.supportsTextInference)
    if (!textModel) {
      throw new Error(`No text-capable AgentOS model available at ${DEFAULT_AGENTOS_BASE_URL}`)
    }
    return textModel.alias || textModel.id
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
            sessionId: activeRun.sessionId,
            type: typeof parsedRecord.type === 'string' ? parsedRecord.type : undefined,
            role: typeof parsedRecord.role === 'string' ? parsedRecord.role : undefined,
            to: typeof parsedRecord.to === 'string' ? parsedRecord.to : undefined,
            taskId: typeof parsedRecord.taskId === 'string' ? parsedRecord.taskId : undefined,
            data: parsedRecord,
          }
        : {
            agentEventType: event?.agentEventType,
            runId: activeRun.runId,
            sessionId: activeRun.sessionId,
            data: parsed,
          }

      console.info('[AgentOS stream]', JSON.stringify(summary, null, 2))
    } catch (error) {
      console.info('[AgentOS stream]', {
        agentEventType: event?.agentEventType,
        runId: activeRun.runId,
        sessionId: activeRun.sessionId,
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

function safeJsonParse(value: string): unknown {
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

function toOpenToolParameters(schema: JsonSchema | undefined): Array<{
  name: string
  schema: Record<string, unknown>
  required: boolean
  description?: string
}> {
  const properties = schema?.properties || {}
  const requiredSet = new Set(Array.isArray(schema?.required) ? schema.required : [])

  return Object.entries(properties).map(([name, propertySchema]) => ({
    name,
    schema: toOpenToolSchema(propertySchema),
    required: requiredSet.has(name),
    ...(propertySchema.description ? { description: propertySchema.description } : {}),
  }))
}

function toOpenToolSchema(schema: JsonSchema | undefined): Record<string, unknown> {
  const resolvedType = resolveSchemaType(schema?.type)
  const result: Record<string, unknown> = {
    type: resolvedType,
  }

  if (schema?.description) {
    result.description = schema.description
  }

  if (Array.isArray(schema?.enum) && schema.enum.length) {
    result.enum = schema.enum
  }

  if (schema?.items) {
    result.items = toOpenToolSchema(schema.items)
  }

  if (schema?.properties && Object.keys(schema.properties).length) {
    result.properties = Object.fromEntries(
      Object.entries(schema.properties).map(([key, value]) => [key, toOpenToolSchema(value)])
    )
  }

  if (Array.isArray(schema?.required) && schema.required.length) {
    result.required = schema.required
  }

  return result
}

function resolveSchemaType(type: string | string[] | undefined): string {
  if (Array.isArray(type)) {
    if (type.includes('string')) return 'string'
    if (type.includes('integer')) return 'integer'
    if (type.includes('number')) return 'number'
    if (type.includes('boolean')) return 'boolean'
    if (type.includes('array')) return 'array'
    if (type.includes('object')) return 'object'
  }

  switch (type) {
    case 'integer':
    case 'number':
    case 'boolean':
    case 'array':
    case 'object':
    case 'string':
      return type
    default:
      return 'string'
  }
}
