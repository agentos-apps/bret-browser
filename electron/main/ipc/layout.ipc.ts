import { ipcMain } from 'electron'
import type { ManagerContext } from '../types'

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
        favicon: tab.favicon,
      })),
      activeTabId: context.tabManager.getActiveTabId(),
    })
  })

  // 同步浏览器设置
  ipcMain.on('shell:settings:sync:request', (event) => {
    if (!context.tabManager) return
    event.sender.send('browser:settings:update', context.tabManager.getBrowserSettings())
  })

  // 同步浏览器历史
  ipcMain.on('shell:history:sync:request', (event) => {
    if (!context.tabManager) return
    event.sender.send('browser:history:update', context.tabManager.getHistoryRecords())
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
    const metrics = context.viewLayoutManager.getMetrics()
    event.sender.send('sidebar:set', { open: metrics.sidebarOpen })
  })

  // 切换侧边栏
  ipcMain.on('shell:sidebar:toggle', () => {
    if (!context.viewLayoutManager) {
      context.shellViewManager?.sendToSide('sidebar:toggle')
      return
    }
    const metrics = context.viewLayoutManager.getMetrics()
    const nextOpen = !metrics.sidebarOpen
    context.viewLayoutManager.updateMetrics({ sidebarOpen: nextOpen })
    context.tabManager?.refreshLayout()
    context.shellViewManager?.refreshLayout()
    context.shellViewManager?.sendToSide('sidebar:set', { open: nextOpen })
    context.shellViewManager?.sendToTop('sidebar:set', { open: nextOpen })
  })
}
