import { marked } from 'marked'

const WEB_PROTOCOLS = new Set(['http:', 'https:'])
const EMBEDDED_RESOURCE_PROTOCOLS = new Set(['data:', 'blob:'])

export function resolveAgentResourceUrl(rawUrl: string, pageUrl?: string | null): string {
  const value = String(rawUrl || '').trim()
  const base = String(pageUrl || '').trim()
  if (!value || !base || value.startsWith('#')) return value

  try {
    const parsedBase = new URL(base)
    if (!WEB_PROTOCOLS.has(parsedBase.protocol)) return value

    const resolved = new URL(value, parsedBase)
    return WEB_PROTOCOLS.has(resolved.protocol) || EMBEDDED_RESOURCE_PROTOCOLS.has(resolved.protocol)
      ? resolved.toString()
      : value
  } catch {
    return value
  }
}

function resolveRawHtmlResources(html: string, pageUrl?: string | null): string {
  if (!pageUrl) return html

  return html.replace(/<(?:a|img|source)\b[^>]*>/gi, (tag) => tag.replace(
    /\b(src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi,
    (attribute, name: string, doubleQuoted?: string, singleQuoted?: string, unquoted?: string) => {
      const value = doubleQuoted ?? singleQuoted ?? unquoted ?? ''
      const resolved = resolveAgentResourceUrl(value, pageUrl)
      if (doubleQuoted !== undefined) return `${name}="${resolved}"`
      if (singleQuoted !== undefined) return `${name}='${resolved}'`
      return `${name}="${resolved}"`
    },
  ))
}

export function renderAgentMarkdown(source: string, pageUrl?: string | null): string {
  return marked.parse(source || '', {
    async: false,
    walkTokens(token) {
      const mutableToken = token as typeof token & { href?: string; raw?: string; text?: string }
      if ((token.type === 'image' || token.type === 'link') && typeof mutableToken.href === 'string') {
        mutableToken.href = resolveAgentResourceUrl(mutableToken.href, pageUrl)
      } else if (token.type === 'html' && typeof mutableToken.text === 'string') {
        const resolved = resolveRawHtmlResources(mutableToken.text, pageUrl)
        mutableToken.text = resolved
        mutableToken.raw = resolved
      }
    },
  }) as string
}
