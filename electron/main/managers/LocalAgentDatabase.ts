import { randomUUID, createHash } from 'node:crypto'
import { app } from 'electron'
import Database from 'better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

type SessionSnapshot = {
  id: string
  title: string
  surface: 'sidebar' | 'fullpage'
  backendSessionId?: string
  createdAt: number
  updatedAt: number
  messages: unknown[]
}

type StoredMessageAttachment = {
  id?: string
  kind?: 'image'
  url?: string
  mimeType?: string
  name?: string
  width?: number
  height?: number
  sizeBytes?: number
  storageKey?: string
}

type StoredMessageToolCall = {
  id?: string
  tool_name?: string
  status?: string
  message?: string
  instructions?: string
  arguments?: Record<string, unknown>
  result?: string
  timestamp?: string | number
}

type StoredMessage = {
  id?: string
  role?: string
  displayType?: string
  content?: string
  runId?: string
  taskState?: string
  hasImageAttachment?: boolean
  status?: string
  timestamp?: string | number
  tool_calls?: StoredMessageToolCall[]
  attachments?: StoredMessageAttachment[]
  parts?: unknown[]
}

type NormalizedMessageAttachment = {
  id: string
  kind: 'image'
  url: string
  mimeType?: string
  name?: string
  width?: number
  height?: number
  sizeBytes?: number
  storageKey?: string
  originalUrl?: string
}

type NormalizedMessageToolCall = {
  id: string
  tool_name?: string
  status?: string
  message?: string
  instructions?: string
  arguments?: Record<string, unknown>
  result?: string
  timestamp?: number
}

type NormalizedMessage = {
  id: string
  role: string
  displayType?: string
  content: string
  runId?: string
  taskState?: string
  hasImageAttachment: boolean
  status?: string
  timestamp: number
  attachments: NormalizedMessageAttachment[]
  tool_calls: NormalizedMessageToolCall[]
  parts: unknown[]
}

type SessionRow = {
  id: string
  title: string
  surface: 'sidebar' | 'fullpage'
  backend_session_id: string | null
  created_at: number
  updated_at: number
}

type MessageRow = {
  id: string
  session_id: string
  role: string
  display_type: string | null
  content_text: string | null
  run_id: string | null
  task_state: string | null
  has_image_attachment: number
  status: string | null
  created_at: number
  sort_order: number
  parts_json: string | null
}

type ToolCallRow = {
  id: string
  message_id: string
  tool_name: string | null
  status: string | null
  message: string | null
  instructions: string | null
  arguments_json: string | null
  result_text: string | null
  timestamp: number | null
  sequence_index: number
}

type AttachmentRow = {
  id: string
  message_id: string
  kind: string
  url: string
  mime_type: string | null
  name: string | null
  width: number | null
  height: number | null
  size_bytes: number | null
  storage_key: string | null
  created_at: number
  sequence_index: number
}

type ListSessionMessagesOptions = {
  sessionId: string
  limit?: number
  offset?: number
  role?: string
  displayType?: string
  query?: string
}

const DATA_URL_PATTERN = /^data:([^;,]+)?(?:;charset=[^;,]+)?;base64,(.+)$/i

function parseTimestamp(value: unknown, fallback = Date.now()) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    if (!Number.isNaN(parsed)) return parsed
  }
  return fallback
}

function parseJson<T>(value: string | null, fallback: T): T {
  if (!value) return fallback
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

function mimeTypeToExtension(mimeType?: string | null) {
  const normalized = String(mimeType || '').toLowerCase()
  if (normalized === 'image/png') return '.png'
  if (normalized === 'image/jpeg') return '.jpg'
  if (normalized === 'image/webp') return '.webp'
  if (normalized === 'image/gif') return '.gif'
  if (normalized === 'image/svg+xml') return '.svg'
  return '.bin'
}

function inferMimeTypeFromUrl(url: string) {
  const lower = url.toLowerCase()
  if (lower.endsWith('.png')) return 'image/png'
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg'
  if (lower.endsWith('.webp')) return 'image/webp'
  if (lower.endsWith('.gif')) return 'image/gif'
  if (lower.endsWith('.svg')) return 'image/svg+xml'
  return undefined
}

export class LocalAgentDatabase {
  private readonly db: Database
  private readonly runtimeDir: string
  private readonly attachmentDir: string

  constructor() {
    this.runtimeDir = path.join(app.getPath('userData'), 'local-agent')
    this.attachmentDir = path.join(this.runtimeDir, 'attachments')
    fs.mkdirSync(this.runtimeDir, { recursive: true })
    fs.mkdirSync(this.attachmentDir, { recursive: true })
    const dbPath = path.join(this.runtimeDir, 'agent.db')
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    this.db.pragma('foreign_keys = ON')
    this.migrate()
  }

  listSessions(): SessionSnapshot[] {
    const rows = this.db.prepare(`
      SELECT id, title, surface, backend_session_id, created_at, updated_at
      FROM agent_sessions
      ORDER BY updated_at DESC, created_at DESC
    `).all() as SessionRow[]

    return rows.map((row) => ({
      id: row.id,
      title: row.title || '新聊天',
      surface: row.surface === 'sidebar' ? 'sidebar' : 'fullpage',
      backendSessionId: row.backend_session_id || row.id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      messages: this.listSessionMessages({ sessionId: row.id }),
    }))
  }

  getSession(sessionId: string): SessionSnapshot | null {
    const row = this.db.prepare(`
      SELECT id, title, surface, backend_session_id, created_at, updated_at
      FROM agent_sessions
      WHERE id = ?
      LIMIT 1
    `).get(sessionId) as SessionRow | undefined

    if (!row) return null

    return {
      id: row.id,
      title: row.title || '新聊天',
      surface: row.surface === 'sidebar' ? 'sidebar' : 'fullpage',
      backendSessionId: row.backend_session_id || row.id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      messages: this.listSessionMessages({ sessionId }),
    }
  }

  listSessionMessages(options: ListSessionMessagesOptions): unknown[] {
    const clauses = ['session_id = @sessionId']
    const params: Record<string, unknown> = {
      sessionId: options.sessionId,
      limit: Math.max(1, Math.min(options.limit ?? 500, 1000)),
      offset: Math.max(0, options.offset ?? 0),
    }

    if (options.role) {
      clauses.push('role = @role')
      params.role = options.role
    }
    if (options.displayType) {
      clauses.push('display_type = @displayType')
      params.displayType = options.displayType
    }
    if (options.query) {
      clauses.push('content_text LIKE @query')
      params.query = `%${options.query}%`
    }

    const rows = this.db.prepare(`
      SELECT id, session_id, role, display_type, content_text, run_id, task_state, has_image_attachment, status, created_at, sort_order, parts_json
      FROM agent_messages
      WHERE ${clauses.join(' AND ')}
      ORDER BY sort_order ASC, created_at ASC
      LIMIT @limit OFFSET @offset
    `).all(params) as MessageRow[]

    return this.mapMessages(rows)
  }

  createSession(backendSessionId: string, surface: 'sidebar' | 'fullpage', createdAt = Date.now()): SessionSnapshot {
    const snapshot: SessionSnapshot = {
      id: randomUUID(),
      title: '新聊天',
      surface,
      backendSessionId,
      createdAt,
      updatedAt: createdAt,
      messages: [],
    }
    this.upsertSession(snapshot)
    return snapshot
  }

  upsertSession(snapshot: SessionSnapshot): SessionSnapshot {
    const normalizedMessages = Array.isArray(snapshot.messages)
      ? snapshot.messages.map((message, index) => this.normalizeMessage(message, snapshot.id, index))
      : []

    const title = typeof snapshot.title === 'string' && snapshot.title.trim()
      ? snapshot.title.trim()
      : '新聊天'
    const surface = snapshot.surface === 'sidebar' ? 'sidebar' : 'fullpage'
    const backendSessionId = typeof snapshot.backendSessionId === 'string' && snapshot.backendSessionId.trim()
      ? snapshot.backendSessionId.trim()
      : snapshot.id
    const createdAt = parseTimestamp(snapshot.createdAt)
    const updatedAt = parseTimestamp(snapshot.updatedAt, createdAt)

    const transaction = (this.db as Database & {
      transaction: <T extends (...args: never[]) => unknown>(fn: T) => T
    }).transaction(() => {
      this.db.prepare(`
        INSERT INTO agent_sessions (id, title, surface, backend_session_id, created_at, updated_at)
        VALUES (@id, @title, @surface, @backend_session_id, @created_at, @updated_at)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          surface = excluded.surface,
          backend_session_id = excluded.backend_session_id,
          created_at = excluded.created_at,
          updated_at = excluded.updated_at
      `).run({
        id: snapshot.id,
        title,
        surface,
        backend_session_id: backendSessionId,
        created_at: createdAt,
        updated_at: updatedAt,
      })

      this.db.prepare('DELETE FROM agent_messages WHERE session_id = ?').run(snapshot.id)

      const insertMessage = this.db.prepare(`
        INSERT INTO agent_messages (
          id, session_id, role, display_type, content_text, run_id, task_state,
          has_image_attachment, status, created_at, sort_order, parts_json
        ) VALUES (
          @id, @session_id, @role, @display_type, @content_text, @run_id, @task_state,
          @has_image_attachment, @status, @created_at, @sort_order, @parts_json
        )
      `)
      const insertToolCall = this.db.prepare(`
        INSERT INTO agent_message_tool_calls (
          id, message_id, tool_name, status, message, instructions, arguments_json,
          result_text, timestamp, sequence_index
        ) VALUES (
          @id, @message_id, @tool_name, @status, @message, @instructions, @arguments_json,
          @result_text, @timestamp, @sequence_index
        )
      `)
      const insertAttachment = this.db.prepare(`
        INSERT INTO agent_message_attachments (
          id, message_id, session_id, kind, url, mime_type, name, width, height,
          size_bytes, storage_key, created_at, sequence_index
        ) VALUES (
          @id, @message_id, @session_id, @kind, @url, @mime_type, @name, @width, @height,
          @size_bytes, @storage_key, @created_at, @sequence_index
        )
      `)

      normalizedMessages.forEach((message, index) => {
        insertMessage.run({
          id: message.id,
          session_id: snapshot.id,
          role: message.role,
          display_type: message.displayType ?? null,
          content_text: message.content,
          run_id: message.runId ?? null,
          task_state: message.taskState ?? null,
          has_image_attachment: message.hasImageAttachment ? 1 : 0,
          status: message.status ?? null,
          created_at: message.timestamp,
          sort_order: index,
          parts_json: JSON.stringify(message.parts),
        })

        message.tool_calls.forEach((toolCall, toolIndex) => {
          insertToolCall.run({
            id: toolCall.id,
            message_id: message.id,
            tool_name: toolCall.tool_name ?? null,
            status: toolCall.status ?? null,
            message: toolCall.message ?? null,
            instructions: toolCall.instructions ?? null,
            arguments_json: toolCall.arguments ? JSON.stringify(toolCall.arguments) : null,
            result_text: toolCall.result ?? null,
            timestamp: toolCall.timestamp ?? null,
            sequence_index: toolIndex,
          })
        })

        message.attachments.forEach((attachment, attachmentIndex) => {
          insertAttachment.run({
            id: attachment.id,
            message_id: message.id,
            session_id: snapshot.id,
            kind: attachment.kind,
            url: attachment.url,
            mime_type: attachment.mimeType ?? null,
            name: attachment.name ?? null,
            width: attachment.width ?? null,
            height: attachment.height ?? null,
            size_bytes: attachment.sizeBytes ?? null,
            storage_key: attachment.storageKey ?? null,
            created_at: message.timestamp,
            sequence_index: attachmentIndex,
          })
        })
      })
    })

    transaction()

    return {
      id: snapshot.id,
      title,
      surface,
      backendSessionId,
      createdAt,
      updatedAt,
      messages: normalizedMessages,
    }
  }

  deleteSession(sessionId: string): void {
    this.db.prepare('DELETE FROM agent_sessions WHERE id = ?').run(sessionId)
  }

  close(): void {
    this.db.close()
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS agent_sessions (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        surface TEXT NOT NULL DEFAULT 'fullpage',
        backend_session_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS agent_messages (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        role TEXT NOT NULL,
        display_type TEXT,
        content_text TEXT,
        run_id TEXT,
        task_state TEXT,
        has_image_attachment INTEGER NOT NULL DEFAULT 0,
        status TEXT,
        created_at INTEGER NOT NULL,
        sort_order INTEGER NOT NULL,
        parts_json TEXT,
        FOREIGN KEY (session_id) REFERENCES agent_sessions(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_agent_messages_session_order
      ON agent_messages(session_id, sort_order, created_at);

      CREATE INDEX IF NOT EXISTS idx_agent_messages_session_role
      ON agent_messages(session_id, role, created_at);

      CREATE TABLE IF NOT EXISTS agent_message_tool_calls (
        id TEXT PRIMARY KEY,
        message_id TEXT NOT NULL,
        tool_name TEXT,
        status TEXT,
        message TEXT,
        instructions TEXT,
        arguments_json TEXT,
        result_text TEXT,
        timestamp INTEGER,
        sequence_index INTEGER NOT NULL,
        FOREIGN KEY (message_id) REFERENCES agent_messages(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS agent_message_attachments (
        id TEXT PRIMARY KEY,
        message_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        url TEXT NOT NULL,
        mime_type TEXT,
        name TEXT,
        width INTEGER,
        height INTEGER,
        size_bytes INTEGER,
        storage_key TEXT,
        created_at INTEGER NOT NULL,
        sequence_index INTEGER NOT NULL,
        FOREIGN KEY (message_id) REFERENCES agent_messages(id) ON DELETE CASCADE,
        FOREIGN KEY (session_id) REFERENCES agent_sessions(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_agent_attachments_session_message
      ON agent_message_attachments(session_id, message_id, sequence_index);
    `)

    const sessionColumns = this.db.prepare(`PRAGMA table_info(agent_sessions)`).all() as Array<{ name: string }>
    if (!sessionColumns.some((column) => column.name === 'surface')) {
      this.db.exec(`ALTER TABLE agent_sessions ADD COLUMN surface TEXT NOT NULL DEFAULT 'fullpage';`)
    }
    if (!sessionColumns.some((column) => column.name === 'backend_session_id')) {
      this.db.exec(`ALTER TABLE agent_sessions ADD COLUMN backend_session_id TEXT;`)
      this.db.exec(`UPDATE agent_sessions SET backend_session_id = id WHERE backend_session_id IS NULL OR backend_session_id = '';`)
    }

    this.importLegacyMessagesJson()
  }

  private importLegacyMessagesJson() {
    const sessionColumns = this.db.prepare(`PRAGMA table_info(agent_sessions)`).all() as Array<{ name: string }>
    const hasMessagesJson = sessionColumns.some((column) => column.name === 'messages_json')
    if (!hasMessagesJson) return

    const messageCountRow = this.db.prepare('SELECT COUNT(1) as count FROM agent_messages').get() as { count?: number } | undefined
    if ((messageCountRow?.count || 0) > 0) return

    const legacyRows = this.db.prepare(`
      SELECT id, title, created_at, updated_at, messages_json
      FROM agent_sessions
      WHERE messages_json IS NOT NULL AND messages_json != ''
    `).all() as Array<SessionRow & { messages_json: string | null }>

    for (const row of legacyRows) {
      this.upsertSession({
        id: row.id,
        title: row.title || '新聊天',
        surface: 'fullpage',
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        messages: parseJson<unknown[]>(row.messages_json, []),
      })
    }
  }

  private mapMessages(rows: MessageRow[]): unknown[] {
    if (!rows.length) return []

    const messageIds = rows.map((row) => row.id)
    const toolCalls = this.listToolCalls(messageIds)
    const attachments = this.listAttachments(messageIds)

    return rows.map((row) => ({
      id: row.id,
      role: row.role,
      displayType: row.display_type ?? undefined,
      content: row.content_text ?? '',
      runId: row.run_id ?? undefined,
      taskState: row.task_state ?? undefined,
      hasImageAttachment: row.has_image_attachment === 1,
      status: row.status ?? undefined,
      timestamp: row.created_at,
      tool_calls: toolCalls.get(row.id) ?? [],
      attachments: attachments.get(row.id) ?? [],
      parts: parseJson<unknown[]>(row.parts_json, []),
    }))
  }

  private listToolCalls(messageIds: string[]) {
    const toolCallRows = this.db.prepare(`
      SELECT id, message_id, tool_name, status, message, instructions, arguments_json, result_text, timestamp, sequence_index
      FROM agent_message_tool_calls
      WHERE message_id IN (${messageIds.map(() => '?').join(', ')})
      ORDER BY sequence_index ASC
    `).all(...messageIds) as ToolCallRow[]

    const byMessageId = new Map<string, StoredMessageToolCall[]>()
    for (const row of toolCallRows) {
      const list = byMessageId.get(row.message_id) ?? []
      list.push({
        id: row.id,
        tool_name: row.tool_name ?? undefined,
        status: row.status ?? undefined,
        message: row.message ?? undefined,
        instructions: row.instructions ?? undefined,
        arguments: parseJson<Record<string, unknown> | undefined>(row.arguments_json, undefined),
        result: row.result_text ?? undefined,
        timestamp: row.timestamp ?? undefined,
      })
      byMessageId.set(row.message_id, list)
    }
    return byMessageId
  }

  private listAttachments(messageIds: string[]) {
    const attachmentRows = this.db.prepare(`
      SELECT id, message_id, kind, url, mime_type, name, width, height, size_bytes, storage_key, created_at, sequence_index
      FROM agent_message_attachments
      WHERE message_id IN (${messageIds.map(() => '?').join(', ')})
      ORDER BY sequence_index ASC
    `).all(...messageIds) as AttachmentRow[]

    const byMessageId = new Map<string, StoredMessageAttachment[]>()
    for (const row of attachmentRows) {
      const list = byMessageId.get(row.message_id) ?? []
      list.push({
        id: row.id,
        kind: row.kind === 'image' ? 'image' : undefined,
        url: row.url,
        mimeType: row.mime_type ?? undefined,
        name: row.name ?? undefined,
        width: row.width ?? undefined,
        height: row.height ?? undefined,
        sizeBytes: row.size_bytes ?? undefined,
        storageKey: row.storage_key ?? undefined,
      })
      byMessageId.set(row.message_id, list)
    }
    return byMessageId
  }

  private normalizeMessage(raw: unknown, sessionId: string, index: number): NormalizedMessage {
    const message = (raw && typeof raw === 'object' ? raw : {}) as StoredMessage
    const messageId = typeof message.id === 'string' && message.id.trim()
      ? message.id.trim()
      : `msg_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 8)}`
    const timestamp = parseTimestamp(message.timestamp)
    const attachments = this.normalizeAttachments(message.attachments, sessionId, messageId)
    const parts = this.normalizeParts(message.parts, attachments, message.content)

    return {
      id: messageId,
      role: typeof message.role === 'string' && message.role.trim() ? message.role : 'user',
      displayType: typeof message.displayType === 'string' && message.displayType.trim()
        ? message.displayType
        : undefined,
      content: typeof message.content === 'string' ? message.content : '',
      runId: typeof message.runId === 'string' && message.runId.trim() ? message.runId : undefined,
      taskState: typeof message.taskState === 'string' && message.taskState.trim() ? message.taskState : undefined,
      hasImageAttachment: message.hasImageAttachment === true || attachments.length > 0,
      status: typeof message.status === 'string' && message.status.trim() ? message.status : undefined,
      timestamp,
      attachments,
      tool_calls: this.normalizeToolCalls(message.tool_calls, timestamp),
      parts,
    }
  }

  private normalizeAttachments(rawAttachments: unknown, sessionId: string, messageId: string): NormalizedMessageAttachment[] {
    if (!Array.isArray(rawAttachments)) return []

    return rawAttachments
      .map((rawAttachment, index) => this.normalizeAttachment(rawAttachment, sessionId, messageId, index))
      .filter((attachment): attachment is NormalizedMessageAttachment => Boolean(attachment))
  }

  private normalizeAttachment(raw: unknown, sessionId: string, messageId: string, index: number): NormalizedMessageAttachment | null {
    if (!raw || typeof raw !== 'object') return null
    const attachment = raw as StoredMessageAttachment
    const originalUrl = typeof attachment.url === 'string' ? attachment.url.trim() : ''
    if (!originalUrl) return null

    const id = typeof attachment.id === 'string' && attachment.id.trim()
      ? attachment.id.trim()
      : `${messageId}_attachment_${index + 1}`
    const kind = attachment.kind === 'image' ? 'image' : 'image'

    if (originalUrl.startsWith('data:')) {
      const match = originalUrl.match(DATA_URL_PATTERN)
      if (!match) return null
      const mimeType = attachment.mimeType || match[1] || 'application/octet-stream'
      const buffer = Buffer.from(match[2], 'base64')
      const hash = createHash('sha256').update(buffer).digest('hex')
      const extension = mimeTypeToExtension(mimeType)
      const storageKey = `${sessionId}/${hash}${extension}`
      const filePath = path.join(this.attachmentDir, storageKey)
      fs.mkdirSync(path.dirname(filePath), { recursive: true })
      if (!fs.existsSync(filePath)) {
        fs.writeFileSync(filePath, buffer)
      }

      return {
        id,
        kind,
        url: pathToFileURL(filePath).toString(),
        mimeType,
        name: attachment.name,
        width: attachment.width,
        height: attachment.height,
        sizeBytes: attachment.sizeBytes ?? buffer.length,
        storageKey,
        originalUrl,
      }
    }

    if (originalUrl.startsWith('file://')) {
      try {
        const filePath = fileURLToPath(originalUrl)
        const stats = fs.existsSync(filePath) ? fs.statSync(filePath) : null
        return {
          id,
          kind,
          url: originalUrl,
          mimeType: attachment.mimeType || inferMimeTypeFromUrl(filePath),
          name: attachment.name || path.basename(filePath),
          width: attachment.width,
          height: attachment.height,
          sizeBytes: attachment.sizeBytes ?? stats?.size,
          storageKey: attachment.storageKey || path.basename(filePath),
          originalUrl,
        }
      } catch {
        return {
          id,
          kind,
          url: originalUrl,
          mimeType: attachment.mimeType || inferMimeTypeFromUrl(originalUrl),
          name: attachment.name,
          width: attachment.width,
          height: attachment.height,
          sizeBytes: attachment.sizeBytes,
          storageKey: attachment.storageKey,
          originalUrl,
        }
      }
    }

    return {
      id,
      kind,
      url: originalUrl,
      mimeType: attachment.mimeType || inferMimeTypeFromUrl(originalUrl),
      name: attachment.name,
      width: attachment.width,
      height: attachment.height,
      sizeBytes: attachment.sizeBytes,
      storageKey: attachment.storageKey,
      originalUrl,
    }
  }

  private normalizeToolCalls(rawToolCalls: unknown, fallbackTimestamp: number): NormalizedMessageToolCall[] {
    if (!Array.isArray(rawToolCalls)) return []

    const normalized: NormalizedMessageToolCall[] = []
    rawToolCalls.forEach((rawToolCall, index) => {
      if (!rawToolCall || typeof rawToolCall !== 'object') return
      const toolCall = rawToolCall as StoredMessageToolCall
      normalized.push({
        id: typeof toolCall.id === 'string' && toolCall.id.trim()
          ? toolCall.id.trim()
          : randomUUID(),
        tool_name: typeof toolCall.tool_name === 'string' ? toolCall.tool_name : undefined,
        status: typeof toolCall.status === 'string' ? toolCall.status : undefined,
        message: typeof toolCall.message === 'string' ? toolCall.message : undefined,
        instructions: typeof toolCall.instructions === 'string' ? toolCall.instructions : undefined,
        arguments: toolCall.arguments && typeof toolCall.arguments === 'object' ? toolCall.arguments : undefined,
        result: typeof toolCall.result === 'string' ? toolCall.result : undefined,
        timestamp: parseTimestamp(toolCall.timestamp, fallbackTimestamp + index),
      })
    })
    return normalized
  }

  private normalizeParts(rawParts: unknown, attachments: NormalizedMessageAttachment[], content?: string): unknown[] {
    const attachmentUrlMap = new Map<string, NormalizedMessageAttachment>()
    const attachmentIdMap = new Map<string, NormalizedMessageAttachment>()

    for (const attachment of attachments) {
      attachmentUrlMap.set(attachment.url, attachment)
      if (attachment.originalUrl) attachmentUrlMap.set(attachment.originalUrl, attachment)
      attachmentIdMap.set(attachment.id, attachment)
    }

    if (!Array.isArray(rawParts) || rawParts.length === 0) {
      const parts: unknown[] = []
      if (typeof content === 'string' && content) {
        parts.push({ type: 'text', content })
      }
      for (const attachment of attachments) {
        parts.push({
          type: 'image',
          url: attachment.url,
          attachmentId: attachment.id,
          mimeType: attachment.mimeType,
          name: attachment.name,
          width: attachment.width,
          height: attachment.height,
        })
      }
      return parts
    }

    return rawParts.map((part) => {
      if (!part || typeof part !== 'object') return part
      const record = part as Record<string, unknown>
      if (record.type !== 'image') return record

      const attachmentId = typeof record.attachmentId === 'string' ? record.attachmentId : ''
      const rawUrl = typeof record.url === 'string' ? record.url : ''
      const attachment = (attachmentId && attachmentIdMap.get(attachmentId)) || attachmentUrlMap.get(rawUrl)
      if (!attachment) return record

      return {
        ...record,
        url: attachment.url,
        attachmentId: attachment.id,
        mimeType: attachment.mimeType ?? record.mimeType,
        name: attachment.name ?? record.name,
        width: attachment.width ?? record.width,
        height: attachment.height ?? record.height,
      }
    })
  }
}
