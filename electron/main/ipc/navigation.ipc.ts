import { ipcMain } from 'electron'
import type { ManagerContext } from '../types'

/**
 * 注册页面导航相关的 IPC 处理器
 */
export function registerNavigationHandlers(context: ManagerContext) {
  // 导航到指定 URL
  ipcMain.on('shell:navigate', (_, { id, url }) => {
    context.tabManager?.loadURL(id, url)
  })

  // 刷新页面
  ipcMain.on('shell:reload', (_, { id }) => {
    context.tabManager?.reload(id)
  })

  // 停止加载
  ipcMain.on('shell:stopLoading', (_, { id }) => {
    context.tabManager?.stopLoading(id)
  })

  // 后退
  ipcMain.on('shell:goBack', (_, { id }) => {
    context.tabManager?.goBack(id)
  })

  // 前进
  ipcMain.on('shell:goForward', (_, { id }) => {
    context.tabManager?.goForward(id)
  })
}
