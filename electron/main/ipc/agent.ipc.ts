import { ipcMain } from 'electron'
import type { ManagerContext } from '../types'

/**
 * 注册 Agent 相关的 IPC 处理器
 */
export function registerAgentHandlers(context: ManagerContext) {
  // 读取当前页面内容
  ipcMain.handle('agent:read-page', async () => {
    return await context.agentExecutor?.readPage()
  })

  // 执行 Agent 工具调用
  ipcMain.handle('agent:tool', async (_, toolCall) => {
    return await context.agentExecutor?.executeTool(toolCall)
  })

  ipcMain.handle('agent:session:create', async (event) => {
    return context.localAgentService?.createSession(event.sender) || null
  })

  ipcMain.handle('agent:session:list', async () => {
    return context.localAgentService?.listSessions() || []
  })

  ipcMain.handle('agent:session:get', async (_, sessionId: string) => {
    if (!sessionId) return null
    return context.localAgentService?.getSession(sessionId) || null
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
    return await context.localAgentService.startRun(event.sender, payload)
  })

  ipcMain.handle('agent:run:stop', async (_, runId?: string) => {
    return context.localAgentService?.stopRun(runId) || { ok: true, stopped: false, runId: null }
  })
}
