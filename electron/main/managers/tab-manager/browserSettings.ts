import fs from 'node:fs'
import { DEFAULT_BROWSER_SETTINGS } from './constants'
import type { BrowserSettings, SearchEngineKey } from './types'

export function isSearchEngineKey(value: string | null): value is SearchEngineKey {
  return value === 'google' || value === 'bing' || value === 'baidu'
}

export function parseBooleanParam(value: string | null, fallback: boolean) {
  if (value === '1' || value === 'true') return true
  if (value === '0' || value === 'false') return false
  return fallback
}

export function loadSettingsFromDisk(storagePath: string): BrowserSettings {
  try {
    const raw = fs.readFileSync(storagePath, 'utf-8')
    const parsed = JSON.parse(raw) as Partial<BrowserSettings>
    const parsedSearchEngine = parsed.searchEngine ?? null
    return {
      searchEngine: isSearchEngineKey(parsedSearchEngine)
        ? parsedSearchEngine
        : DEFAULT_BROWSER_SETTINGS.searchEngine,
      homePage: typeof parsed.homePage === 'string' && parsed.homePage.trim()
        ? parsed.homePage.trim()
        : DEFAULT_BROWSER_SETTINGS.homePage,
      askBeforeDownload: typeof parsed.askBeforeDownload === 'boolean'
        ? parsed.askBeforeDownload
        : DEFAULT_BROWSER_SETTINGS.askBeforeDownload,
      sendDoNotTrack: typeof parsed.sendDoNotTrack === 'boolean'
        ? parsed.sendDoNotTrack
        : DEFAULT_BROWSER_SETTINGS.sendDoNotTrack,
      blockThirdPartyCookies: typeof parsed.blockThirdPartyCookies === 'boolean'
        ? parsed.blockThirdPartyCookies
        : DEFAULT_BROWSER_SETTINGS.blockThirdPartyCookies,
    }
  } catch {
    return { ...DEFAULT_BROWSER_SETTINGS }
  }
}

export function saveSettingsToDisk(storagePath: string, settings: BrowserSettings) {
  try {
    fs.writeFileSync(storagePath, JSON.stringify(settings, null, 2), 'utf-8')
  } catch {
    // 忽略写入失败，保持运行时可用
  }
}
