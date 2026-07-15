import { describe, expect, it } from 'vitest'
import { isAgentPage, isSettingsPage, isShellViewPage, resolveDevServerOrigin } from './pageGuards'

describe('pageGuards', () => {
  it('accepts shell view pages from the configured dev server origin', () => {
    const origin = resolveDevServerOrigin('http://127.0.0.1:7777/')
    const url = new URL('http://127.0.0.1:7777/index.html?view=top')

    expect(isShellViewPage(url, origin)).toBe(true)
  })

  it('rejects shell view pages from other origins', () => {
    const origin = resolveDevServerOrigin('http://127.0.0.1:7777/')
    const url = new URL('http://evil.example/index.html?view=top')

    expect(isShellViewPage(url, origin)).toBe(false)
  })

  it('accepts packaged settings and agent pages only by exact file name', () => {
    expect(isSettingsPage(new URL('file:///Applications/Bret.app/Contents/Resources/bret-settings.html'))).toBe(true)
    expect(isAgentPage(new URL('file:///Applications/Bret.app/Contents/Resources/bret-agent.html'))).toBe(true)
  })

  it('accepts the agent page only from the configured Vite development origin', () => {
    const origin = resolveDevServerOrigin('http://127.0.0.1:7777/')

    expect(isAgentPage(new URL('http://127.0.0.1:7777/bret-agent.html'), origin)).toBe(true)
    expect(isAgentPage(new URL('http://evil.example/bret-agent.html'), origin)).toBe(false)
    expect(isAgentPage(new URL('http://127.0.0.1:7777/nested/bret-agent.html'), origin)).toBe(false)
  })

  it('accepts the settings page only from the configured Vite development origin', () => {
    const origin = resolveDevServerOrigin('http://127.0.0.1:7777/')

    expect(isSettingsPage(new URL('http://127.0.0.1:7777/bret-settings.html'), origin)).toBe(true)
    expect(isSettingsPage(new URL('http://evil.example/bret-settings.html'), origin)).toBe(false)
    expect(isSettingsPage(new URL('http://127.0.0.1:7777/nested/bret-settings.html'), origin)).toBe(false)
  })
})
