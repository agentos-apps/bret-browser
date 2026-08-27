import { describe, expect, it } from 'vitest'
import {
  BUILTIN_AGENTOS_SHORTCUT,
  normalizeNewTabShortcuts,
} from '../../../shared/contracts/browserSettings'

describe('内置 AgentOS 快捷入口', () => {
  it('会覆盖旧的错误 favicon，并始终排在快捷入口首位', () => {
    const normalized = normalizeNewTabShortcuts([
      {
        id: 'agentos',
        name: 'AgentOS',
        url: 'https://www.agent-os.net',
        favicon: 'data:image/png;base64,stale-bret-icon',
      },
      { id: 'bret', name: 'Bret', url: 'bret://agent' },
    ])

    expect(normalized).toEqual([
      BUILTIN_AGENTOS_SHORTCUT,
      { id: 'bret', name: 'Bret', url: 'bret://agent' },
    ])
  })

  it('允许用户删除预置入口，同时保留自定义入口', () => {
    const normalized = normalizeNewTabShortcuts([
      { id: 'custom', name: 'Custom', url: 'https://example.com' },
    ])

    expect(normalized).toEqual([
      { id: 'custom', name: 'Custom', url: 'https://example.com' },
    ])
  })

  it('允许用户删除最后一个快捷入口', () => {
    expect(normalizeNewTabShortcuts([])).toEqual([])
  })
})
