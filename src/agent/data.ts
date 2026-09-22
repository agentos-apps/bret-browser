export type Surface = 'sidebar' | 'fullpage'

export type AgentSession = {
  id: string
  title: string
  surface: Surface
  siteKey?: string
  lastPageUrl?: string
  favicon?: string
  contextUpdatedAt?: number
  createdAt: number
  updatedAt: number
}

/** 模型来源，取值与 agentos-sdk-ts 的 ModelSource 一致。 */
export type AgentModelSource = 'local' | 'platform' | 'custom' | 'app'

export type AgentModel = {
  id: string
  name?: string
  alias?: string
  description?: string
  contextWindowSize?: number
  isRemote?: boolean
  isCustom?: boolean
  /** 模型来源；缺失时由 isRemote / isCustom 推导。 */
  source?: AgentModelSource
  /** 仅 app 模型：注册该模型的 app 的 bundleId。 */
  appBundleId?: string
  /** 仅 app 模型：注册该模型的 app 的可读名称。 */
  appName?: string
  isVisionLanguage?: boolean
  supportsTextInference?: boolean
}

export type Attachment = {
  id: string
  name: string
  mimeType: string
  dataUrl: string
}

export type MessageAttachment = {
  id: string
  kind: 'image'
  url: string
  mimeType?: string
  name?: string
}

export type DisplayType =
  | 'user'
  | 'assistant'
  | 'process'
  | 'reasoning'
  | 'tool_call'
  | 'system'
  | 'history_more'
  | 'history_process'

export type ReasoningStage = {
  id: string
  type: 'reasoning'
  text: string
  createdAt?: number
}

export type AgentResultStage = {
  id: string
  type: 'agentResult'
  text: string
  createdAt?: number
  agentName?: string
}

export type ToolCallStage = {
  id: string
  type: 'toolCall'
  callId: string
  functionName: string
  arguments: Record<string, unknown>
  result?: unknown
  completed: boolean
  startedAt?: number
  completedAt?: number
  error?: string
  delegatedAgent?: string
}

export type ProcessStage = ReasoningStage | AgentResultStage | ToolCallStage

export type ProcessState = {
  status: 'queued' | 'running' | 'done' | 'error'
  startedAt?: number
  completedAt?: number
  durationMs?: number | null
  rootSessionId: string
  stages: ProcessStage[]
  expanded: boolean
  loaded: boolean
  loading: boolean
  error?: string
}

export type AgentMessage = {
  id: string
  role: 'user' | 'assistant' | 'system'
  displayType: DisplayType
  content: string
  timestamp: number
  attachments?: MessageAttachment[]
  hasImageAttachment?: boolean
  originalTaskId?: string
  processMessageCount?: number
  isHistoryProcess?: boolean
  process?: ProcessState
}

export const COPY = {
  en: {
    searchPlaceholder: 'Search',
    composerPlaceholder: 'Ask Anything | Enter to send',
    auto: 'Auto',
    models: 'Models',
    localModels: 'Local',
    remoteSystemModels: 'Remote · System',
    remoteCustomModels: 'Remote · Custom',
    appModels: 'App',
    appModelGroup: 'App · {appName}',
    contextWindow: 'Context window size',
    noModelsAvailable: 'No models available',
    connectingModels: 'Connecting...',
    modelsLoadFailed: 'Unable to load models',
    retry: 'Retry',
    noMatchingSessions: 'No matching sessions',
    untitledSession: 'New Chat',
    imageTitle: '[Image]',
    newSessionLabel: 'New Session',
    sessionExpiredPlaceholder: 'Session expired. Read-only until you start a new chat.',
    rename: 'Rename',
    delete: 'Delete',
    cancel: 'Cancel',
    confirm: 'Confirm',
    renameTitle: 'Rename Session',
    renamePlaceholder: 'Session title',
    deleteTitle: 'Delete Session',
    deleteMessage: 'Delete this session? This cannot be undone.',
    processing: 'Processing...',
    loadEarlier: 'Load earlier conversations',
    loadProcess: 'Show process details',
    loadingHistory: 'Loading history...',
    historyUnavailable: 'This session is no longer available on the server.',
    openInNewTab: 'Open in new tab',
    sidePanelLabel: 'Side Panel',
    mainViewLabel: 'Main View',
    running: 'Running',
    processed: 'Processed',
    preparing: 'Preparing',
    preparingContext: 'Connecting to the session and preparing context...',
    waitingForModel: 'Waiting for the model to respond...',
    toolsCount: 'tools',
    subAgentResults: 'sub-agent results',
    completed: 'Completed',
    failed: 'Failed',
    modelResponseTimeout: 'Model response timed out',
    taskExecutionTimeout: 'Task execution timed out',
    toolLoopLimitExceeded: 'Tool step limit exceeded',
    longSessionContinued: 'This conversation became large, so Bret created a lightweight continuation with the recent transcript to keep responses fast.',
    runningTool: 'Running',
    processLoadFailed: 'Unable to load process details',
    delegateTo: 'Delegate to',
    subAgentResult: 'Sub-agent result',
    technicalDetails: 'Technical details',
    durationHour: 'h',
    durationMinute: 'm',
    durationSecond: 's',
  },
  'zh-CN': {
    searchPlaceholder: '查找',
    composerPlaceholder: '有问必答 | 回车键发送',
    auto: '自动',
    models: '模型',
    localModels: '本地',
    remoteSystemModels: '远端 · 系统',
    remoteCustomModels: '远端 · 自定义',
    appModels: '应用',
    appModelGroup: '应用 · {appName}',
    contextWindow: '上下文窗口大小',
    noModelsAvailable: '暂无可用模型',
    connectingModels: '正在连接…',
    modelsLoadFailed: '模型加载失败',
    retry: '重试',
    noMatchingSessions: '暂无匹配会话',
    untitledSession: '新对话',
    imageTitle: '[图片]',
    newSessionLabel: '新会话',
    sessionExpiredPlaceholder: '会话已过期。当前仅可查看，请新建会话后继续。',
    rename: '重命名',
    delete: '删除',
    cancel: '取消',
    confirm: '确认',
    renameTitle: '重命名会话',
    renamePlaceholder: '会话标题',
    deleteTitle: '删除会话',
    deleteMessage: '确定删除这个会话吗？删除后不可恢复。',
    processing: '处理中...',
    loadEarlier: '加载更早对话',
    loadProcess: '查看过程详情',
    loadingHistory: '正在加载历史…',
    historyUnavailable: '该会话在服务端已不可用。',
    openInNewTab: '新标签页打开',
    sidePanelLabel: '侧边栏',
    mainViewLabel: '主视图',
    running: '正在执行',
    processed: '已处理',
    preparing: '正在准备',
    preparingContext: '正在连接会话并准备上下文…',
    waitingForModel: '正在等待模型响应…',
    toolsCount: '次工具',
    subAgentResults: '个子任务结果',
    completed: '已完成',
    failed: '失败',
    modelResponseTimeout: '模型响应超时',
    taskExecutionTimeout: '任务执行超时',
    toolLoopLimitExceeded: '工具调用轮次超限',
    longSessionContinued: '当前会话历史较长，已创建轻量续聊并带入最近对话，以保持响应速度。',
    runningTool: '正在执行',
    processLoadFailed: '过程详情加载失败',
    delegateTo: '委托给',
    subAgentResult: '子 Agent 结果',
    technicalDetails: '技术详情',
    durationHour: '时',
    durationMinute: '分',
    durationSecond: '秒',
  },
} as const

export type AgentCopy = { [Key in keyof typeof COPY.en]: string }

export function formatElapsedDuration(totalSeconds: number, copy: Pick<AgentCopy, 'durationHour' | 'durationMinute' | 'durationSecond'>): string {
  const seconds = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const remainingSeconds = seconds % 60
  return [
    hours > 0 ? `${hours}${copy.durationHour}` : '',
    hours > 0 || minutes > 0 ? `${minutes}${copy.durationMinute}` : '',
    `${remainingSeconds}${copy.durationSecond}`,
  ].filter(Boolean).join(' ')
}

export function getProcessElapsedSeconds(
  process: Pick<ProcessState, 'status' | 'startedAt' | 'completedAt' | 'durationMs'>,
  now: number,
): number {
  if (typeof process.durationMs === 'number' && Number.isFinite(process.durationMs)) {
    return Math.max(0, Math.floor(process.durationMs / 1000))
  }
  if (!process.startedAt) return 0
  const running = process.status === 'queued' || process.status === 'running'
  const endedAt = running ? now : process.completedAt
  return endedAt ? Math.max(0, Math.floor((endedAt - process.startedAt) / 1000)) : 0
}

export type HistoryMessage = {
  sessionId: string
  originalTaskId: string
  taskId: string
  parentTaskId?: string
  role: string
  to: string
  type: string
  content: unknown
  reasoningContent?: string
  completions?: {
    model?: string
    usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number; contextUsageRatio?: number }
  }
  createTime: string
}

export type HistorySummary = {
  originalTaskId: string
  sessionId: string
  userMessage: HistoryMessage | null
  finalMessage: HistoryMessage | null
  status: string
  error: string | null
  createdAt: string | null
  completedAt: string | null
  durationMs: number | null
  usage: { promptTokens: number; completionTokens: number; totalTokens: number; contextUsageRatio?: number } | null
  processMessageCount: number
}

export function parseTimestamp(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    if (!Number.isNaN(parsed)) return parsed
  }
  return Date.now()
}

export function mapSession(raw: Record<string, unknown>, untitled: string): AgentSession {
  const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : untitled
  return {
    id: String(raw.id || ''),
    title,
    surface: raw.surface === 'sidebar' ? 'sidebar' : 'fullpage',
    ...(typeof raw.siteKey === 'string' && raw.siteKey.trim() ? { siteKey: raw.siteKey.trim() } : {}),
    ...(typeof raw.lastPageUrl === 'string' && raw.lastPageUrl.trim() ? { lastPageUrl: raw.lastPageUrl.trim() } : {}),
    ...(typeof raw.favicon === 'string' && raw.favicon.trim() ? { favicon: raw.favicon.trim() } : {}),
    ...(raw.contextUpdatedAt !== undefined ? { contextUpdatedAt: parseTimestamp(raw.contextUpdatedAt) } : {}),
    createdAt: parseTimestamp(raw.created_at || raw.createdAt),
    updatedAt: parseTimestamp(raw.updated_at || raw.updatedAt),
  }
}

function extractAgentContent(rawContent: unknown) {
  const textParts: string[] = []
  const attachments: MessageAttachment[] = []
  const visit = (value: unknown, index: number) => {
    if (typeof value === 'string') {
      if (value.trim()) textParts.push(value)
      return
    }
    if (!value || typeof value !== 'object') return
    const item = value as Record<string, unknown>
    const type = String(item.type || '').toLowerCase()
    const message = typeof item.message === 'string'
      ? item.message
      : typeof item.text === 'string'
        ? item.text
        : typeof item.content === 'string'
          ? item.content
          : ''
    if ((type === 'imageurl' || type === 'image_url' || type === 'image') && message) {
      attachments.push({ id: `history-image-${index}-${attachments.length}`, kind: 'image', url: message })
    } else if (message) {
      textParts.push(message)
    }
  }
  if (Array.isArray(rawContent)) rawContent.forEach(visit)
  else visit(rawContent, 0)
  return { text: textParts.join('\n'), attachments }
}

function historyMessageId(message: HistoryMessage, suffix: string) {
  return ['history', message.originalTaskId || 'turn', message.taskId || 'task', suffix, message.createTime || ''].join('-')
}

function mapHistoryRootMessage(message: HistoryMessage | null, displayType: 'user' | 'assistant' | 'reasoning') {
  if (!message) return null
  const extracted = extractAgentContent(message.content)
  const reasoning = typeof message.reasoningContent === 'string' ? message.reasoningContent : ''
  const content = displayType === 'reasoning' ? reasoning || extracted.text : extracted.text
  if (!content && !extracted.attachments.length) return null
  return {
    id: historyMessageId(message, displayType),
    role: displayType === 'user' ? 'user' : 'assistant',
    displayType,
    content,
    attachments: extracted.attachments,
    hasImageAttachment: extracted.attachments.length > 0,
    timestamp: parseTimestamp(message.createTime),
    originalTaskId: message.originalTaskId,
  } satisfies AgentMessage
}

export function mapHistorySummaries(summaries: HistorySummary[], hasMore: boolean, copy: AgentCopy) {
  const messages: AgentMessage[] = []
  if (hasMore) {
    messages.push({ id: 'history-load-earlier', role: 'system', displayType: 'history_more', content: copy.loadEarlier, timestamp: 0 })
  }
  summaries.slice().reverse().forEach((summary) => {
    const user = mapHistoryRootMessage(summary.userMessage, 'user')
    if (user) messages.push(user)
    const startedAt = summary.createdAt ? parseTimestamp(summary.createdAt) : undefined
    const status = summary.status === 'running'
      ? 'running'
      : summary.status === 'error'
        ? 'error'
        : 'done'
    const completedAt = summary.completedAt
      ? parseTimestamp(summary.completedAt)
      : status !== 'running' && summary.finalMessage?.createTime
        ? parseTimestamp(summary.finalMessage.createTime)
        : undefined
    messages.push({
      id: `history-process-${summary.originalTaskId}`,
      role: 'assistant',
      displayType: 'process',
      content: '',
      originalTaskId: summary.originalTaskId,
      processMessageCount: Number(summary.processMessageCount) || 0,
      timestamp: startedAt || Date.now(),
      process: {
        status,
        startedAt,
        completedAt,
        durationMs: summary.durationMs,
        rootSessionId: summary.sessionId,
        stages: [],
        expanded: status === 'running' || !summary.finalMessage,
        loaded: Number(summary.processMessageCount) === 0,
        loading: false,
        error: summary.error || undefined,
      },
    })
    const finalMessage = mapHistoryRootMessage(summary.finalMessage, 'assistant')
    if (finalMessage) messages.push(finalMessage)
  })
  return messages
}

function decodeJson(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value) as unknown
  } catch {
    return value
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function extractProcessText(value: unknown): string {
  const decoded = decodeJson(value)
  if (typeof decoded === 'string') return decoded
  if (typeof decoded === 'number' || typeof decoded === 'boolean') return String(decoded)
  if (Array.isArray(decoded)) return decoded.map(extractProcessText).join('')
  if (!isRecord(decoded)) return ''
  for (const key of ['message', 'text', 'content', 'part', 'delta']) {
    if (key in decoded) {
      const text = extractProcessText(decoded[key])
      if (text) return text
    }
  }
  return ''
}

function readHistoryFunctionCalls(value: unknown) {
  const decoded = decodeJson(value)
  const candidates = Array.isArray(decoded)
    ? decoded
    : isRecord(decoded) && Array.isArray(decoded.toolCalls)
      ? decoded.toolCalls
      : isRecord(decoded) && isRecord(decoded.functionCall)
        ? [decoded.functionCall]
        : [decoded]
  return candidates.flatMap((candidate) => {
    if (!isRecord(candidate)) return []
    const functionName = candidate.name ?? candidate.functionName
    if (typeof functionName !== 'string') return []
    const parsedArguments = decodeJson(candidate.arguments)
    return [{
      callId: typeof candidate.id === 'string' ? candidate.id : '',
      functionName,
      arguments: isRecord(parsedArguments) ? parsedArguments : { value: parsedArguments },
    }]
  })
}

function readHistoryToolReturn(value: unknown) {
  const decoded = decodeJson(value)
  const candidate = isRecord(decoded) && isRecord(decoded.toolReturn) ? decoded.toolReturn : decoded
  if (!isRecord(candidate)) return undefined
  const callId = candidate.id ?? candidate.callId
  return typeof callId === 'string' ? { callId, result: candidate.result } : undefined
}

function readToolFailure(result: unknown) {
  if (!isRecord(result)) return undefined
  if (result.ok === false && typeof result.error === 'string') return result.error
  if (typeof result.error === 'string') return result.error
  if (isRecord(result.error)) {
    const code = typeof result.error.code === 'string' ? result.error.code : ''
    const message = typeof result.error.message === 'string' ? result.error.message : ''
    return [code, message].filter(Boolean).join(': ') || 'Tool execution failed.'
  }
  return undefined
}

function delegatedAgentName(functionName: string, args: Record<string, unknown>) {
  if (functionName !== 'callSubAgent') return undefined
  return typeof args.agentName === 'string' && args.agentName.trim() ? args.agentName.trim() : undefined
}

export function processMessagesToStages(messages: HistoryMessage[], rootSessionId: string): ProcessStage[] {
  let stages: ProcessStage[] = []
  let delegatedAgent: string | undefined
  const ordered = messages.slice().sort((left, right) => parseTimestamp(left.createTime) - parseTimestamp(right.createTime))

  ordered.forEach((message, index) => {
    const type = String(message.type || '').toLowerCase()
    const createdAt = parseTimestamp(message.createTime)
    if (
      type.includes('systemprompt') ||
      type.includes('usertask') ||
      type.includes('taskstatus') ||
      message.role.toLowerCase() === 'system'
    ) return

    if (type === 'functioncall' || type === 'toolcalls' || type.includes('functioncall')) {
      const calls = readHistoryFunctionCalls(message.content)
      calls.forEach((call, callIndex) => {
        const callId = call.callId || `${message.taskId}-${index}-${callIndex}`
        const existing = stages.findIndex((stage) => stage.type === 'toolCall' && stage.callId === callId)
        const nextStage: ToolCallStage = {
          id: `tool-${callId}`,
          type: 'toolCall',
          callId,
          functionName: call.functionName,
          arguments: call.arguments,
          completed: false,
          startedAt: createdAt,
          delegatedAgent: delegatedAgentName(call.functionName, call.arguments),
        }
        if (existing >= 0) stages = stages.map((stage, stageIndex) => stageIndex === existing ? { ...stage, ...nextStage } : stage)
        else stages.push(nextStage)
        if (nextStage.delegatedAgent) delegatedAgent = nextStage.delegatedAgent
      })
      return
    }

    if (type === 'toolreturn' || type.includes('toolreturn')) {
      const toolReturn = readHistoryToolReturn(message.content)
      if (!toolReturn) return
      stages = stages.map((stage) => stage.type === 'toolCall' && stage.callId === toolReturn.callId ? {
        ...stage,
        result: toolReturn.result,
        completed: true,
        completedAt: createdAt,
        error: readToolFailure(toolReturn.result),
      } : stage)
      return
    }

    if (type === 'reasoning' || type === 'reasoningcontent' || type === 'reflection' || type.includes('reason')) {
      const text = message.reasoningContent || extractProcessText(message.content)
      if (!text || isInternalAgentText(text)) return
      const previous = stages.at(-1)
      if (previous?.type === 'reasoning') {
        stages = [...stages.slice(0, -1), { ...previous, text, createdAt: previous.createdAt ?? createdAt }]
      } else {
        stages.push({ id: historyMessageId(message, `reasoning-${index}`), type: 'reasoning', text, createdAt })
      }
      return
    }

    const isChildResult = (message.sessionId !== rootSessionId || Boolean(message.parentTaskId)) &&
      (message.to === 'user' || message.to === 'client') &&
      (type === 'text' || type === 'contentlist')
    if (isChildResult) {
      const text = extractProcessText(message.content)
      if (text && !isInternalAgentText(text)) {
        stages.push({
          id: historyMessageId(message, `agent-result-${index}`),
          type: 'agentResult',
          text,
          createdAt,
          agentName: delegatedAgent,
        })
        delegatedAgent = undefined
      }
    }
  })

  return stages
}

export function compactInlineText(value: unknown) {
  return String(value || '').replace(/\s+/g, ' ').trim()
}

export function isInternalAgentText(value: unknown) {
  const normalized = compactInlineText(value).toLowerCase()
  if (!normalized) return true
  if (normalized.includes('you are bret, a browser-side ai assistant') && normalized.includes('use browser tools whenever needed instead of guessing')) return true
  return normalized.startsWith('[user request]') || normalized.startsWith('[context:')
}

export function mergeStreamContent(currentContent: unknown, nextContent: unknown) {
  const current = String(currentContent || '')
  const next = String(nextContent || '')
  if (!next || next === current || current.endsWith(next)) return current
  if (!current || next.startsWith(current)) return next
  return current + next
}

export type FennFileDragItem = {
  name: string
  path: string
  kind: string
  size?: number
  mimeType?: string
}

export type FennFileDragPayload = {
  type: 'fenn:file-drag'
  source: 'fenn-files'
  version: 1
  files: FennFileDragItem[]
}

const FENN_FILE_DRAG_MIMES = ['application/x-fenn-files+json', 'application/vnd.fenn.files+json']
const FENN_FILE_DRAG_MAX_BYTES = 10 * 1024 * 1024

export function readFennFileDrag(dataTransfer: DataTransfer | null): FennFileDragPayload | null {
  if (!dataTransfer) return null
  const raw = FENN_FILE_DRAG_MIMES.map((mime) => dataTransfer.getData(mime)).find(Boolean)
  if (!raw) return null
  try {
    const payload = JSON.parse(raw) as Partial<FennFileDragPayload>
    if (payload.type !== 'fenn:file-drag' || payload.source !== 'fenn-files' || payload.version !== 1 || !Array.isArray(payload.files)) return null
    const files = payload.files.map(normalizeFennFileDragItem).filter((file): file is FennFileDragItem => Boolean(file))
    return files.length ? { type: 'fenn:file-drag', source: 'fenn-files', version: 1, files } : null
  } catch {
    return null
  }
}

export async function readFennFilesAsAttachments(items: FennFileDragItem[]): Promise<Attachment[]> {
  const imageItems = items.filter((item) => item.kind === 'file' && isImageFileNameOrMime(item.name, item.mimeType) && (item.size == null || item.size <= FENN_FILE_DRAG_MAX_BYTES))
  const files: File[] = []
  for (const item of imageItems) {
    const blob = await readFennFileBlob(item.path, FENN_FILE_DRAG_MAX_BYTES)
    const hintedMimeType = item.mimeType?.toLowerCase() || ''
    const blobMimeType = blob.type.toLowerCase()
    const mimeType = hintedMimeType.startsWith('image/')
      ? hintedMimeType
      : blobMimeType.startsWith('image/')
        ? blobMimeType
        : guessImageMimeType(item.name)
    if (!mimeType.startsWith('image/')) continue
    files.push(new File([blob], item.name, { type: mimeType }))
  }
  return readFilesAsAttachments(files)
}

function normalizeFennFileDragItem(value: unknown): FennFileDragItem | null {
  if (!value || typeof value !== 'object') return null
  const item = value as Record<string, unknown>
  const path = typeof item.path === 'string' ? item.path.trim() : ''
  if (!path) return null
  const name = typeof item.name === 'string' && item.name.trim() ? item.name : path.split(/[\\/]/).pop() || path
  const kind = typeof item.kind === 'string' && item.kind ? item.kind : 'file'
  const size = typeof item.size === 'number' && Number.isFinite(item.size) && item.size >= 0 ? item.size : undefined
  const mimeType = typeof item.mimeType === 'string' && item.mimeType ? item.mimeType : undefined
  return { name, path, kind, ...(size == null ? {} : { size }), ...(mimeType ? { mimeType } : {}) }
}

function isImageFileNameOrMime(name: string, mimeType?: string): boolean {
  return mimeType?.toLowerCase().startsWith('image/') || /\.(apng|avif|bmp|gif|jpe?g|png|svg|webp)$/i.test(name)
}

function guessImageMimeType(name: string): string {
  const extension = name.toLowerCase().split('.').pop()
  if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg'
  if (extension === 'gif') return 'image/gif'
  if (extension === 'svg') return 'image/svg+xml'
  if (extension === 'webp') return 'image/webp'
  if (extension === 'avif') return 'image/avif'
  if (extension === 'bmp') return 'image/bmp'
  return 'image/png'
}

async function readFennFileBlob(path: string, maxBytes: number): Promise<Blob> {
  const apiBase = resolveFennFilesApiBase()
  const baseUrl = new URL(apiBase, window.location.href)
  const params = new URLSearchParams({ path, maxBytes: String(maxBytes) })
  const token = baseUrl.protocol === 'agentos-app:' || baseUrl.origin !== window.location.origin
    ? await resolveFennAdminToken(baseUrl)
    : undefined
  const response = await fetch(new URL(`/admin/api/file-manager/read?${params.toString()}`, baseUrl).toString(), {
    headers: { Accept: '*/*', ...(token ? { 'x-admin-token': token } : {}) },
    cache: 'no-store',
    credentials: token ? 'omit' : 'include',
  })
  if (!response.ok) throw new Error(`Fenn Files returned ${response.status}`)
  return response.blob()
}

function resolveFennFilesApiBase(): string {
  const params = new URLSearchParams(window.location.search)
  const explicit = params.get('apiBase')?.trim()
  if (explicit) return explicit
  if (window.location.protocol === 'agentos-app:') return 'agentos-app://file-manager/admin'
  const hostOrigin = params.get('hostOrigin')?.trim()
  if (hostOrigin) {
    try { return new URL('/admin', hostOrigin).toString() } catch { /* fall through */ }
  }
  return new URL('/admin', window.location.href).toString()
}

async function resolveFennAdminToken(baseUrl: URL): Promise<string | undefined> {
  try {
    const response = await fetch(new URL('/api/auth/session', baseUrl).toString(), {
      headers: { Accept: 'application/json' },
      credentials: 'include',
      cache: 'no-store',
    })
    const payload = await response.json().catch(() => ({})) as { adminToken?: unknown }
    return typeof payload.adminToken === 'string' && payload.adminToken ? payload.adminToken : undefined
  } catch {
    return undefined
  }
}

export function readFilesAsAttachments(fileList: FileList | File[]) {
  const files = Array.from(fileList || []).filter((file) => file.type.startsWith('image/'))
  return Promise.all(files.map((file) => new Promise<Attachment>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve({
      id: `attachment-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      name: file.name,
      mimeType: file.type,
      dataUrl: typeof reader.result === 'string' ? reader.result : '',
    })
    reader.onerror = () => reject(reader.error || new Error('读取图片失败'))
    reader.readAsDataURL(file)
  }))).then((items) => items.filter((item) => item.dataUrl))
}
