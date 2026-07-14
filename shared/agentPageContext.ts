export type AgentPageContext = {
  tabId: number
  url: string
  siteKey: string
  title?: string
  favicon?: string
  loadingState?: 'idle' | 'loading' | 'failed'
}

export type AgentResumeAttachment = {
  id?: string
  name?: string
  mimeType?: string
  dataUrl: string
}

export type AgentSidebarResumeIntent = {
  intentId: string
  sessionId: string
  targetUrl: string
  targetSiteKey: string
  message: string
  modelId?: string
  attachments: AgentResumeAttachment[]
}

export function normalizeAgentSiteKey(rawUrl?: string | null): string | null {
  const value = String(rawUrl || '').trim()
  if (!value) return null

  try {
    const parsed = new URL(value)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null

    const hostname = parsed.hostname
      .trim()
      .toLowerCase()
      .replace(/\.$/, '')
      .replace(/^www\./, '')
    if (!hostname) return null

    const isLocalhost = hostname === 'localhost' || hostname.endsWith('.localhost')
    const isIpv4 = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname)
    const isIpv6 = hostname.includes(':')
    if ((isLocalhost || isIpv4 || isIpv6) && parsed.port) {
      return `${hostname}:${parsed.port}`
    }
    return hostname
  } catch {
    return null
  }
}

export function sanitizeAgentPageUrl(rawUrl?: string | null): string | null {
  const value = String(rawUrl || '').trim()
  if (!value) return null
  try {
    const parsed = new URL(value)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    parsed.username = ''
    parsed.password = ''
    return parsed.toString()
  } catch {
    return null
  }
}

export function createAgentPageContext(input?: {
  id?: number
  url?: string
  title?: string
  favicon?: string
  loadingState?: 'idle' | 'loading' | 'failed'
} | null): AgentPageContext | null {
  if (!input || typeof input.id !== 'number') return null
  const url = sanitizeAgentPageUrl(input.url)
  const siteKey = normalizeAgentSiteKey(url)
  if (!url || !siteKey) return null
  return {
    tabId: input.id,
    url,
    siteKey,
    ...(typeof input.title === 'string' && input.title.trim() ? { title: input.title.trim() } : {}),
    ...(typeof input.favicon === 'string' && input.favicon.trim() ? { favicon: input.favicon.trim() } : {}),
    ...(input.loadingState ? { loadingState: input.loadingState } : {}),
  }
}
