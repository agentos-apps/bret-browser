import { describe, expect, it } from 'vitest'

describe('LocalAgentService tool result sanitization', () => {
  it('builds a request-scoped page system prompt from the latest page context', async () => {
    const { __testables } = await import('../../main/managers/LocalAgentService')

    expect(__testables.buildPageContextPrompt({
      tabId: 7,
      url: 'https://example.com/latest?mode=1',
      siteKey: 'example.com',
      title: 'Latest page',
      loadingState: 'idle',
    })).toContain([
      '[Current browser context — authoritative for this turn]',
      'URL: https://example.com/latest?mode=1',
      'Domain: example.com',
      'Title: Latest page',
    ].join('\n'))
  })

  it('routes callback events to child sessions and falls back to the root session', async () => {
    const { __testables } = await import('../../main/managers/LocalAgentService')

    expect(__testables.resolveEventSessionId({ sessionId: ' child-session ' }, 'root-session')).toBe('child-session')
    expect(__testables.resolveEventSessionId({ sessionId: '   ' }, 'root-session')).toBe('root-session')
    expect(__testables.resolveEventSessionId({}, 'root-session')).toBe('root-session')
  })

  it('separates child agent output from the root assistant response', async () => {
    const { __testables } = await import('../../main/managers/LocalAgentService')

    expect(__testables.isChildAgentOutput('child-session', undefined, 'root-session')).toBe(true)
    expect(__testables.isChildAgentOutput('root-session', 'child-task', 'root-session')).toBe(true)
    expect(__testables.isChildAgentOutput('root-session', undefined, 'root-session')).toBe(false)
    expect(__testables.isChildAgentOutput(undefined, undefined, 'root-session')).toBe(false)
  })

  it('detects expired-session errors from AgentOS responses', async () => {
    const { __testables } = await import('../../main/managers/LocalAgentService')

    expect(__testables.isSessionExpiredError('Session not found for /agentkit/chat')).toBe(true)
    expect(__testables.isSessionExpiredError('会话已过期，请重新初始化')).toBe(true)
    expect(__testables.isSessionExpiredError({
      status: 502,
      data: {
        error: 'DioException [bad response]: status code of 404',
      },
    })).toBe(true)
    expect(__testables.isSessionExpiredError('Connection timeout for /agentkit/chat')).toBe(false)
  })

  it('normalizes successful callback payloads to ok=true for AgentOS', async () => {
    const { __testables } = await import('../../main/managers/LocalAgentService')

    expect(__testables.normalizeToolResultForCallback({
      success: true,
      extracted_content: 'done',
      metadata: {
        page: {
          url: 'https://example.com',
          title: 'Example',
          content: 'hello world',
          elements: [{ id: 1 }, { id: 2 }],
          frames: [{ id: 1 }],
          viewport: { width: 1200, height: 800 },
        },
      },
    })).toMatchObject({
      ok: true,
      extracted_content: 'done',
      metadata: {
        page: {
          url: 'https://example.com',
          title: 'Example',
          contentPreview: 'hello world',
          elementCount: 2,
          frameCount: 1,
          viewport: { width: 1200, height: 800 },
        },
      },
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
      metadata: {
        page: {
          url: 'https://example.com',
          title: 'Example',
          content: 'done',
          elements: new Array(20).fill({ id: 1 }),
          frames: [{ id: 1 }, { id: 2 }],
        },
      },
    })).toMatchObject({
      extracted_content: 'done',
      metadata: {
        page: {
          url: 'https://example.com',
          title: 'Example',
          contentPreview: 'done',
          elementCount: 20,
          frameCount: 2,
        },
      },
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

  it('truncates oversized extracted content for callbacks', async () => {
    const { __testables } = await import('../../main/managers/LocalAgentService')
    const longText = 'x'.repeat(4005)

    const result = __testables.normalizeToolResultForCallback({
      success: true,
      extracted_content: longText,
    }) as { extracted_content?: string }

    expect(result.extracted_content).toContain('[truncated')
    expect(result.extracted_content?.length).toBeLessThan(longText.length)
  })
})
