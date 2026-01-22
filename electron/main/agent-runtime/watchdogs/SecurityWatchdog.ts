import type { AgentEvent, AgentWatchdog, ActionResult } from '../types'

const parseDomainList = (input?: string): string[] =>
  (input || '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)

const allowedDomains = parseDomainList(process.env.BROWSER_ALLOWED_DOMAINS)
const blockedDomains = parseDomainList(process.env.BROWSER_BLOCKED_DOMAINS)
const blockIps = ['1', 'true', 'yes'].includes((process.env.BROWSER_BLOCK_IPS || '').toLowerCase())

const matchesDomain = (hostname: string, list: string[]): boolean => {
  if (!list.length) return false
  return list.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`))
}

const isIpHostname = (hostname: string): boolean => {
  if (!hostname) return false
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return true
  return hostname.includes(':')
}

export class SecurityWatchdog implements AgentWatchdog {
  name = 'SecurityWatchdog'

  before(event: AgentEvent): ActionResult | void {
    if (event.type !== 'navigate' || event.payload.action !== 'to') return
    const rawUrl = event.payload.url
    if (!rawUrl) return

    let hostname = ''
    try {
      const urlToCheck = rawUrl.includes('://') ? rawUrl : `https://${rawUrl}`
      hostname = new URL(urlToCheck).hostname.toLowerCase()
    } catch {
      return
    }

    if (blockIps && isIpHostname(hostname)) {
      return {
        success: false,
        error: {
          type: 'policy',
          message: 'Navigation to IP addresses is blocked by policy',
          context: { hostname },
        },
      }
    }

    if (blockedDomains.length && matchesDomain(hostname, blockedDomains)) {
      return {
        success: false,
        error: {
          type: 'policy',
          message: 'Navigation blocked by policy',
          context: { hostname },
        },
      }
    }

    if (allowedDomains.length && !matchesDomain(hostname, allowedDomains)) {
      return {
        success: false,
        error: {
          type: 'policy',
          message: 'Navigation is not allowed by policy',
          context: { hostname },
        },
      }
    }
  }
}
