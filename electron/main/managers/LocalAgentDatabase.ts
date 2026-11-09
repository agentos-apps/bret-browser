import { app } from 'electron'
import Database from 'better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'
import type { AgentPageContext } from '../../../shared/agentPageContext'

export type LocalAgentSession = {
  id: string
  title: string
  surface: 'sidebar' | 'fullpage'
  boundTabId?: number
  siteKey?: string
  lastPageUrl?: string
  favicon?: string
  contextUpdatedAt?: number
  createdAt: number
  updatedAt: number
}

type SessionRow = {
  session_id: string
  title: string
  surface: 'sidebar' | 'fullpage'
  site_key: string | null
  last_page_url: string | null
  favicon: string | null
  context_updated_at: number | null
  bound_tab_id: number | null
  created_at: number
  updated_at: number
}

const SCHEMA_VERSION = 3

function normalizeTimestamp(value: unknown, fallback = Date.now()): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    if (!Number.isNaN(parsed)) return parsed
  }
  return fallback
}

export class LocalAgentDatabase {
  private readonly db: Database

  constructor() {
    const runtimeDir = path.join(app.getPath('userData'), 'local-agent')
    fs.mkdirSync(runtimeDir, { recursive: true })
    this.db = new Database(path.join(runtimeDir, 'agent.db'))
    this.db.pragma('journal_mode = WAL')
    this.migrate(runtimeDir)
  }

  listSessions(): LocalAgentSession[] {
    const rows = this.db.prepare(`
      SELECT session_id, title, surface, site_key, last_page_url, favicon,
             context_updated_at, bound_tab_id, created_at, updated_at
      FROM agent_sessions
      ORDER BY updated_at DESC, created_at DESC
    `).all() as SessionRow[]
    return rows.map(mapSessionRow)
  }

  getSession(sessionId: string): LocalAgentSession | null {
    const row = this.db.prepare(`
      SELECT session_id, title, surface, site_key, last_page_url, favicon,
             context_updated_at, bound_tab_id, created_at, updated_at
      FROM agent_sessions
      WHERE session_id = ?
      LIMIT 1
    `).get(sessionId) as SessionRow | undefined
    return row ? mapSessionRow(row) : null
  }

  findLatestSessionBySiteKey(siteKey: string): LocalAgentSession | null {
    const normalizedSiteKey = siteKey.trim().toLowerCase()
    if (!normalizedSiteKey) return null
    const row = this.db.prepare(`
      SELECT session_id, title, surface, site_key, last_page_url, favicon,
             context_updated_at, bound_tab_id, created_at, updated_at
      FROM agent_sessions
      WHERE site_key = ?
      ORDER BY context_updated_at DESC, updated_at DESC, created_at DESC
      LIMIT 1
    `).get(normalizedSiteKey) as SessionRow | undefined
    return row ? mapSessionRow(row) : null
  }

  createSession(
    sessionId: string,
    surface: 'sidebar' | 'fullpage',
    pageContext?: AgentPageContext | null,
    createdAt = Date.now(),
  ): LocalAgentSession {
    const session: LocalAgentSession = {
      id: sessionId,
      title: '新聊天',
      surface,
      ...(pageContext ? {
        siteKey: pageContext.siteKey,
        lastPageUrl: pageContext.url,
        ...(pageContext.favicon ? { favicon: pageContext.favicon } : {}),
        contextUpdatedAt: createdAt,
      } : {}),
      createdAt,
      updatedAt: createdAt,
    }
    this.db.prepare(`
      INSERT INTO agent_sessions (
        session_id, title, surface, site_key, last_page_url, favicon,
        context_updated_at, created_at, updated_at
      ) VALUES (
        @session_id, @title, @surface, @site_key, @last_page_url, @favicon,
        @context_updated_at, @created_at, @updated_at
      )
    `).run(toSessionParams(session))
    return session
  }

  findSessionByBoundTabId(tabId: number): LocalAgentSession | null {
    if (!Number.isFinite(tabId)) return null
    const row = this.db.prepare(`
      SELECT session_id, title, surface, site_key, last_page_url, favicon,
             context_updated_at, bound_tab_id, created_at, updated_at
      FROM agent_sessions
      WHERE bound_tab_id = ?
      ORDER BY updated_at DESC, created_at DESC
      LIMIT 1
    `).get(Math.trunc(tabId)) as SessionRow | undefined
    return row ? mapSessionRow(row) : null
  }

  bindSessionTab(sessionId: string, tabId: number | null): LocalAgentSession | null {
    if (!this.getSession(sessionId)) return null
  if (tabId !== null && Number.isFinite(tabId)) {
      const normalizedTabId = Math.trunc(tabId)
      this.db.prepare(`
        UPDATE agent_sessions
        SET bound_tab_id = NULL
        WHERE bound_tab_id = ? AND session_id != ?
      `).run(normalizedTabId, sessionId)
      this.db.prepare(`
        UPDATE agent_sessions
        SET bound_tab_id = ?
        WHERE session_id = ?
      `).run(normalizedTabId, sessionId)
    } else {
      this.db.prepare(`
        UPDATE agent_sessions
        SET bound_tab_id = NULL
        WHERE session_id = ?
      `).run(sessionId)
    }
    return this.getSession(sessionId)
  }

  clearBoundTabId(tabId: number): void {
    if (!Number.isFinite(tabId)) return
    this.db.prepare(`
      UPDATE agent_sessions
      SET bound_tab_id = NULL
      WHERE bound_tab_id = ?
    `).run(Math.trunc(tabId))
  }

  bindSessionContext(sessionId: string, pageContext: AgentPageContext, contextUpdatedAt = Date.now()): LocalAgentSession | null {
    const current = this.getSession(sessionId)
    if (!current) return null
    const favicon = pageContext.favicon || (current.siteKey === pageContext.siteKey ? current.favicon : undefined)
    const result = this.db.prepare(`
      UPDATE agent_sessions
      SET site_key = ?, last_page_url = ?, favicon = ?, context_updated_at = ?
      WHERE session_id = ?
    `).run(
      pageContext.siteKey,
      pageContext.url,
      favicon || null,
      contextUpdatedAt,
      sessionId,
    )
    return result.changes > 0 ? this.getSession(sessionId) : null
  }

  renameSession(sessionId: string, title: string): LocalAgentSession | null {
    const normalizedTitle = title.trim() || '新聊天'
    const result = this.db.prepare(`
      UPDATE agent_sessions
      SET title = ?
      WHERE session_id = ?
    `).run(normalizedTitle, sessionId)
    return result.changes > 0 ? this.getSession(sessionId) : null
  }

  touchSession(sessionId: string, options: { title?: string; updatedAt?: number } = {}): LocalAgentSession | null {
    const current = this.getSession(sessionId)
    if (!current) return null
    const title = typeof options.title === 'string' && options.title.trim()
      ? options.title.trim()
      : current.title
    const updatedAt = normalizeTimestamp(options.updatedAt, Date.now())
    this.db.prepare(`
      UPDATE agent_sessions
      SET title = ?, updated_at = ?
      WHERE session_id = ?
    `).run(title, updatedAt, sessionId)
    return this.getSession(sessionId)
  }

  deleteSession(sessionId: string): void {
    this.db.prepare('DELETE FROM agent_sessions WHERE session_id = ?').run(sessionId)
  }

  close(): void {
    this.db.close()
  }

  private migrate(runtimeDir: string): void {
    const versionRows = this.db.pragma('user_version') as Array<{ user_version?: number }>
    const currentVersion = Number(versionRows[0]?.user_version) || 0
    if (currentVersion === 0) {
      const migrate = (this.db as Database & {
        transaction: <T extends (...args: never[]) => unknown>(fn: T) => T
      }).transaction(() => {
        this.db.exec(`
          DROP TABLE IF EXISTS agent_message_attachments;
          DROP TABLE IF EXISTS agent_message_tool_calls;
          DROP TABLE IF EXISTS agent_messages;
          DROP TABLE IF EXISTS agent_sessions;
          CREATE TABLE agent_sessions (
            session_id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            surface TEXT NOT NULL DEFAULT 'fullpage',
            site_key TEXT,
            last_page_url TEXT,
            favicon TEXT,
            context_updated_at INTEGER,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
          );
          CREATE INDEX idx_agent_sessions_updated_at
          ON agent_sessions(updated_at DESC, created_at DESC);
          CREATE INDEX idx_agent_sessions_site_context
          ON agent_sessions(site_key, context_updated_at DESC);
          PRAGMA user_version = ${SCHEMA_VERSION};
        `)
      })
      migrate()
      fs.rmSync(path.join(runtimeDir, 'attachments'), { recursive: true, force: true })
      return
    }

    if (currentVersion < 2) {
      const migrate = (this.db as Database & {
        transaction: <T extends (...args: never[]) => unknown>(fn: T) => T
      }).transaction(() => {
        this.db.exec(`
          ALTER TABLE agent_sessions ADD COLUMN site_key TEXT;
          ALTER TABLE agent_sessions ADD COLUMN last_page_url TEXT;
          ALTER TABLE agent_sessions ADD COLUMN favicon TEXT;
          ALTER TABLE agent_sessions ADD COLUMN context_updated_at INTEGER;
          CREATE INDEX IF NOT EXISTS idx_agent_sessions_site_context
          ON agent_sessions(site_key, context_updated_at DESC);
          PRAGMA user_version = 2;
        `)
      })
      migrate()
    }

    if (currentVersion < 3) {
      const migrate = (this.db as Database & {
        transaction: <T extends (...args: never[]) => unknown>(fn: T) => T
      }).transaction(() => {
        this.db.exec(`
          ALTER TABLE agent_sessions ADD COLUMN bound_tab_id INTEGER;
          CREATE INDEX IF NOT EXISTS idx_agent_sessions_bound_tab
          ON agent_sessions(bound_tab_id);
          PRAGMA user_version = ${SCHEMA_VERSION};
        `)
      })
      migrate()
    }

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS agent_sessions (
        session_id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        surface TEXT NOT NULL DEFAULT 'fullpage',
        site_key TEXT,
        last_page_url TEXT,
        favicon TEXT,
        context_updated_at INTEGER,
        bound_tab_id INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_agent_sessions_updated_at
      ON agent_sessions(updated_at DESC, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_agent_sessions_site_context
      ON agent_sessions(site_key, context_updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_agent_sessions_bound_tab
      ON agent_sessions(bound_tab_id);
    `)
  }
}

function mapSessionRow(row: SessionRow): LocalAgentSession {
  return {
    id: row.session_id,
    title: row.title || '新聊天',
    surface: row.surface === 'sidebar' ? 'sidebar' : 'fullpage',
    ...(row.site_key ? { siteKey: row.site_key } : {}),
    ...(row.last_page_url ? { lastPageUrl: row.last_page_url } : {}),
    ...(row.favicon ? { favicon: row.favicon } : {}),
    ...(typeof row.bound_tab_id === 'number' ? { boundTabId: row.bound_tab_id } : {}),
    ...(typeof row.context_updated_at === 'number' ? { contextUpdatedAt: row.context_updated_at } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function toSessionParams(session: LocalAgentSession) {
  return {
    session_id: session.id,
    title: session.title,
    surface: session.surface,
    site_key: session.siteKey || null,
    last_page_url: session.lastPageUrl || null,
    favicon: session.favicon || null,
    context_updated_at: session.contextUpdatedAt || null,
    bound_tab_id: typeof session.boundTabId === 'number' ? session.boundTabId : null,
    created_at: session.createdAt,
    updated_at: session.updatedAt,
  }
}
