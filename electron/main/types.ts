import { BrowserWindow } from 'electron'
import type { AuthManager } from './managers/AuthManager'
import type { ViewLayoutManager } from './managers/ViewLayoutManager'
import type { TabManager } from './managers/TabManager'
import type { AgentExecutor } from './managers/AgentExecutor'
import type { ShellViewManager } from './managers/ShellViewManager'
import type { BackendBridge } from './managers/BackendBridge'

/**
 * 应用管理器上下文
 * 用于在 IPC 处理器之间共享 Manager 实例
 */
export interface ManagerContext {
  win: BrowserWindow | null
  authManager: AuthManager | null
  viewLayoutManager: ViewLayoutManager | null
  tabManager: TabManager | null
  agentExecutor: AgentExecutor | null
  shellViewManager: ShellViewManager | null
  backendBridge: BackendBridge | null
  enterBrowserMode: () => Promise<void>
  exitBrowserMode: () => Promise<void>
}
