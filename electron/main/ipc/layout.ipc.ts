import { ipcMain } from 'electron'
import type { ManagerContext } from '../types'
import { isAssistantSidebarAvailable } from '../utils/assistantSidebar'
import { listDocumentConverterTools } from '../agent-runtime/documentConverterTool'

/**
 * 注册布局相关的 IPC 处理器
 */
export function registerLayoutHandlers(context: ManagerContext) {
  // 更新布局指标
  ipcMain.on('shell:layout:update', (_, metrics) => {
    if (context.viewLayoutManager && context.tabManager) {
      context.viewLayoutManager.updateMetrics(metrics)
      context.tabManager.refreshLayout()
      context.shellViewManager?.refreshLayout()
    }
  })

  // 同步标签页数据
  ipcMain.on('shell:tabs:sync:request', (event) => {
    if (!context.tabManager) return
    event.sender.send('tab:sync', {
      tabs: context.tabManager.listTabs().map((tab) => ({
        id: tab.id,
        title: tab.title,
        url: tab.url,
        hoveredLinkUrl: tab.hoveredLinkUrl,
        favicon: tab.favicon,
        loadingState: tab.loadingState,
        securityLevel: tab.securityLevel,
        securityInfo: tab.securityInfo,
        canGoBack: tab.canGoBack,
        canGoForward: tab.canGoForward,
      })),
      activeTabId: context.tabManager.getActiveTabId(),
    })
  })

  // 同步浏览器设置
  ipcMain.on('shell:settings:sync:request', (event) => {
    if (!context.tabManager) return
    event.sender.send('browser:settings:update', context.tabManager.getBrowserSettings())
  })

  ipcMain.handle('browser:settings:update', async (_event, patch) => {
    if (!context.tabManager || !patch || typeof patch !== 'object') return null
    return context.tabManager.updateBrowserSettings(patch)
  })

  ipcMain.handle('browser:tools:document-converters:list', async () => {
    const toolkit = context.agentOSAppService
    if (!toolkit) return []
    return listDocumentConverterTools(toolkit)
  })

  // 同步浏览器历史
  ipcMain.on('shell:history:sync:request', (event) => {
    if (!context.tabManager) return
    event.sender.send('browser:history:update', context.tabManager.getHistoryRecords())
  })

  ipcMain.handle('browser:history:query', async (_event, options) => {
    if (!context.tabManager || !options || typeof options !== 'object') return null
    return context.tabManager.queryHistoryRecords(options)
  })

  ipcMain.handle('browser:history:remove', async (_event, id) => {
    if (!context.tabManager || typeof id !== 'string' || !id) return false
    return context.tabManager.removeHistoryRecord(id)
  })

  ipcMain.handle('browser:history:clear', async () => {
    if (!context.tabManager) return false
    context.tabManager.clearHistoryRecords()
    return true
  })

  ipcMain.on('shell:downloads:state:sync:request', (event) => {
    if (!context.tabManager) return
    event.sender.send('browser:downloads:state-update', context.tabManager.getDownloadUiState())
  })

  ipcMain.handle('browser:downloads:query', async (_event, options) => {
    if (!context.tabManager || !options || typeof options !== 'object') return null
    return context.tabManager.queryDownloadRecords(options)
  })

  ipcMain.handle('browser:downloads:remove', async (_event, id) => {
    if (!context.tabManager || typeof id !== 'string' || !id) return false
    return context.tabManager.removeDownloadRecord(id)
  })

  ipcMain.handle('browser:downloads:clear', async () => {
    if (!context.tabManager) return false
    context.tabManager.clearDownloadRecords()
    return true
  })

  ipcMain.handle('browser:downloads:open', async (_event, id) => {
    if (!context.tabManager || typeof id !== 'string' || !id) return false
    return context.tabManager.openDownload(id)
  })

  ipcMain.handle('browser:downloads:show-in-folder', async (_event, id) => {
    if (!context.tabManager || typeof id !== 'string' || !id) return false
    return context.tabManager.showDownloadInFolder(id)
  })

  // 请求窗口尺寸
  ipcMain.on('shell:window:metrics:request', (event) => {
    if (!context.win) return
    const [width, height] = context.win.getContentSize()
    event.sender.send('shell:window:metrics', { width, height })
  })

  // 请求侧边栏状态
  ipcMain.on('shell:sidebar:state:request', (event) => {
    if (!context.viewLayoutManager) return
    const activeTab = context.tabManager?.getActiveTab()
    const open = activeTab && context.tabManager
      ? context.tabManager.getSidebarOpenForTab(activeTab.id) && isAssistantSidebarAvailable(activeTab.url)
      : context.viewLayoutManager.getMetrics().sidebarOpen
    event.sender.send('sidebar:set', { open })
  })

  // 切换侧边栏
  ipcMain.on('shell:sidebar:toggle', () => {
    if (!context.viewLayoutManager) {
      context.shellViewManager?.sendToSide('sidebar:toggle')
      return
    }
    const metrics = context.viewLayoutManager.getMetrics()
    const activeTab = context.tabManager?.getActiveTab()
    const currentOpen = activeTab && context.tabManager
      ? context.tabManager.getSidebarOpenForTab(activeTab.id)
      : metrics.sidebarOpen
    const nextOpen = currentOpen ? false : isAssistantSidebarAvailable(activeTab?.url)
    if (activeTab) context.tabManager?.setSidebarOpenForTab(activeTab.id, nextOpen)
    context.viewLayoutManager.updateMetrics({ sidebarOpen: nextOpen })
    context.tabManager?.refreshLayout()
    context.shellViewManager?.refreshLayout()
    context.shellViewManager?.sendToSide('sidebar:set', { open: nextOpen })
    context.shellViewManager?.sendToTop('sidebar:set', { open: nextOpen })
  })
}
