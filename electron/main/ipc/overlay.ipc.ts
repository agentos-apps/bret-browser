import { ipcMain } from 'electron'
import type { ManagerContext } from '../types'

/**
 * 注册 Overlay 相关的 IPC 处理器
 */
export function registerOverlayHandlers(context: ManagerContext) {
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
    context.shellViewManager?.sendToOverlay('overlay:omnibox:hide')
  })

  ipcMain.on('shell:overlay:omnibox-edit-menu:show', (_event, payload) => {
    context.shellViewManager?.sendToOverlay('overlay:omnibox-edit-menu:show', payload)
  })

  ipcMain.on('shell:overlay:omnibox-edit-menu:hide', () => {
    context.shellViewManager?.sendToOverlay('overlay:omnibox-edit-menu:hide')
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

  ipcMain.on('shell:omnibox:edit-action', (_event, payload: { action?: 'copy' | 'paste' }) => {
    context.shellViewManager?.sendToTop('omnibox:edit-action', payload)
  })

  ipcMain.on('shell:omnibox:focus', () => {
    context.shellViewManager?.focusOmnibox()
  })

  ipcMain.on('shell:overlay:bookmarks:show', (_event, payload) => {
    context.shellViewManager?.sendToOverlay('overlay:bookmarks:show', payload)
  })

  ipcMain.on('shell:overlay:bookmarks:hide', () => {
    context.shellViewManager?.sendToOverlay('overlay:bookmarks:hide')
  })

  ipcMain.on('shell:bookmarks:drag:start', (_event, payload: { id?: string; x?: number; y?: number }) => {
    const state = {
      phase: 'start',
      dragging: true,
      id: typeof payload?.id === 'string' ? payload.id : null,
      x: typeof payload?.x === 'number' ? payload.x : null,
      y: typeof payload?.y === 'number' ? payload.y : null,
    }
    context.shellViewManager?.sendToTop('bookmarks:drag-state', state)
    context.shellViewManager?.sendToOverlay('bookmarks:drag-state', state)
  })

  ipcMain.on('shell:bookmarks:drag:update', (_event, payload: { id?: string; x?: number; y?: number }) => {
    const state = {
      phase: 'move',
      dragging: true,
      id: typeof payload?.id === 'string' ? payload.id : null,
      x: typeof payload?.x === 'number' ? payload.x : null,
      y: typeof payload?.y === 'number' ? payload.y : null,
    }
    context.shellViewManager?.sendToTop('bookmarks:drag-state', state)
    context.shellViewManager?.sendToOverlay('bookmarks:drag-state', state)
  })

  ipcMain.on('shell:bookmarks:drag:end', (_event, payload: { id?: string; x?: number; y?: number }) => {
    const state = {
      phase: 'end',
      dragging: false,
      id: typeof payload?.id === 'string' ? payload.id : null,
      x: typeof payload?.x === 'number' ? payload.x : null,
      y: typeof payload?.y === 'number' ? payload.y : null,
    }
    context.shellViewManager?.sendToTop('bookmarks:drag-state', state)
    context.shellViewManager?.sendToOverlay('bookmarks:drag-state', state)
  })

  ipcMain.on('shell:overlay:appmenu:show', (_event, payload) => {
    context.shellViewManager?.sendToOverlay('overlay:appmenu:show', payload)
    context.shellViewManager?.sendToTop('overlay:appmenu:show', payload)
  })

  ipcMain.on('shell:overlay:appmenu:hide', () => {
    context.shellViewManager?.sendToOverlay('overlay:appmenu:hide')
    context.shellViewManager?.sendToTop('overlay:appmenu:hide')
  })

  ipcMain.on('shell:overlay:siteinfo:show', (_event, payload) => {
    context.shellViewManager?.sendToOverlay('overlay:siteinfo:show', payload)
    context.shellViewManager?.sendToTop('overlay:siteinfo:show', payload)
  })

  ipcMain.on('shell:overlay:siteinfo:hide', () => {
    context.shellViewManager?.sendToOverlay('overlay:siteinfo:hide')
    context.shellViewManager?.sendToTop('overlay:siteinfo:hide')
  })

  ipcMain.on('shell:overlay:downloads:show', (_event, payload) => {
    context.shellViewManager?.sendToOverlay('overlay:downloads:show', payload)
    context.shellViewManager?.sendToTop('overlay:downloads:show', payload)
  })

  ipcMain.on('shell:overlay:downloads:hide', () => {
    context.shellViewManager?.sendToOverlay('overlay:downloads:hide')
    context.shellViewManager?.sendToTop('overlay:downloads:hide')
  })

  ipcMain.on('shell:agentos:status:request', () => {
    const snapshot = context.agentOSAppService?.getConnectionSnapshot()
    if (!snapshot) return
    context.shellViewManager?.broadcast('agentos:connection:update', snapshot)
  })

  ipcMain.handle('shell:agentos:reconnect', async () => {
    await context.agentOSAppService?.reconnect()
    return context.agentOSAppService?.getConnectionSnapshot() || null
  })

  ipcMain.on('shell:find:show', (_event, payload?: { rect?: { x?: number; y?: number; width?: number; height?: number } }) => {
    context.tabManager?.showFindInPage(payload?.rect)
  })

  ipcMain.on('shell:find:hide', () => {
    context.tabManager?.hideFindInPage()
  })

  ipcMain.on('shell:find:query', (_event, payload: { query?: string }) => {
    context.tabManager?.updateFindInPageQuery(typeof payload?.query === 'string' ? payload.query : '')
  })

  ipcMain.on('shell:find:next', () => {
    context.tabManager?.findInPage(true)
  })

  ipcMain.on('shell:find:previous', () => {
    context.tabManager?.findInPage(false)
  })

}
