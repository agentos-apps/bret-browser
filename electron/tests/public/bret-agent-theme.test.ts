import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { getResolvedTheme } from '../../../src/agent/theme'
import { COPY, formatElapsedDuration, getProcessElapsedSeconds, mapHistorySummaries, processMessagesToStages, type HistoryMessage, type HistorySummary } from '../../../src/agent/data'

describe('bret-agent theme resolution', () => {
  const app = fs.readFileSync(path.resolve(process.cwd(), 'src/agent/AgentApp.tsx'), 'utf8')

  it('uses the current system theme instead of a stale resolved-theme cache', () => {
    expect(getResolvedTheme('system', 'light', true)).toBe('dark')
    expect(getResolvedTheme('system', 'dark', false)).toBe('light')
  })

  it('keeps the resolved-theme cache as a bootstrap fallback before settings arrive', () => {
    expect(getResolvedTheme(undefined, 'dark', false)).toBe('dark')
  })

  it('honors an explicitly selected theme', () => {
    expect(getResolvedTheme('light', 'dark', true)).toBe('light')
    expect(getResolvedTheme('dark', 'light', false)).toBe('dark')
  })

  it('accepts resolved system-theme updates from the main process', () => {
    expect(app).toContain("if (nextSettings.resolvedTheme) setSystemDark(nextSettings.resolvedTheme === 'dark')")
    expect(app).toContain("const handleChange = (event: MediaQueryListEvent) => setSystemDark(event.matches)")
  })
})

describe('new-tab built-in AgentOS shortcut', () => {
  const app = fs.readFileSync(path.resolve(process.cwd(), 'public/new-tab.html'), 'utf8')

  it('uses the fixed official icon while keeping deletion available', () => {
    expect(app).toContain('const BUILTIN_AGENTOS_SHORTCUT_FAVICON =')
    expect(app).toContain('if (isBuiltinAgentOSShortcut(shortcut)) {')
    expect(app).toContain('const normalized = normalizeShortcutList(nextShortcuts)')
    expect(app).not.toContain('if (isBuiltinAgentOSShortcut(shortcut)) return')
  })
})

describe('bret-agent server-backed history', () => {
  const app = fs.readFileSync(path.resolve(process.cwd(), 'src/agent/AgentApp.tsx'), 'utf8')
  const data = fs.readFileSync(path.resolve(process.cwd(), 'src/agent/data.ts'), 'utf8')

  it('loads summary history and process details through AgentOS', () => {
    expect(app).toContain('agentApi.getHistorySummary')
    expect(app).toContain('agentApi.getHistoryProcess')
    expect(data).toContain("displayType: 'process'")
  })

  it('does not persist message snapshots in the local session catalog', () => {
    expect(app).not.toContain('agentApi.upsertSession')
    expect(app).not.toContain('persistSession(')
    expect(app).not.toContain('sessionRolledOver')
  })

  it('loads the newest server session when no active view was persisted', () => {
    expect(app).toContain('currentId || next[0]?.id || null')
  })

  it('keeps the live transcript when a completed run refreshes the session catalog', () => {
    expect(app).toContain('isDraftSessionViewRef.current')
    expect(app).toContain('refreshSessions(sessionId, { reloadHistory: false })')
  })

  it('shows context preparation immediately while an evicted session restores before SSE starts', () => {
    expect(app).toContain("text: copy.preparingContext")
    expect(app).toContain('text: copy.waitingForModel')
    expect(app).toContain('markWaitingForModel()')
    expect(app).toContain('removePreparationStage()')
  })

  it('shows actionable labels for known AgentOS failures', () => {
    expect(COPY['zh-CN'].modelResponseTimeout).toBe('模型响应超时')
    expect(COPY['zh-CN'].taskExecutionTimeout).toBe('任务执行超时')
    expect(COPY['zh-CN'].toolLoopLimitExceeded).toBe('工具调用轮次超限')
    expect(app).toContain("normalized.includes('model_first_response_timeout')")
    expect(app).toContain("normalized.includes('task_execution_timeout')")
    expect(app).toContain("normalized.includes('tool_loop_limit_exceeded')")
  })

  it('continues oversized sessions with a lightweight transcript branch', () => {
    expect(app).toContain('const SESSION_ROLLOVER_TOKEN_THRESHOLD = 40_000')
    expect(app).toContain('(lastUsageTotalTokensRef.current || 0) >= SESSION_ROLLOVER_TOKEN_THRESHOLD')
    expect(app).toContain('const latestWithUsage = list.find')
    expect(app).toContain('copy.longSessionContinued')
    expect(app).toContain('contexts: forked.inheritedContexts')
    expect(COPY['zh-CN'].longSessionContinued).toContain('轻量续聊')
  })

  it('collapses the live process as soon as the first visible assistant chunk arrives', () => {
    expect(app).toContain('if (nextContent.trim()) collapseProcess()')
    expect(app.indexOf('if (nextContent.trim()) collapseProcess()')).toBeLessThan(app.indexOf("else if (chunk.type === 'done') finishRun(sessionId)"))
  })

  it('stops the active run when starting a draft from the sidebar but not from fullpage', () => {
    expect(app).toContain("if (surface === 'sidebar' && activeRunIdRef.current)")
    expect(app).toContain('await stopRun()')
    expect(app).toContain('copy.newSessionAriaSidebar')
    expect(app).toContain('copy.newSessionAriaFullpage')
    expect(app).toContain('data-tooltip={newSessionAriaLabel}')
  })

  it('resolves sidebar sessions by bound browser tab, not by website', () => {
    const frame = fs.readFileSync(path.resolve(process.cwd(), 'src/components/Browser/AgentSidebarFrame.tsx'), 'utf8')
    const sideView = fs.readFileSync(path.resolve(process.cwd(), 'src/views/SideViewApp.tsx'), 'utf8')
    expect(frame).toContain("type: 'bret:sidebar-context:update'")
    expect(sideView).toContain('createAgentPageContext(activeTab)')
    expect(app).toContain("surface === 'sidebar'")
    expect(app).toContain('resolveSessionForTab')
    expect(app).toContain('resolveSidebarTabSession')
    expect(app).not.toContain('resolveActiveSiteSession')
    expect(app).toContain('manualDraftRef.current')
    expect(app).toContain('bindSessionTab')
  })

  it('isolates sidebar drafts by tab without website session restore', () => {
    expect(app).toContain('lastPageTabIdRef.current !== tabId')
    expect(app).toContain('lastResolvedTabIdRef')
    expect(app).toContain('loadSessionHistory(raw.id)')
    expect(app).toContain('manualDraftByTabIdRef')
    expect(app).toContain('`${NEW_SESSION_KEY}:${surface}:${tabId')
  })

  it('waits for the website and history before consuming a sidebar resume intent', () => {
    expect(app).toContain('restoreResumeIntentDraft(intent)')
    expect(app).toContain("pageContext.loadingState !== 'idle'")
    expect(app).toContain('const historyLoaded = await activateSession(resumeIntent.sessionId)')
    expect(app).toContain('await sendMessage(resumeIntent.message')
    expect(app).toContain("type: 'bret:sidebar-resume:consumed'")
  })

  it('clears the fullpage composer after handing a site-bound message to the sidebar', () => {
    expect(app).toContain('resumeSessionInSidebar')
    expect(app).toContain("draftsRef.current[viewStorageKey(activeSessionIdRef.current)] = { text: '', attachments: [] }")
  })

  it('shows website favicons in the header and fullpage session list', () => {
    expect(app).toContain('<SessionFavicon src={session.favicon}')
    expect(app).toContain('<SessionFavicon src={pageContext?.favicon}')
  })

  it('keeps the composer between two and ten text rows', () => {
    expect(app).toContain('const COMPOSER_MIN_ROWS = 2')
    expect(app).toContain('const COMPOSER_MAX_ROWS = 10')
    expect(app).toContain('rows={COMPOSER_MIN_ROWS}')
    expect(app).toContain('h-12 min-h-12 max-h-60')
    expect(app).toContain("textarea.style.height = '0px'")
    expect(app).toContain('new ResizeObserver(resizeForWidth)')
  })

  it('keeps token usage visible in the narrow sidebar surface', () => {
    expect(app).toContain("alwaysShowUsage={surface === 'sidebar'}")
    expect(app).toContain("alwaysShowUsage ? 'inline' : 'hidden sm:inline'")
  })

  it('opens response links in a new tab with the agent sidebar expanded', () => {
    expect(app).toContain('openSessionWebsite')
    expect(app).toContain("message: ''")
  })

  it('widens assistant responses on the fullpage surface without widening sidebar messages', () => {
    expect(app).toContain("!isUser && surface === 'fullpage'")
    expect(app).toContain("'w-full max-w-[1600px]'")
    expect(app).toContain("'max-w-[min(780px,92%)]'")
    expect(app).toContain("'min-w-0 flex-1 px-1 py-2 text-[15px]'")
    expect(app).toContain('surface={surface}')
  })

  it('shows an aligned context-window column in the model picker', () => {
    expect(app).not.toContain('<span className="w-24 text-right">{copy.contextWindow}</span>')
    // Models show their context window on the right; Auto and the list entries keep an empty column of the same width.
    expect(app).toContain('data-context-window=""')
    expect(app).toContain('{formatCompactCount(model.contextWindowSize)}')
    expect(app).toContain('<span className="w-24 shrink-0"/>')
    expect(app).toContain('<span className="flex w-24 shrink-0 justify-end text-[var(--text-faint)]"><Icon name="chevron-right"')
    expect(COPY['zh-CN'].contextWindow).toBe('上下文窗口大小')
  })

  it('opens grouped models in a second-level list of the model picker', () => {
    expect(app).toContain('buildModelMenuEntries(group.models, copy)')
    expect(app).toContain('aria-haspopup="menu"')
    expect(app).toContain('aria-label={copy.modelMenuBack}')
    expect(COPY.en.modelMenuBack).toBe('Back to model list')
    expect(COPY['zh-CN'].modelMenuBack).toBe('返回模型列表')
    expect(COPY['zh-CN'].modelBenefitCardPayAsYouGo).toBe('权益卡按量付费')
  })
})

describe('bret-agent structured process stages', () => {
  const message = (patch: Partial<HistoryMessage>): HistoryMessage => ({
    sessionId: 'root-session',
    originalTaskId: 'turn-1',
    taskId: 'task-1',
    role: 'agent',
    to: 'user',
    type: 'text',
    content: '',
    createTime: '2026-07-14T00:00:00.000Z',
    ...patch,
  })

  it('filters internal status and system prompt messages', () => {
    const stages = processMessagesToStages([
      message({ role: 'system', content: 'You are Bret, internal system prompt.' }),
      message({ type: 'taskStatus', content: { status: 'start' } }),
      message({ type: 'reasoning', content: 'Inspect the active page.' }),
      message({ type: 'taskStatus', content: { status: 'done' } }),
    ], 'root-session')

    expect(stages).toHaveLength(1)
    expect(stages[0]).toMatchObject({ type: 'reasoning', text: 'Inspect the active page.' })
  })

  it('pairs function calls and returns into a completed tool card', () => {
    const stages = processMessagesToStages([
      message({
        type: 'functionCall',
        content: { id: 'call-1', name: 'takeScreenshot', arguments: { fullPage: true } },
      }),
      message({
        type: 'toolReturn',
        content: { id: 'call-1', result: { ok: true, image: 'captured' } },
        createTime: '2026-07-14T00:00:01.000Z',
      }),
    ], 'root-session')

    expect(stages).toHaveLength(1)
    expect(stages[0]).toMatchObject({
      type: 'toolCall',
      callId: 'call-1',
      functionName: 'takeScreenshot',
      arguments: { fullPage: true },
      completed: true,
      result: { ok: true, image: 'captured' },
    })
  })

  it('keeps child-session answers as sub-agent results', () => {
    const stages = processMessagesToStages([
      message({
        type: 'functionCall',
        content: { id: 'call-sub', name: 'callSubAgent', arguments: { agentName: 'researcher' } },
      }),
      message({
        sessionId: 'child-session',
        parentTaskId: 'task-1',
        taskId: 'child-task',
        content: 'Research completed.',
        createTime: '2026-07-14T00:00:02.000Z',
      }),
    ], 'root-session')

    expect(stages[1]).toMatchObject({
      type: 'agentResult',
      text: 'Research completed.',
      agentName: 'researcher',
    })
  })
})

describe('bret-agent process duration', () => {
  it('formats elapsed seconds as localized hours, minutes, and seconds', () => {
    expect(formatElapsedDuration(4, COPY['zh-CN'])).toBe('4秒')
    expect(formatElapsedDuration(64, COPY['zh-CN'])).toBe('1分 4秒')
    expect(formatElapsedDuration(3604, COPY['zh-CN'])).toBe('1时 0分 4秒')
    expect(formatElapsedDuration(3604, COPY.en)).toBe('1h 0m 4s')
  })

  it('does not keep increasing a completed process without persisted timing metadata', () => {
    const process = {
      status: 'done' as const,
      startedAt: Date.parse('2026-07-14T00:00:00.000Z'),
    }

    expect(getProcessElapsedSeconds(process, Date.parse('2026-07-14T01:00:00.000Z'))).toBe(0)
    expect(getProcessElapsedSeconds(process, Date.parse('2026-07-15T01:00:00.000Z'))).toBe(0)
  })

  it('uses the final response time when an older completed summary has no completion fields', () => {
    const finalMessage: HistoryMessage = {
      sessionId: 'root-session', originalTaskId: 'task-1', taskId: 'task-1',
      role: 'agent', to: 'user', type: 'text', content: 'done',
      createTime: '2026-07-14T00:00:05.000Z',
    }
    const summary: HistorySummary = {
      originalTaskId: 'task-1', sessionId: 'root-session', userMessage: null, finalMessage,
      status: 'done', error: null, createdAt: '2026-07-14T00:00:00.000Z',
      completedAt: null, durationMs: null, usage: null, processMessageCount: 0,
    }

    const process = mapHistorySummaries([summary], false, COPY.en)[0].process!
    expect(process.completedAt).toBe(Date.parse(finalMessage.createTime))
    expect(getProcessElapsedSeconds(process, Date.parse('2026-07-15T00:00:00.000Z'))).toBe(5)
  })
})

describe('bret-agent React entry', () => {
  const html = fs.readFileSync(path.resolve(process.cwd(), 'bret-agent.html'), 'utf8')
  const viteConfig = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf8')

  it('keeps the internal-page filename while mounting a React root', () => {
    expect(html).toContain('<div id="root"></div>')
    expect(html).toContain('src="/src/agent/main.tsx"')
    expect(html).not.toContain('fetch(\'/@vite/client\'')
  })

  it('builds the agent as a stable secondary Vite entry', () => {
    expect(viteConfig).toContain("'bret-agent': path.resolve(__dirname, 'bret-agent.html')")
    expect(viteConfig).toContain("? 'assets/bret-agent.js'")
  })
})
