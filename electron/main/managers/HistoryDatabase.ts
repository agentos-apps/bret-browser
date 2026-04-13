import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import type { HistoryBucket, HistoryQueryOptions, HistoryQueryResult, HistoryRecord } from './tab-manager/types'

type HistoryRow = {
  id: string
  url: string
  title: string
  favicon: string | null
  last_visited: number
  visit_count: number
}

function normalizeHistoryRecord(row: HistoryRow): HistoryRecord {
  return {
    id: row.id,
    url: row.url,
    title: row.title,
    favicon: row.favicon || undefined,
    lastVisited: row.last_visited,
    visitCount: row.visit_count,
  }
}

function escapeLike(value: string) {
  return value.replace(/([\\%_])/g, '\\$1')
}

function getBucketRange(bucket: HistoryBucket, now = new Date()) {
  const current = new Date(now)
  const startOfToday = new Date(current.getFullYear(), current.getMonth(), current.getDate()).getTime()
  const day = current.getDay()
  const mondayOffset = day === 0 ? 6 : day - 1
  const startOfWeek = new Date(current.getFullYear(), current.getMonth(), current.getDate() - mondayOffset).getTime()
  const startOfMonth = new Date(current.getFullYear(), current.getMonth(), 1).getTime()

  if (bucket === 'today') {
    return { min: startOfToday, max: null }
  }
  if (bucket === 'week') {
    return { min: startOfWeek, max: startOfToday }
  }
  if (bucket === 'month') {
    return { min: startOfMonth, max: startOfWeek }
  }
  return { min: null, max: startOfMonth }
}

export class HistoryDatabase {
  private readonly db: Database

  constructor(dbPath: string, legacyJsonPath?: string) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true })
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    this.migrate()
    if (legacyJsonPath) {
      this.importLegacyJsonIfNeeded(legacyJsonPath)
    }
  }

  listRecent(limit = 200): HistoryRecord[] {
    const safeLimit = Math.max(1, Math.min(limit, 1000))
    const rows = this.db.prepare(`
      SELECT id, url, title, favicon, last_visited, visit_count
      FROM history_records
      ORDER BY last_visited DESC
      LIMIT ?
    `).all(safeLimit) as HistoryRow[]
    return rows.map(normalizeHistoryRecord)
  }

  query(options: HistoryQueryOptions): HistoryQueryResult {
    const bucket = options.bucket
    const safeLimit = Math.max(1, Math.min(options.limit ?? 50, 200))
    const safeOffset = Math.max(0, options.offset ?? 0)
    const params: Record<string, unknown> = {
      limit: safeLimit,
      offset: safeOffset,
    }
    const clauses: string[] = []
    const range = getBucketRange(bucket)

    if (typeof range.min === 'number') {
      clauses.push('last_visited >= @min')
      params.min = range.min
    }
    if (typeof range.max === 'number') {
      clauses.push('last_visited < @max')
      params.max = range.max
    }

    const query = String(options.query || '').trim()
    if (query) {
      clauses.push("(title LIKE @query ESCAPE '\\' OR url LIKE @query ESCAPE '\\')")
      params.query = `%${escapeLike(query)}%`
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
    const countRow = this.db.prepare(`
      SELECT COUNT(1) AS count
      FROM history_records
      ${where}
    `).get(params) as { count?: number } | undefined

    const rows = this.db.prepare(`
      SELECT id, url, title, favicon, last_visited, visit_count
      FROM history_records
      ${where}
      ORDER BY last_visited DESC
      LIMIT @limit OFFSET @offset
    `).all(params) as HistoryRow[]

    const total = typeof countRow?.count === 'number' ? countRow.count : 0
    return {
      bucket,
      records: rows.map(normalizeHistoryRecord),
      total,
      hasMore: safeOffset + rows.length < total,
    }
  }

  upsertVisit(input: { url: string; title: string; favicon?: string; lastVisited?: number }): HistoryRecord {
    const now = typeof input.lastVisited === 'number' ? input.lastVisited : Date.now()
    const existing = this.db.prepare(`
      SELECT id, url, title, favicon, last_visited, visit_count
      FROM history_records
      WHERE url = ?
      LIMIT 1
    `).get(input.url) as HistoryRow | undefined

    if (existing) {
      const title = input.title || existing.title || input.url
      const favicon = input.favicon || existing.favicon
      this.db.prepare(`
        UPDATE history_records
        SET title = ?, favicon = ?, last_visited = ?, visit_count = visit_count + 1, updated_at = ?
        WHERE id = ?
      `).run(title, favicon || null, now, now, existing.id)

      return {
        id: existing.id,
        url: existing.url,
        title,
        favicon: favicon || undefined,
        lastVisited: now,
        visitCount: existing.visit_count + 1,
      }
    }

    const record: HistoryRecord = {
      id: `history-${randomUUID()}`,
      url: input.url,
      title: input.title || input.url,
      favicon: input.favicon,
      lastVisited: now,
      visitCount: 1,
    }

    this.db.prepare(`
      INSERT INTO history_records (id, url, title, favicon, last_visited, visit_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(record.id, record.url, record.title, record.favicon || null, record.lastVisited, record.visitCount, now, now)

    return record
  }

  updateByUrl(url: string, patch: { title?: string; favicon?: string }) {
    const existing = this.db.prepare(`
      SELECT id, url, title, favicon, last_visited, visit_count
      FROM history_records
      WHERE url = ?
      LIMIT 1
    `).get(url) as HistoryRow | undefined
    if (!existing) return false

    const title = patch.title || existing.title
    const favicon = patch.favicon || existing.favicon
    if (title === existing.title && (favicon || null) === existing.favicon) {
      return false
    }

    this.db.prepare(`
      UPDATE history_records
      SET title = ?, favicon = ?, updated_at = ?
      WHERE id = ?
    `).run(title, favicon || null, Date.now(), existing.id)
    return true
  }

  remove(id: string) {
    const result = this.db.prepare('DELETE FROM history_records WHERE id = ?').run(id)
    return result.changes > 0
  }

  clear() {
    this.db.prepare('DELETE FROM history_records').run()
  }

  private migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS history_records (
        id TEXT PRIMARY KEY,
        url TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        favicon TEXT,
        last_visited INTEGER NOT NULL,
        visit_count INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_history_records_last_visited
      ON history_records(last_visited DESC);
    `)
  }

  private importLegacyJsonIfNeeded(legacyJsonPath: string) {
    const row = this.db.prepare('SELECT COUNT(1) AS count FROM history_records').get() as { count?: number } | undefined
    if ((row?.count || 0) > 0) return
    if (!fs.existsSync(legacyJsonPath)) return

    try {
      const raw = fs.readFileSync(legacyJsonPath, 'utf-8')
      const parsed = JSON.parse(raw)
      if (!Array.isArray(parsed) || !parsed.length) return

      const insert = this.db.prepare(`
        INSERT OR IGNORE INTO history_records (id, url, title, favicon, last_visited, visit_count, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)

      for (const item of parsed) {
        if (!item || typeof item !== 'object') continue
        const record = item as Record<string, unknown>
        const url = typeof record.url === 'string' ? record.url : ''
        if (!url) continue
        const lastVisited = typeof record.lastVisited === 'number' ? record.lastVisited : Date.now()
        const title = typeof record.title === 'string' && record.title.trim() ? record.title : url
        const visitCount = typeof record.visitCount === 'number' && record.visitCount > 0 ? Math.floor(record.visitCount) : 1
        const id = typeof record.id === 'string' && record.id ? record.id : `history-${randomUUID()}`
        const favicon = typeof record.favicon === 'string' && record.favicon ? record.favicon : null
        insert.run(id, url, title, favicon, lastVisited, visitCount, lastVisited, lastVisited)
      }
    } catch {
      // Ignore migration failures and continue with an empty database.
    }
  }
}
