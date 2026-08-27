export type SearchEngineKey = 'google' | 'bing' | 'baidu'

export type BrowserLanguage = 'system' | 'en' | 'zh-CN'

export type BrowserTheme = 'system' | 'light' | 'dark'

export type BookmarksBarMode = 'always' | 'internal-only'

export type NewTabShortcut = {
  id: string
  name: string
  url: string
  favicon?: string
}

export const BUILTIN_AGENTOS_SHORTCUT_ID = 'agentos'
export const BUILTIN_AGENTOS_SHORTCUT_URL = 'https://www.agent-os.net'
export const BUILTIN_AGENTOS_FAVICON_URL = 'https://www.agent-os.net/assets/images/agentos-desktop-logo.png'
export const BUILTIN_AGENTOS_SHORTCUT: NewTabShortcut = {
  id: BUILTIN_AGENTOS_SHORTCUT_ID,
  name: 'AgentOS',
  url: BUILTIN_AGENTOS_SHORTCUT_URL,
}

function normalizeShortcutUrlForComparison(url: string) {
  const normalized = String(url || '').trim()
  if (!normalized) return ''
  try {
    const parsed = new URL(normalized)
    if (!/^https?:$/i.test(parsed.protocol)) return normalized.toLowerCase()
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase()
    const pathname = (parsed.pathname || '/').replace(/\/+$/, '') || '/'
    return `${parsed.protocol.toLowerCase()}//${host}${pathname}`
  } catch {
    return normalized.toLowerCase()
  }
}

export function normalizeNewTabShortcuts(value: unknown, fallback: NewTabShortcut[] = [BUILTIN_AGENTOS_SHORTCUT]): NewTabShortcut[] {
  const normalizeItems = (input: unknown): NewTabShortcut[] => {
    if (!Array.isArray(input)) return []
    return input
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
  }

  const normalized = normalizeItems(value)
  const fallbackItems = normalizeItems(fallback)
  const source = Array.isArray(value) ? normalized : fallbackItems
  const builtinUrl = normalizeShortcutUrlForComparison(BUILTIN_AGENTOS_SHORTCUT_URL)
  const seenBuiltin = { value: false }
  const sanitized = source.filter((item) => {
    const isBuiltin = item.id === BUILTIN_AGENTOS_SHORTCUT_ID || normalizeShortcutUrlForComparison(item.url) === builtinUrl
    if (!isBuiltin) return true
    if (seenBuiltin.value) return false
    seenBuiltin.value = true
    return true
  }).map((item) => (
    item.id === BUILTIN_AGENTOS_SHORTCUT_ID || normalizeShortcutUrlForComparison(item.url) === builtinUrl
      ? { ...BUILTIN_AGENTOS_SHORTCUT }
      : item
  ))

  return sanitized.slice(0, 10)
}

export type BrowserSettings = {
  searchEngine: SearchEngineKey
  homePage: string
  documentConverterToolId: string | null
  askBeforeDownload: boolean
  sendDoNotTrack: boolean
  blockThirdPartyCookies: boolean
  language: BrowserLanguage
  theme: BrowserTheme
  bookmarksBarMode: BookmarksBarMode
  newTabShortcuts: NewTabShortcut[]
}
