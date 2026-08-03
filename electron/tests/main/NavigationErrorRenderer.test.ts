import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { NavigationErrorRenderer } from '../../main/managers/tab-manager/NavigationErrorRenderer'

describe('NavigationErrorRenderer', () => {
  const renderer = new NavigationErrorRenderer((fileName) => (
    path.resolve(process.cwd(), 'public', fileName)
  ))

  const buildHtml = (payload: Record<string, unknown>, language: 'en' | 'zh-CN' = 'zh-CN') => (
    (renderer as unknown as {
      buildNavigationErrorHtml: (
        value: Record<string, unknown>,
        preferences: { language: 'en' | 'zh-CN'; theme: 'light' | 'dark' },
      ) => string
    }).buildNavigationErrorHtml(payload, { language, theme: 'dark' })
  )

  it('证书错误直接渲染继续访问按钮，不需要高级折叠', () => {
    const html = buildHtml({
      kind: 'network',
      url: 'https://expired.example/',
      errorCode: -201,
      errorDescription: 'ERR_CERT_DATE_INVALID',
      certificateProceedUrl: 'bret://certificate-error/proceed?token=test-token',
    })

    expect(html).toContain('id="proceedButton"')
    expect(html).toContain('继续访问（不安全）')
    expect(html).not.toContain('高级')
    expect(html).not.toContain('{{PROCEED_BUTTON}}')
  })

  it('普通网络错误不显示继续访问按钮', () => {
    const html = buildHtml({
      kind: 'network',
      url: 'https://offline.example/',
      errorCode: -105,
      errorDescription: 'NAME_NOT_RESOLVED',
    })

    expect(html).not.toContain('id="proceedButton"')
  })
})
