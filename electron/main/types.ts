import { BrowserWindow } from 'electron'
import type { ViewLayoutManager } from './managers/ViewLayoutManager'
import type { TabManager } from './managers/TabManager'
import type { AgentExecutor } from './managers/AgentExecutor'
import type { ShellViewManager } from './managers/ShellViewManager'
import type { LocalAgentService } from './managers/LocalAgentService'
import type { AgentOSAppService } from './managers/AgentOSAppService'

/**
 * 应用管理器上下文
 * 用于在 IPC 处理器之间共享 Manager 实例
 */
export interface ManagerContext {
  win: BrowserWindow | null
  viewLayoutManager: ViewLayoutManager | null
  tabManager: TabManager | null
  agentExecutor: AgentExecutor | null
  shellViewManager: ShellViewManager | null
  localAgentService: LocalAgentService | null
  agentOSAppService: AgentOSAppService | null
}
