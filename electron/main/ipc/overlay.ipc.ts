import { ipcMain } from 'electron'
import type { ManagerContext } from '../types'

/**
 * 注册 Overlay 相关的 IPC 处理器
 */
export function registerOverlayHandlers(context: ManagerContext) {
  // 显示 Tooltip
  ipcMain.on('shell:overlay:tooltip:show', (_event, payload) => {
    context.shellViewManager?.sendToOverlay('overlay:tooltip:show', payload)
  })

  // 隐藏 Tooltip
  ipcMain.on('shell:overlay:tooltip:hide', () => {
    context.shellViewManager?.sendToOverlay('overlay:tooltip:hide')
  })

  // 显示 Omnibox
  ipcMain.on('shell:overlay:omnibox:show', (_event, payload) => {
    context.shellViewManager?.sendToOverlay('overlay:omnibox:show', payload)
  })

  // 更新 Omnibox
  ipcMain.on('shell:overlay:omnibox:update', (_event, payload) => {
    context.shellViewManager?.sendToOverlay('overlay:omnibox:update', payload)
  })

  // 隐藏 Omnibox
  ipcMain.on('shell:overlay:omnibox:hide', () => {
    console.log('shell:overlay:omnibox:hide');
    context.shellViewManager?.sendToOverlay('overlay:omnibox:hide')
  })

  // 设置 Overlay 交互性
  ipcMain.on('shell:overlay:interactive', (_event, { interactive }) => {
    context.shellViewManager?.setOverlayInteractive(Boolean(interactive))
  })

  // 设置 Overlay 边界
  ipcMain.on('shell:overlay:bounds', (_event, bounds) => {
    if (!context.shellViewManager) return
    if (!bounds) {
      context.shellViewManager.setOverlayBounds(null)
      return
    }
    context.shellViewManager.setOverlayBounds(bounds)
  })

  // Omnibox 请求关闭
  ipcMain.on('shell:omnibox:request-close', () => {
    context.shellViewManager?.sendToTop('omnibox:request-close')
  })

  // Omnibox 选择项
  ipcMain.on('shell:omnibox:select', (_event, { url }) => {
    context.shellViewManager?.sendToTop('omnibox:select', { url })
  })

  // 显示用户菜单
  ipcMain.on('shell:overlay:usermenu:show', (_event, payload) => {
    context.shellViewManager?.sendToOverlay('overlay:usermenu:show', payload)
  })

  // 隐藏用户菜单
  ipcMain.on('shell:overlay:usermenu:hide', () => {
    context.shellViewManager?.sendToOverlay('overlay:usermenu:hide')
  })
}
