import fs from 'node:fs'
import type { NavigationErrorPayload, Tab } from './types'

export class NavigationErrorRenderer {
  private templateCache: string | null = null

  constructor(private resolveAssetFilePath: (fileName: string) => string) {}

  shouldRenderHttpStatusError(statusCode: number) {
    return statusCode >= 400
  }

  extractHttpStatusText(statusCode: number, statusLine?: string) {
    if (statusLine) {
      const fromHttpLine = statusLine.match(/^HTTP\/\d(?:\.\d)?\s+\d+\s*(.*)$/i)
      if (fromHttpLine && fromHttpLine[1]) {
        return fromHttpLine[1].trim()
      }
      const fromPlainLine = statusLine.match(/^\d+\s+(.*)$/)
      if (fromPlainLine && fromPlainLine[1]) {
        return fromPlainLine[1].trim()
      }
    }

    const commonMap: Record<number, string> = {
      400: 'Bad Request',
      401: 'Unauthorized',
      403: 'Forbidden',
      404: 'Not Found',
      408: 'Request Timeout',
      429: 'Too Many Requests',
      500: 'Internal Server Error',
      502: 'Bad Gateway',
      503: 'Service Unavailable',
      504: 'Gateway Timeout',
    }
    return commonMap[statusCode] || ''
  }

  async render(tab: Tab, payload: NavigationErrorPayload) {
    if (tab.view.webContents.isDestroyed()) return

    const finalPayload: NavigationErrorPayload = { ...payload }
    if (payload.kind === 'http') {
      const snippet = await this.getCurrentPageTextSnippet(tab)
      if (!this.shouldOverrideHttpErrorPage(snippet)) return
      if (snippet) {
        finalPayload.serverMessage = `服务器返回：${snippet}`
      }
    }

    const html = this.buildNavigationErrorHtml(finalPayload)
    if (!html) return

    const escapedHtml = JSON.stringify(html).replace(/</g, '\\u003c')
    const script = `
      (() => {
        const html = ${escapedHtml};
        document.open();
        document.write(html);
        document.close();
      })();
    `

    await tab.view.webContents.executeJavaScript(script, true).catch(() => {
      // 保持原始 URL，不做额外处理，避免地址栏被重置
    })
  }

  private async getCurrentPageTextSnippet(tab: Tab) {
    try {
      const text = await tab.view.webContents.executeJavaScript(
        `
          (() => {
            const value = (document.body?.innerText || '').replace(/\\s+/g, ' ').trim();
            return value.slice(0, 180);
          })();
        `,
        true,
      )
      return typeof text === 'string' ? text : ''
    } catch {
      return ''
    }
  }

  private shouldOverrideHttpErrorPage(snippet: string) {
    const normalized = snippet.trim().toLowerCase()
    if (!normalized) return true
    if (normalized.length <= 220) {
      return (
        normalized === 'not found' ||
        normalized.includes('domain not configured') ||
        normalized.includes('bad gateway') ||
        normalized.includes('gateway timeout') ||
        normalized.includes('service unavailable') ||
        normalized.includes('http error') ||
        normalized.includes('404') ||
        normalized.includes('502') ||
        normalized.includes('503') ||
        normalized.includes('504')
      )
    }
    return false
  }

  private getNavigationErrorTemplate() {
    if (this.templateCache !== null) {
      return this.templateCache
    }

    const filePath = this.resolveAssetFilePath('bret-error.html')
    try {
      this.templateCache = fs.readFileSync(filePath, 'utf-8')
    } catch {
      this.templateCache = ''
    }

    return this.templateCache
  }

  private buildNavigationErrorHtml(payload: NavigationErrorPayload) {
    const host = this.resolveHost(payload.url)
    const escapedRetryUrl = this.escapeHtml(payload.url)

    const title = payload.kind === 'http' ? '该网页无法正常运作' : '无法访问此网站'
    const subtitle = payload.kind === 'http'
      ? `${host} 目前无法处理此请求。`
      : `无法连接到 ${host}。`

    const statusLine = payload.kind === 'http' && typeof payload.statusCode === 'number'
      ? `HTTP ERROR ${payload.statusCode}`
      : typeof payload.errorCode === 'number'
        ? `错误代码：${payload.errorCode}`
        : '网络连接失败'

    const details: string[] = []
    if (payload.statusText) details.push(payload.statusText)
    if (payload.errorDescription) details.push(this.normalizeErrorDescription(payload.errorDescription))
    if (payload.serverMessage) details.push(payload.serverMessage)

    const detailItems = details
      .filter(Boolean)
      .map((item) => `<li>${this.escapeHtml(item)}</li>`)
      .join('')

    let template = this.getNavigationErrorTemplate()
    if (!template) {
      return ''
    }

    template = this.replaceTemplateToken(template, '{{PAGE_TITLE}}', this.escapeHtml(title))
    template = this.replaceTemplateToken(template, '{{TITLE}}', this.escapeHtml(title))
    template = this.replaceTemplateToken(template, '{{SUBTITLE}}', this.escapeHtml(subtitle))
    template = this.replaceTemplateToken(template, '{{STATUS_LINE}}', this.escapeHtml(statusLine))
    template = this.replaceTemplateToken(
      template,
      '{{DETAILS_BLOCK}}',
      detailItems ? `<ul class="details">${detailItems}</ul>` : '',
    )
    template = this.replaceTemplateToken(template, '{{RETRY_URL}}', escapedRetryUrl)
    return template
  }

  private replaceTemplateToken(template: string, token: string, value: string) {
    return template.split(token).join(value)
  }

  private resolveHost(url: string) {
    try {
      return new URL(url).host || url
    } catch {
      return url
    }
  }

  private normalizeErrorDescription(value: string) {
    return value.replace(/^net::/i, '').replace(/_/g, ' ').trim()
  }

  private escapeHtml(value: string) {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
  }
}
