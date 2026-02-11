import { ipcMain } from 'electron'
import type { ManagerContext } from '../types'

/**
 * 注册标签页操作相关的 IPC 处理器
 */
export function registerTabsHandlers(context: ManagerContext) {
  // 创建新标签页
  ipcMain.on('shell:tabs:create', (_, url) => {
    context.tabManager?.createTab(url)
  })

  // 切换标签页
  ipcMain.on('shell:tabs:switch', (_, { id }) => {
    context.tabManager?.setActiveTab(id)
  })

  // 关闭标签页
  ipcMain.on('shell:tabs:close', (_, { id }) => {
    context.tabManager?.closeTab(id)
  })
}
