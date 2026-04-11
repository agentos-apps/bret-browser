import fs from 'node:fs'
import type { BookmarkItem, DownloadRecord, HistoryRecord } from './types'

export function loadHistoryFromDisk(storagePath: string): HistoryRecord[] {
  try {
    if (!fs.existsSync(storagePath)) return []
    const raw = fs.readFileSync(storagePath, 'utf-8')
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveHistoryToDisk(storagePath: string, history: HistoryRecord[]) {
  try {
    fs.writeFileSync(storagePath, JSON.stringify(history, null, 2), 'utf-8')
  } catch {
    // Ignore write failures
  }
}

export function loadBookmarksFromDisk(storagePath: string): BookmarkItem[] {
  try {
    if (!fs.existsSync(storagePath)) return []
    const raw = fs.readFileSync(storagePath, 'utf-8')
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function saveBookmarksToDisk(storagePath: string, bookmarks: BookmarkItem[]) {
  try {
    fs.writeFileSync(storagePath, JSON.stringify(bookmarks, null, 2), 'utf-8')
  } catch {
    // Ignore write failures
  }
}

export function loadDownloadsFromDisk(storagePath: string): DownloadRecord[] {
  try {
    if (!fs.existsSync(storagePath)) return []
    const raw = fs.readFileSync(storagePath, 'utf-8')
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    
    // Clean up potentially stale in-progress states
    return parsed.map(record => {
      if (record.state === 'in_progress' || record.state === 'paused') {
        return { ...record, state: 'interrupted' }
      }
      return record
    })
  } catch {
    return []
  }
}

export function saveDownloadsToDisk(storagePath: string, downloads: DownloadRecord[]) {
  try {
    fs.writeFileSync(storagePath, JSON.stringify(downloads, null, 2), 'utf-8')
  } catch {
    // Ignore write failures
  }
}
