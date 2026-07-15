import fs from 'node:fs'
import { DEFAULT_BROWSER_SETTINGS } from './constants'
import type { BookmarksBarMode, BrowserLanguage, BrowserSettings, BrowserTheme, NewTabShortcut, SearchEngineKey } from '../../../../shared/contracts/browserSettings'

export function isSearchEngineKey(value: string | null): value is SearchEngineKey {
  return value === 'google' || value === 'bing' || value === 'baidu'
}

export function isBrowserLanguage(value: string | null): value is BrowserLanguage {
  return value === 'system' || value === 'en' || value === 'zh-CN'
}

export function isBrowserTheme(value: string | null): value is BrowserTheme {
  return value === 'system' || value === 'light' || value === 'dark'
}

export function isBookmarksBarMode(value: string | null): value is BookmarksBarMode {
  return value === 'always' || value === 'internal-only'
}

export function parseBooleanParam(value: string | null, fallback: boolean) {
  if (value === '1' || value === 'true') return true
  if (value === '0' || value === 'false') return false
  return fallback
}

function normalizeNewTabShortcuts(value: unknown): NewTabShortcut[] {
  if (!Array.isArray(value)) return DEFAULT_BROWSER_SETTINGS.newTabShortcuts.map((item) => ({ ...item }))
  const normalized = value
    .map((item) => {
      if (!item || typeof item !== 'object') return null
      const payload = item as Record<string, unknown>
      const id = typeof payload.id === 'string' ? payload.id.trim() : ''
      const name = typeof payload.name === 'string' ? payload.name.trim() : ''
      const url = typeof payload.url === 'string' ? payload.url.trim() : ''
      const favicon = typeof payload.favicon === 'string' ? payload.favicon.trim() : ''
      if (!id || !name || !url) return null
      return {
        id,
        name,
        url,
        ...(favicon ? { favicon } : {}),
      }
    })
    .filter((item): item is NewTabShortcut => Boolean(item))
    .slice(0, 10)

  return normalized.length ? normalized : DEFAULT_BROWSER_SETTINGS.newTabShortcuts.map((item) => ({ ...item }))
}

export function loadSettingsFromDisk(storagePath: string): BrowserSettings {
  try {
    const raw = fs.readFileSync(storagePath, 'utf-8')
    const parsed = JSON.parse(raw) as Partial<BrowserSettings>
    const parsedSearchEngine = parsed.searchEngine ?? null
    const parsedLanguage = parsed.language ?? null
    const parsedTheme = parsed.theme ?? null
    const parsedBookmarksBarMode = parsed.bookmarksBarMode ?? null
    return {
      searchEngine: isSearchEngineKey(parsedSearchEngine)
        ? parsedSearchEngine
        : DEFAULT_BROWSER_SETTINGS.searchEngine,
      homePage: typeof parsed.homePage === 'string' && parsed.homePage.trim()
        ? parsed.homePage.trim()
        : DEFAULT_BROWSER_SETTINGS.homePage,
      documentConverterToolId: typeof parsed.documentConverterToolId === 'string' && parsed.documentConverterToolId.trim()
        ? parsed.documentConverterToolId.trim()
        : null,
      askBeforeDownload: typeof parsed.askBeforeDownload === 'boolean'
        ? parsed.askBeforeDownload
        : DEFAULT_BROWSER_SETTINGS.askBeforeDownload,
      sendDoNotTrack: typeof parsed.sendDoNotTrack === 'boolean'
        ? parsed.sendDoNotTrack
        : DEFAULT_BROWSER_SETTINGS.sendDoNotTrack,
      blockThirdPartyCookies: typeof parsed.blockThirdPartyCookies === 'boolean'
        ? parsed.blockThirdPartyCookies
        : DEFAULT_BROWSER_SETTINGS.blockThirdPartyCookies,
      language: isBrowserLanguage(parsedLanguage)
        ? parsedLanguage
        : DEFAULT_BROWSER_SETTINGS.language,
      theme: isBrowserTheme(parsedTheme)
        ? parsedTheme
        : DEFAULT_BROWSER_SETTINGS.theme,
      bookmarksBarMode: isBookmarksBarMode(parsedBookmarksBarMode)
        ? parsedBookmarksBarMode
        : DEFAULT_BROWSER_SETTINGS.bookmarksBarMode,
      newTabShortcuts: normalizeNewTabShortcuts(parsed.newTabShortcuts),
    }
  } catch {
    return {
      ...DEFAULT_BROWSER_SETTINGS,
      newTabShortcuts: DEFAULT_BROWSER_SETTINGS.newTabShortcuts.map((item) => ({ ...item })),
    }
  }
}

export function saveSettingsToDisk(storagePath: string, settings: BrowserSettings) {
  try {
    fs.writeFileSync(storagePath, JSON.stringify(settings, null, 2), 'utf-8')
  } catch {
    // 忽略写入失败，保持运行时可用
  }
}
