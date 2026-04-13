import type { BrowserWindow } from 'electron'
import type { AgentExecutor } from '../managers/AgentExecutor'
import type { AppWindow } from '../managers/AppWindow'
import type { ShellViewManager } from '../managers/ShellViewManager'
import type { TabManager } from '../managers/TabManager'
import type { ViewLayoutManager } from '../managers/ViewLayoutManager'
import type { LocalAgentService } from '../managers/LocalAgentService'

export interface AppRuntimeState {
  win: BrowserWindow | null
  viewLayoutManager: ViewLayoutManager | null
  tabManager: TabManager | null
  agentExecutor: AgentExecutor | null
  shellViewManager: ShellViewManager | null
  localAgentService: LocalAgentService | null
  appWindow: AppWindow | null
}
