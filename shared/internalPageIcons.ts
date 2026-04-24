export type InternalPageIconKey = 'agent' | 'history' | 'downloads' | 'settings'

export const INTERNAL_PAGE_AGENT_ICON_PUBLIC_PATH = './logo_pure.png'
export const INTERNAL_PAGE_AGENT_ICON_FILE_NAME = 'logo_pure.png'

const ICON_STROKE = '#64748b'

function toDataUrl(svg: string) {
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`
}

const HISTORY_ICON_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${ICON_STROKE}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
  <path d="M4 12a8 8 0 1 0 8-8 8.4 8.4 0 0 0-5.7 2.2" />
  <path d="M4 4v4h4" />
  <path d="M12 8v4l3 2" />
</svg>
`.trim()

const DOWNLOADS_ICON_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${ICON_STROKE}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
  <path d="M12 4v10" />
  <path d="m16 10-4 4-4-4" />
  <path d="M5 19h14" />
</svg>
`.trim()

const SETTINGS_ICON_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${ICON_STROKE}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
  <path d="M10.3 4.3c.4-1.7 2.9-1.7 3.4 0a1.7 1.7 0 0 0 2.5 1.1c1.5-.9 3.3.8 2.4 2.4a1.7 1.7 0 0 0 1 2.5c1.8.4 1.8 2.9 0 3.4a1.7 1.7 0 0 0-1.1 2.5c.9 1.5-.8 3.3-2.4 2.4a1.7 1.7 0 0 0-2.5 1c-.4 1.8-2.9 1.8-3.4 0a1.7 1.7 0 0 0-2.5-1.1c-1.5.9-3.3-.8-2.4-2.4a1.7 1.7 0 0 0-1-2.5c-1.8-.4-1.8-2.9 0-3.4a1.7 1.7 0 0 0 1.1-2.5c-.9-1.5.8-3.3 2.4-2.4a1.7 1.7 0 0 0 2.5-1z" />
  <circle cx="12" cy="12" r="3" />
</svg>
`.trim()

export const INTERNAL_PAGE_VECTOR_ICON_URLS: Record<Exclude<InternalPageIconKey, 'agent'>, string> = {
  history: toDataUrl(HISTORY_ICON_SVG),
  downloads: toDataUrl(DOWNLOADS_ICON_SVG),
  settings: toDataUrl(SETTINGS_ICON_SVG),
}

export function getInternalPageIconKey(rawUrl?: string | null): InternalPageIconKey | null {
  const normalized = String(rawUrl || '').trim().toLowerCase()
  if (!normalized) return null

  if (normalized.startsWith('bret://agent') || /\/bret-agent\.html(?:$|[?#])/.test(normalized)) return 'agent'
  if (normalized.startsWith('bret://history') || /\/bret-history\.html(?:$|[?#])/.test(normalized)) return 'history'
  if (normalized.startsWith('bret://downloads') || /\/bret-downloads\.html(?:$|[?#])/.test(normalized)) return 'downloads'
  if (normalized.startsWith('bret://settings') || /\/bret-settings\.html(?:$|[?#])/.test(normalized)) return 'settings'

  return null
}

export function getInternalPageIconUrl(rawUrl?: string | null) {
  const key = getInternalPageIconKey(rawUrl)
  if (!key) return undefined
  if (key === 'agent') return INTERNAL_PAGE_AGENT_ICON_PUBLIC_PATH
  return INTERNAL_PAGE_VECTOR_ICON_URLS[key]
}
