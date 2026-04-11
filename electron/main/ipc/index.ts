import type { ManagerContext } from '../types'
import { registerAuthHandlers } from './auth.ipc'
import { registerWindowHandlers } from './window.ipc'
import { registerLayoutHandlers } from './layout.ipc'
import { registerTabsHandlers } from './tabs.ipc'
import { registerNavigationHandlers } from './navigation.ipc'
import { registerOverlayHandlers } from './overlay.ipc'
import { registerAgentHandlers } from './agent.ipc'
import { registerBackendHandlers } from './backend.ipc'
import { registerBookmarksHandlers } from './bookmarks.ipc'
import { registerPageHandlers } from './page.ipc'

/**
 * 注册所有 IPC 处理器
 * @param context 应用管理器上下文
 */
export function registerAllHandlers(context: ManagerContext) {
  registerAuthHandlers(context)
  registerWindowHandlers(context)
  registerLayoutHandlers(context)
  registerTabsHandlers(context)
  registerNavigationHandlers(context)
  registerOverlayHandlers(context)
  registerAgentHandlers(context)
  registerBackendHandlers(context)
  registerBookmarksHandlers(context)
  registerPageHandlers(context)
}
