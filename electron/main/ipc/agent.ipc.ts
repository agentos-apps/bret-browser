import { ipcMain } from 'electron'
import { randomUUID } from 'node:crypto'
import type { ManagerContext } from '../types'
import { getMainDebugLogPath, logMainError, logMainInfo } from '../utils/logger'
import {
  createAgentPageContext,
  normalizeAgentSiteKey,
  sanitizeAgentPageUrl,
  type AgentSidebarResumeIntent,
} from '../../../shared/agentPageContext'

/**
 * 注册 Agent 相关的 IPC 处理器
 */
export function registerAgentHandlers(context: ManagerContext) {
  const resolveEventUrl = (event: Electron.IpcMainInvokeEvent) => {
    const frameUrl = typeof event.senderFrame?.url === 'string' ? event.senderFrame.url : ''
    if (frameUrl) return frameUrl
    return typeof event.sender?.getURL === 'function' ? event.sender.getURL() : ''
  }
  const resolveActivePageContext = () => createAgentPageContext(context.tabManager?.getActiveTab())
  const openSidebar = (tabId?: number) => {
    if (!context.viewLayoutManager) return
    if (typeof tabId === 'number') context.tabManager?.setSidebarOpenForTab(tabId, true)
    context.viewLayoutManager.updateMetrics({ sidebarOpen: true })
    context.tabManager?.refreshLayout()
    context.shellViewManager?.refreshLayout()
    context.shellViewManager?.sendToSide('sidebar:set', { open: true })
    context.shellViewManager?.sendToTop('sidebar:set', { open: true })
  }

  // 读取当前页面内容
  ipcMain.handle('agent:read-page', async () => {
    return await context.agentExecutor?.readPage()
  })

  // 执行 Agent 工具调用
  ipcMain.handle('agent:tool', async (_, toolCall) => {
    return await context.agentExecutor?.executeTool(toolCall)
  })

  ipcMain.handle('agent:session:create', async (event, options?: { surface?: 'sidebar' | 'fullpage' }) => {
    const sourceUrl = resolveEventUrl(event)
    logMainInfo('agent.ipc', 'agent:session:create', { sourceUrl, requestedSurface: options?.surface, debugLogPath: getMainDebugLogPath() })
    const pageContext = options?.surface === 'sidebar' ? resolveActivePageContext() : null
    return context.localAgentService?.createSession(sourceUrl, options?.surface, pageContext) || null
  })

  ipcMain.handle('agent:session:list', async () => {
    return context.localAgentService?.listSessions() || []
  })

  ipcMain.handle('agent:session:get', async (_, sessionId: string) => {
    if (!sessionId) return null
    return context.localAgentService?.getSession(sessionId) || null
  })

  ipcMain.handle('agent:session:resolve-active-site', async () => {
    const pageContext = resolveActivePageContext()
    if (!pageContext || !context.localAgentService) return null
    return context.localAgentService.findLatestSessionForSite(pageContext.siteKey)
  })

  ipcMain.handle('agent:session:bind-active-site', async (_, sessionId: string) => {
    if (!sessionId || !context.localAgentService) return null
    return context.localAgentService.bindSessionContext(sessionId, resolveActivePageContext())
  })

  ipcMain.handle('agent:session:history-summary', async (_, payload?: { sessionId?: string; page?: number; pageSize?: number }) => {
    if (!payload?.sessionId || !context.localAgentService) return []
    return context.localAgentService.getHistorySummary(payload.sessionId, payload.page, payload.pageSize)
  })

  ipcMain.handle('agent:session:history-process', async (_, payload?: { sessionId?: string; originalTaskId?: string; page?: number; pageSize?: number }) => {
    if (!payload?.sessionId || !payload.originalTaskId || !context.localAgentService) return []
    return context.localAgentService.getHistoryProcess(
      payload.sessionId,
      payload.originalTaskId,
      payload.page,
      payload.pageSize,
    )
  })

  ipcMain.handle('agent:model:list', async () => {
    try {
      const models = await context.localAgentService?.listModels() || []
      logMainInfo('agent.ipc', 'agent:model:list', { count: models.length })
      return models
    } catch (error) {
      logMainError('agent.ipc', 'agent:model:list 失败', error)
      throw error
    }
  })

  ipcMain.handle('agent:session:rename', async (_, payload?: { sessionId?: string; title?: string }) => {
    if (!payload?.sessionId || typeof payload.title !== 'string') return null
    return context.localAgentService?.renameSession(payload.sessionId, payload.title) || null
  })

  ipcMain.handle('agent:session:delete', async (_, sessionId: string) => {
    if (!sessionId) return false
    await context.localAgentService?.deleteSession(sessionId)
    return true
  })

  ipcMain.handle('agent:session:resume-sidebar', async (_, payload?: {
    sessionId?: string
    message?: string
    modelId?: string
    attachments?: AgentSidebarResumeIntent['attachments']
  }) => {
    if (!payload?.sessionId || !context.localAgentService || !context.tabManager) {
      return { ok: false, error: 'invalid_resume_request' }
    }
    const session = context.localAgentService.getSession(payload.sessionId)
    const targetUrl = sanitizeAgentPageUrl(session?.lastPageUrl)
    const targetSiteKey = normalizeAgentSiteKey(targetUrl)
    if (!session || !targetUrl || !targetSiteKey) {
      return { ok: false, error: 'session_has_no_website' }
    }

    const intent: AgentSidebarResumeIntent = {
      intentId: randomUUID(),
      sessionId: session.id,
      targetUrl,
      targetSiteKey,
      message: typeof payload.message === 'string' ? payload.message : '',
      ...(typeof payload.modelId === 'string' && payload.modelId.trim() ? { modelId: payload.modelId.trim() } : {}),
      attachments: Array.isArray(payload.attachments) ? payload.attachments : [],
    }

    const targetTab = context.tabManager.openOrActivateAssistantPageTab(targetUrl)
    openSidebar(targetTab.id)
    context.shellViewManager?.sendToSide('agent:sidebar-resume', intent)
    return { ok: true, intentId: intent.intentId, tabId: targetTab.id }
  })

  ipcMain.handle('agent:run:start', async (event, payload) => {
    if (!context.localAgentService) {
      throw new Error('LocalAgentService not initialized')
    }
    const sourceUrl = resolveEventUrl(event)
    const requestedSurface = payload && typeof payload === 'object' && !Array.isArray(payload) && typeof (payload as { surface?: unknown }).surface === 'string'
      ? ((payload as { surface: 'sidebar' | 'fullpage' }).surface)
      : undefined
    logMainInfo('agent.ipc', 'agent:run:start', { sourceUrl, requestedSurface, debugLogPath: getMainDebugLogPath() })
    const pageContext = requestedSurface === 'sidebar' ? resolveActivePageContext() : null
    return await context.localAgentService.startRun(event.sender, sourceUrl, requestedSurface, pageContext, payload)
  })

  ipcMain.handle('agent:run:stop', async (_, runId?: string) => {
    return context.localAgentService?.stopRun(runId) || { ok: true, stopped: false, runId: null }
  })

  ipcMain.handle('agent:run:snapshot', async (_, runId?: string) => {
    if (!runId) return null
    return context.localAgentService?.getRunSnapshot(runId) || null
  })
}
