import { ipcMain } from 'electron'
import type { ManagerContext } from '../types'

/**
 * 注册窗口控制相关的 IPC 处理器
 */
export function registerWindowHandlers(context: ManagerContext) {
  // 关闭窗口
  ipcMain.on('window:close', () => {
    context.win?.close()
  })

  // 最小化窗口
  ipcMain.on('window:minimize', () => {
    context.win?.minimize()
  })

  // 最大化/还原窗口
  ipcMain.on('window:maximize', () => {
    if (context.win?.isMaximized()) {
      context.win.unmaximize()
    } else {
      context.win?.maximize()
    }
  })

  // 原生全屏切换
  ipcMain.on('window:fullscreen', () => {
    if (!context.win) return
    context.win.setFullScreen(!context.win.isFullScreen())
  })

  // 聚焦顶部视图（地址栏所在视图）
  ipcMain.on('shell:top:focus', () => {
    context.shellViewManager?.focusTopView()
  })
}
