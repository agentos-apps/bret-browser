import { describe, expect, it } from 'vitest'
import { isAgentPage, isSettingsPage, isShellViewPage, isToolsPage, resolveDevServerOrigin } from './pageGuards'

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

  it('accepts packaged tools and settings pages only by exact file name', () => {
    expect(isToolsPage(new URL('file:///Applications/Bret.app/Contents/Resources/bret-tools.html'))).toBe(true)
    expect(isSettingsPage(new URL('file:///Applications/Bret.app/Contents/Resources/bret-settings.html'))).toBe(true)
    expect(isAgentPage(new URL('file:///Applications/Bret.app/Contents/Resources/bret-agent.html'))).toBe(true)
    expect(isToolsPage(new URL('file:///tmp/index.html?view=tools'))).toBe(false)
  })
})
