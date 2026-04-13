import { ipcMain } from 'electron'
import type { ManagerContext } from '../types'
import { getMainDebugLogPath, logMainInfo } from '../utils/logger'

/**
 * 注册 Agent 相关的 IPC 处理器
 */
export function registerAgentHandlers(context: ManagerContext) {
  const resolveEventUrl = (event: Electron.IpcMainInvokeEvent) => {
    const frameUrl = typeof event.senderFrame?.url === 'string' ? event.senderFrame.url : ''
    if (frameUrl) return frameUrl
    return typeof event.sender?.getURL === 'function' ? event.sender.getURL() : ''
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
    return context.localAgentService?.createSession(sourceUrl, options?.surface) || null
  })

  ipcMain.handle('agent:session:list', async () => {
    return context.localAgentService?.listSessions() || []
  })

  ipcMain.handle('agent:session:get', async (_, sessionId: string) => {
    if (!sessionId) return null
    return context.localAgentService?.getSession(sessionId) || null
  })

  ipcMain.handle('agent:session:prepare', async (event, payload?: { sessionId?: string; surface?: 'sidebar' | 'fullpage' }) => {
    if (!payload?.sessionId || !context.localAgentService) return null
    const sourceUrl = resolveEventUrl(event)
    return await context.localAgentService.prepareSession(sourceUrl, payload.surface, payload.sessionId)
  })

  ipcMain.handle('agent:model:list', async () => {
    return await context.localAgentService?.listModels() || []
  })

  ipcMain.handle('agent:session:upsert', async (_, snapshot) => {
    if (!snapshot) return null
    return context.localAgentService?.upsertSession(snapshot) || null
  })

  ipcMain.handle('agent:session:delete', async (_, sessionId: string) => {
    if (!sessionId) return false
    context.localAgentService?.deleteSession(sessionId)
    return true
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
    return await context.localAgentService.startRun(event.sender, sourceUrl, requestedSurface, payload)
  })

  ipcMain.handle('agent:run:stop', async (_, runId?: string) => {
    return context.localAgentService?.stopRun(runId) || { ok: true, stopped: false, runId: null }
  })
}
