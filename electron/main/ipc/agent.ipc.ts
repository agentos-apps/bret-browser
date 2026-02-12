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

  // 确保 Agent Bridge 已注册
  ipcMain.handle('agent:ensure-bridge', async (_, token?: string | null) => {
    if (!context.backendBridge) return false
    await context.backendBridge.ensureRegistered(token)
    return true
  })
}
