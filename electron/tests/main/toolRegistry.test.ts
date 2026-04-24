import { describe, expect, it } from 'vitest'
import { getOpenToolFunctionsForSurface } from '../../main/agent-runtime/toolRegistry'

describe('toolRegistry', () => {
  it('为 sidebar 和 fullpage 都注册 getRuntimeContext', () => {
    const sidebarTools = getOpenToolFunctionsForSurface('sidebar').map((tool) => tool.name)
    const fullpageTools = getOpenToolFunctionsForSurface('fullpage').map((tool) => tool.name)

    expect(sidebarTools).toContain('getRuntimeContext')
    expect(fullpageTools).toContain('getRuntimeContext')
  })
})
