import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import type { DownloadBucket, DownloadQueryOptions, DownloadQueryResult, DownloadRecord, DownloadRecordState } from './tab-manager/types'

type DownloadRow = {
  id: string
  url: string
  filename: string
  save_path: string | null
  state: DownloadRecordState
  received_bytes: number
  total_bytes: number
  started_at: number
  completed_at: number | null
  created_at: number
  updated_at: number
}

function normalizeDownloadRecord(row: DownloadRow): DownloadRecord {
  return {
    id: row.id,
    url: row.url,
    filename: row.filename,
    savePath: row.save_path || undefined,
    state: row.state,
    receivedBytes: row.received_bytes,
    totalBytes: row.total_bytes,
    startedAt: row.started_at,
    completedAt: row.completed_at || undefined,
  }
}

function getBucketRange(bucket: DownloadBucket, now = new Date()) {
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

export class DownloadDatabase {
  private readonly db: Database

  constructor(dbPath: string, legacyJsonPath?: string) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true })
    this.db = new Database(dbPath)
    this.db.pragma('journal_mode = WAL')
    this.migrate()
    if (legacyJsonPath) {
      this.importLegacyJsonIfNeeded(legacyJsonPath)
    }
    this.markTransientDownloadsInterrupted()
  }

  listAll(): DownloadRecord[] {
    const rows = this.db.prepare(`
      SELECT id, url, filename, save_path, state, received_bytes, total_bytes, started_at, completed_at, created_at, updated_at
      FROM download_records
      ORDER BY started_at DESC, created_at DESC
    `).all() as DownloadRow[]
    return rows.map(normalizeDownloadRecord)
  }

  listRecent(limit = 50): DownloadRecord[] {
    const safeLimit = Math.max(1, Math.min(limit, 1000))
    const rows = this.db.prepare(`
      SELECT id, url, filename, save_path, state, received_bytes, total_bytes, started_at, completed_at, created_at, updated_at
      FROM download_records
      ORDER BY started_at DESC, created_at DESC
      LIMIT ?
    `).all(safeLimit) as DownloadRow[]
    return rows.map(normalizeDownloadRecord)
  }

  query(options: DownloadQueryOptions): DownloadQueryResult {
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
      clauses.push('started_at >= @min')
      params.min = range.min
    }
    if (typeof range.max === 'number') {
      clauses.push('started_at < @max')
      params.max = range.max
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
    const countRow = this.db.prepare(`
      SELECT COUNT(1) AS count
      FROM download_records
      ${where}
    `).get(params) as { count?: number } | undefined

    const rows = this.db.prepare(`
      SELECT id, url, filename, save_path, state, received_bytes, total_bytes, started_at, completed_at, created_at, updated_at
      FROM download_records
      ${where}
      ORDER BY started_at DESC, created_at DESC
      LIMIT @limit OFFSET @offset
    `).all(params) as DownloadRow[]

    const total = typeof countRow?.count === 'number' ? countRow.count : 0
    return {
      bucket,
      records: rows.map(normalizeDownloadRecord),
      total,
      hasMore: safeOffset + rows.length < total,
    }
  }

  upsert(record: DownloadRecord) {
    const now = Date.now()
    this.db.prepare(`
      INSERT INTO download_records (
        id, url, filename, save_path, state, received_bytes, total_bytes, started_at, completed_at, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        url = excluded.url,
        filename = excluded.filename,
        save_path = excluded.save_path,
        state = excluded.state,
        received_bytes = excluded.received_bytes,
        total_bytes = excluded.total_bytes,
        started_at = excluded.started_at,
        completed_at = excluded.completed_at,
        updated_at = excluded.updated_at
    `).run(
      record.id,
      record.url,
      record.filename,
      record.savePath || null,
      record.state,
      record.receivedBytes,
      record.totalBytes,
      record.startedAt,
      record.completedAt || null,
      record.startedAt,
      now,
    )
  }

  remove(id: string) {
    const result = this.db.prepare('DELETE FROM download_records WHERE id = ?').run(id)
    return result.changes > 0
  }

  clear() {
    this.db.prepare('DELETE FROM download_records').run()
  }

  private migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS download_records (
        id TEXT PRIMARY KEY,
        url TEXT NOT NULL,
        filename TEXT NOT NULL,
        save_path TEXT,
        state TEXT NOT NULL,
        received_bytes INTEGER NOT NULL DEFAULT 0,
        total_bytes INTEGER NOT NULL DEFAULT 0,
        started_at INTEGER NOT NULL,
        completed_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_download_records_started_at
      ON download_records(started_at DESC, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_download_records_state
      ON download_records(state, started_at DESC);
    `)
  }

  private markTransientDownloadsInterrupted() {
    this.db.prepare(`
      UPDATE download_records
      SET state = 'interrupted', updated_at = ?
      WHERE state IN ('in_progress', 'paused')
    `).run(Date.now())
  }

  private importLegacyJsonIfNeeded(legacyJsonPath: string) {
    const row = this.db.prepare('SELECT COUNT(1) AS count FROM download_records').get() as { count?: number } | undefined
    if ((row?.count || 0) > 0) return
    if (!fs.existsSync(legacyJsonPath)) return

    try {
      const raw = fs.readFileSync(legacyJsonPath, 'utf-8')
      const parsed = JSON.parse(raw)
      if (!Array.isArray(parsed) || !parsed.length) return

      const insert = this.db.prepare(`
        INSERT OR IGNORE INTO download_records (
          id, url, filename, save_path, state, received_bytes, total_bytes, started_at, completed_at, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)

      for (const item of parsed) {
        if (!item || typeof item !== 'object') continue
        const record = item as Record<string, unknown>
        const id = typeof record.id === 'string' && record.id ? record.id : null
        const url = typeof record.url === 'string' ? record.url : ''
        const filename = typeof record.filename === 'string' && record.filename ? record.filename : 'download'
        const startedAt = typeof record.startedAt === 'number' ? record.startedAt : Date.now()
        if (!id || !url) continue
        const state = record.state === 'in_progress' || record.state === 'paused'
          ? 'interrupted'
          : (record.state === 'completed' || record.state === 'cancelled' || record.state === 'interrupted'
            ? record.state
            : 'interrupted')
        const savePath = typeof record.savePath === 'string' && record.savePath ? record.savePath : null
        const receivedBytes = typeof record.receivedBytes === 'number' ? Math.max(0, Math.floor(record.receivedBytes)) : 0
        const totalBytes = typeof record.totalBytes === 'number' ? Math.max(0, Math.floor(record.totalBytes)) : 0
        const completedAt = typeof record.completedAt === 'number' ? record.completedAt : null
        insert.run(id, url, filename, savePath, state, receivedBytes, totalBytes, startedAt, completedAt, startedAt, startedAt)
      }
    } catch {
      // Ignore migration failures and continue with an empty database.
    }
  }
}
