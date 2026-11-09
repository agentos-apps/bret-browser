import type { AgentEvent, AgentWatchdog, ActionResult, EventContext } from '../types'

export class CrashWatchdog implements AgentWatchdog {
  name = 'CrashWatchdog'

  before(event: AgentEvent, context: EventContext): ActionResult | void {
    if (event.type === 'tabs') return
    const tab = typeof context.targetTabId === 'number'
      ? context.tabManager.getTab(context.targetTabId) || context.tabManager.getActiveTab()
      : context.tabManager.getActiveTab()
    if (!tab) {
      return { success: false, error: { type: 'execution', message: 'No active tab' } }
    }
    if (tab.view.webContents.isDestroyed()) {
      return { success: false, error: { type: 'execution', message: 'Active tab is destroyed' } }
    }
    if (tab.view.webContents.isCrashed()) {
      return { success: false, error: { type: 'execution', message: 'Active tab has crashed' } }
    }
  }
}
