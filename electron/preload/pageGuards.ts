const SHELL_VIEW_NAMES = new Set(['host', 'top', 'side', 'overlay'])
const SHELL_ENTRY_PATHS = new Set(['/', '/index.html'])

export function resolveDevServerOrigin(rawUrl?: string) {
  if (!rawUrl) return null
  try {
    return new URL(rawUrl).origin.toLowerCase()
  } catch {
    return null
  }
}

function getFileNameFromUrl(url: URL) {
  const decodedPath = decodeURIComponent(url.pathname || '')
  const segments = decodedPath.split('/')
  return (segments[segments.length - 1] || '').toLowerCase()
}

function normalizePathname(pathname: string) {
  const trimmed = pathname.toLowerCase().replace(/\/+$/, '')
  return trimmed || '/'
}

export function isShellViewPage(url: URL, devServerOrigin: string | null) {
  const view = (url.searchParams.get('view') || '').toLowerCase()
  if (!SHELL_VIEW_NAMES.has(view)) return false

  if (url.protocol === 'file:') {
    const fileName = getFileNameFromUrl(url)
    if (fileName !== 'index.html') return false

    const decodedPath = decodeURIComponent(url.pathname || '').toLowerCase()
    return decodedPath.includes('/dist/index.html') || decodedPath.includes('.asar/dist/index.html')
  }

  if (url.protocol === 'http:' || url.protocol === 'https:') {
    if (!devServerOrigin) return false
    if (url.origin.toLowerCase() !== devServerOrigin) return false
    return SHELL_ENTRY_PATHS.has(normalizePathname(url.pathname || '/'))
  }

  return false
}

export function isSettingsPage(url: URL, devServerOrigin: string | null = null) {
  if (url.protocol === 'file:') {
    return getFileNameFromUrl(url) === 'bret-settings.html'
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  if (!devServerOrigin || url.origin.toLowerCase() !== devServerOrigin) return false
  return normalizePathname(url.pathname || '/') === '/bret-settings.html'
}

export function isHistoryPage(url: URL) {
  if (url.protocol !== 'file:') return false
  return getFileNameFromUrl(url) === 'bret-history.html'
}

export function isDownloadsPage(url: URL) {
  if (url.protocol !== 'file:') return false
  return getFileNameFromUrl(url) === 'bret-downloads.html'
}

export function isAgentPage(url: URL, devServerOrigin: string | null = null) {
  if (url.protocol === 'file:') {
    return getFileNameFromUrl(url) === 'bret-agent.html'
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  if (!devServerOrigin || url.origin.toLowerCase() !== devServerOrigin) return false
  return normalizePathname(url.pathname || '/') === '/bret-agent.html'
}
