import { describe, expect, it } from 'vitest'

describe('LocalAgentService', () => {
  it('uses longer execution limits for interactive sidebar tasks', async () => {
    const { __testables } = await import('../../main/managers/LocalAgentService')

    expect(__testables.getAgentExecutionLimits('sidebar')).toEqual({
      maxLlmRequests: 64,
      maxToolRounds: 32,
      maxToolCalls: 96,
      maxConsecutiveIdenticalToolRounds: 3,
      maxTaskDurationSeconds: 600,
    })
  })

  it('keeps fullpage entry tasks tightly bounded', async () => {
    const { __testables } = await import('../../main/managers/LocalAgentService')

    expect(__testables.getAgentExecutionLimits('fullpage')).toEqual({
      maxLlmRequests: 12,
      maxToolRounds: 6,
      maxToolCalls: 12,
      maxConsecutiveIdenticalToolRounds: 3,
      maxTaskDurationSeconds: 120,
    })
  })

  it('preserves structured AgentOS task failure details', async () => {
    const { __testables } = await import('../../main/managers/LocalAgentService')

    expect(__testables.extractTaskError({
      status: 'exception',
      description: {
        code: 'tool_loop_limit_exceeded',
        limit: 'maxToolRounds',
        configured: 16,
        observed: 17,
      },
    })).toBe('tool_loop_limit_exceeded (limit=maxToolRounds, configured=16, observed=17)')
    expect(__testables.extractTaskError({
      status: 'exception',
      description: {
        code: 'task_execution_timeout',
        limit: 'maxTaskDurationSeconds',
        configured: 300,
      },
    })).toBe('task_execution_timeout (limit=maxTaskDurationSeconds, configured=300)')
  })

  it('uses a bounded wait for the first model response', async () => {
    const { __testables } = await import('../../main/managers/LocalAgentService')

    expect(__testables.FIRST_MODEL_PROGRESS_TIMEOUT_MS).toBe(60_000)
    expect(__testables.formatFirstModelProgressTimeout(60_000))
      .toBe('model_first_response_timeout (no model output within 60 seconds)')
  })

  it('lets sidebar agents choose one efficient page-reading path when MarkItDown is available', async () => {
    const { __testables } = await import('../../main/managers/LocalAgentService')

    const prompt = __testables.buildPageReadingStrategyPrompt(true, true)

    expect(prompt).toContain('choose exactly one primary reading method')
    expect(prompt).toContain('MarkItDown convert function')
    expect(prompt).toContain('HTML already loaded in the active tab')
    expect(prompt).toContain('without fetching its URL again')
    expect(prompt).toContain('Use snapshot instead for DOM-specific details')
    expect(prompt).toContain('Do not call both reading methods')
    expect(prompt).toContain('immediately fall back to snapshot')
  })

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

  it('treats OpenTool error results as failures so the agent can fall back', async () => {
    const { __testables } = await import('../../main/managers/LocalAgentService')

    expect(__testables.readExternalToolFailure({
      code: 400,
      message: 'URL conversion is disabled.',
    })).toBe('URL conversion is disabled.')
    expect(__testables.readExternalToolFailure({ markdown: '# Done' })).toBeUndefined()
  })

  it('replaces the private temporary source with the authoritative loaded-page URL', async () => {
    const { __testables } = await import('../../main/managers/LocalAgentService')

    expect(__testables.exposeLoadedPageSource({
      markdown: '# Loaded',
      source: '/private/tmp/bret-markitdown/current-page.html',
      sourceType: 'local',
      metadata: { chars: 8 },
    }, 'https://example.com/article', 'Article')).toEqual({
      markdown: '# Loaded',
      source: 'https://example.com/article',
      sourceType: 'loaded-page',
      metadata: {
        chars: 8,
        title: 'Article',
        capturedFromLoadedPage: true,
      },
    })
  })
})
