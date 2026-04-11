import type { BrowserWindow } from 'electron'
import type { AgentExecutor } from '../managers/AgentExecutor'
import type { AppWindow } from '../managers/AppWindow'
import type { AuthManager } from '../managers/AuthManager'
import type { BackendBridge } from '../managers/BackendBridge'
import type { BackendProcessManager } from '../managers/BackendProcessManager'
import type { RecordingCoordinator } from '../managers/RecordingCoordinator'
import type { RecordingStatePublisher } from '../managers/RecordingStatePublisher'
import type { ShellViewManager } from '../managers/ShellViewManager'
import type { TabManager } from '../managers/TabManager'
import type { ViewLayoutManager } from '../managers/ViewLayoutManager'
import type { LocalAgentService } from '../managers/LocalAgentService'

export interface AppRuntimeState {
  win: BrowserWindow | null
  authManager: AuthManager | null
  viewLayoutManager: ViewLayoutManager | null
  tabManager: TabManager | null
  agentExecutor: AgentExecutor | null
  shellViewManager: ShellViewManager | null
  backendBridge: BackendBridge | null
  backendProcessManager: BackendProcessManager | null
  recordingCoordinator: RecordingCoordinator | null
  recordingStatePublisher: RecordingStatePublisher | null
  localAgentService: LocalAgentService | null
  appWindow: AppWindow | null
}
