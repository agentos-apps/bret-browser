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

  // 显示用户菜单
  ipcMain.on('shell:overlay:usermenu:show', (_event, payload) => {
    context.shellViewManager?.sendToOverlay('overlay:usermenu:show', payload)
    context.shellViewManager?.sendToTop('overlay:usermenu:show', payload)
  })

  // 隐藏用户菜单
  ipcMain.on('shell:overlay:usermenu:hide', () => {
    context.shellViewManager?.sendToOverlay('overlay:usermenu:hide')
    context.shellViewManager?.sendToTop('overlay:usermenu:hide')
  })

  // 停止脚本回放
  ipcMain.handle('shell:script-run:stop', async (_event, payload?: { runId?: string }) => {
    return context.agentExecutor?.stopScriptRun(payload?.runId) || {
      ok: false,
      stopped: false,
      runId: null,
    }
  })

  // 获取录制状态快照（首次渲染使用）
  ipcMain.handle('shell:recording:state:snapshot', async () => {
    if (context.recordingStatePublisher) {
      return await context.recordingStatePublisher.getSnapshot()
    }
    if (context.recordingCoordinator) {
      return await context.recordingCoordinator.getStateSnapshot()
    }
    return null
  })

  // 手动触发一次录制状态推送
  ipcMain.on('shell:recording:state:refresh', () => {
    void context.recordingStatePublisher?.refreshNow()
  })

  // 开始录制
  ipcMain.handle('shell:recording:start', async () => {
    if (!context.recordingCoordinator) {
      return { ok: false, error: '录制协调器不可用' }
    }
    const result = await context.recordingCoordinator.start()
    void context.recordingStatePublisher?.refreshNow()
    return result
  })

  // 停止录制
  ipcMain.handle('shell:recording:stop', async () => {
    if (!context.recordingCoordinator) {
      return {
        ok: false,
        actions: [],
        downloaded_files: [],
        start_url: '',
        error: '录制协调器不可用',
      }
    }
    const result = await context.recordingCoordinator.stop()
    void context.recordingStatePublisher?.refreshNow()
    return result
  })

  // 获取录制状态
  ipcMain.handle('shell:recording:state:get', async () => {
    if (!context.recordingCoordinator) return null
    return await context.recordingCoordinator.getStateSnapshot()
  })

  // 清理录制状态
  ipcMain.handle('shell:recording:state:clear', async () => {
    if (!context.recordingCoordinator) return { ok: false, error: '录制协调器不可用' }
    const result = await context.recordingCoordinator.clearState()
    void context.recordingStatePublisher?.refreshNow()
    return result
  })

  // 删除录制步骤
  ipcMain.handle('shell:recording:action:delete', async (_event, { index }) => {
    if (!context.recordingCoordinator) return { ok: false, error: '录制协调器不可用' }
    const safeIndex = Number.isFinite(index) ? Math.floor(index) : -1
    const result = await context.recordingCoordinator.deleteActionAt(safeIndex)
    void context.recordingStatePublisher?.refreshNow()
    return result
  })

  // 预览 execute_js 步骤
  ipcMain.handle('shell:recording:action:preview-js', async (_event, { index }) => {
    if (!context.recordingCoordinator) return { ok: false, error: '录制协调器不可用' }
    const safeIndex = Number.isFinite(index) ? Math.floor(index) : -1
    return await context.recordingCoordinator.previewExecuteJSAt(safeIndex)
  })

  // 设置录制模式
  ipcMain.handle('shell:recording:mode:set', async (_event, payload) => {
    if (!context.recordingCoordinator) return { ok: false, error: '录制协调器不可用' }
    const result = await context.recordingCoordinator.setMode(payload || {})
    void context.recordingStatePublisher?.refreshNow()
    return result
  })
}
