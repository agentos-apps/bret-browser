import { describe, expect, it } from 'vitest'

describe('LocalAgentService tool result sanitization', () => {
  it('normalizes successful callback payloads to ok=true for AgentOS', async () => {
    const { __testables } = await import('../../main/managers/LocalAgentService')

    expect(__testables.normalizeToolResultForCallback({
      success: true,
      extracted_content: 'done',
      metadata: { page: 1 },
    })).toEqual({
      ok: true,
      extracted_content: 'done',
      metadata: { page: 1 },
    })
  })

  it('preserves failure payloads for callback without adding ok', async () => {
    const { __testables } = await import('../../main/managers/LocalAgentService')

    expect(__testables.normalizeToolResultForCallback({
      success: false,
      error: { type: 'validation', message: 'bad args' },
      metadata: { field: 'id' },
    })).toEqual({
      error: { type: 'validation', message: 'bad args' },
      metadata: { field: 'id' },
    })
  })

  it('removes success-like flags from successful agent-visible results', async () => {
    const { __testables } = await import('../../main/managers/LocalAgentService')

    expect(__testables.sanitizeToolResultForAgent({
      success: true,
      ok: true,
      extracted_content: 'done',
      metadata: { page: 1 },
    })).toEqual({
      extracted_content: 'done',
      metadata: { page: 1 },
    })
  })

  it('keeps error payloads while removing failure flags', async () => {
    const { __testables } = await import('../../main/managers/LocalAgentService')

    expect(__testables.sanitizeToolResultForAgent({
      success: false,
      error: { type: 'validation', message: 'bad args' },
      metadata: { field: 'id' },
    })).toEqual({
      error: { type: 'validation', message: 'bad args' },
      metadata: { field: 'id' },
    })
  })
})
