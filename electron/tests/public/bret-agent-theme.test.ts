import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

type RuntimeWindowStub = {
  localStorage: {
    getItem: (key: string) => string | null
  }
  matchMedia: (query: string) => { matches: boolean }
}

function loadThemeResolver() {
  const html = fs.readFileSync(path.resolve(process.cwd(), 'public/bret-agent.html'), 'utf8')
  const match = html.match(/const getResolvedTheme = \(\) => \{([\s\S]*?)\n      \}/)

  if (!match) {
    throw new Error('Unable to find getResolvedTheme in public/bret-agent.html')
  }

  return (settingsTheme: string | undefined, storedTheme: string | null, systemDark: boolean) => {
    const settingsState = { settings: { theme: settingsTheme } }
    const runtimeWindow: RuntimeWindowStub = {
      localStorage: {
        getItem: () => storedTheme,
      },
      matchMedia: () => ({ matches: systemDark }),
    }
    const createResolver = new Function(
      'settingsState',
      'runtimeWindow',
      `return () => {${match[1]}\n      }`,
    ) as (
      settingsState: { settings: { theme: string | undefined } },
      runtimeWindow: RuntimeWindowStub,
    ) => () => 'light' | 'dark'

    return createResolver(settingsState, runtimeWindow)()
  }
}

describe('bret-agent theme resolution', () => {
  const resolveTheme = loadThemeResolver()

  it('uses the current system theme instead of a stale resolved-theme cache', () => {
    expect(resolveTheme('system', 'light', true)).toBe('dark')
    expect(resolveTheme('system', 'dark', false)).toBe('light')
  })

  it('keeps the resolved-theme cache as a bootstrap fallback before settings arrive', () => {
    expect(resolveTheme(undefined, 'dark', false)).toBe('dark')
  })

  it('honors an explicitly selected theme', () => {
    expect(resolveTheme('light', 'dark', true)).toBe('light')
    expect(resolveTheme('dark', 'light', false)).toBe('dark')
  })
})
