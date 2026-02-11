import { ipcMain } from 'electron'
import type { ManagerContext } from '../types'

/**
 * 注册认证相关的 IPC 处理器
 */
export function registerAuthHandlers(context: ManagerContext) {
  // 检查认证状态
  ipcMain.handle('auth:check', async () => {
    if (!context.authManager) {
      return { state: 'error', reason: 'AuthManager not initialized' }
    }
    return await context.authManager.checkAuth()
  })

  // 用户登录
  ipcMain.handle('auth:login', async (_, { username, password }) => {
    if (!context.authManager) {
      return { success: false, error: 'AuthManager not initialized' }
    }
    
    const result = await context.authManager.login(username, password)
    
    if (result.success) {
      // 登录成功，进入浏览器模式
      await context.enterBrowserMode()
    }
    
    return result
  })

  // 用户注册
  ipcMain.handle('auth:register', async (_, { username, password }) => {
    if (!context.authManager) {
      return { success: false, error: 'AuthManager not initialized' }
    }
    
    const result = await context.authManager.register(username, password)
    
    if (result.success) {
      // 注册并自动登录成功，进入浏览器模式
      await context.enterBrowserMode()
    }
    
    return result
  })

  // 用户登出
  ipcMain.on('auth:logout', async () => {
    context.authManager?.logout()
    await context.exitBrowserMode()
  })

  // 获取当前登录 token（用于统一请求鉴权）
  ipcMain.handle('auth:token', async () => {
    return context.authManager?.getToken() || null
  })
}
