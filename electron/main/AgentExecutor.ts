import { TabManager } from './TabManager'
import {
  AgentEventBus,
  CrashWatchdog,
  DefaultActionWatchdog,
  SecurityWatchdog,
  ToolDispatchers,
  type ActionErrorType,
  type ActionResult,
  type ReadPageResult,
} from './agent-runtime'
import { readPageFromTab } from './agent-runtime/readPage'

export class AgentExecutor {
  private eventBus: AgentEventBus
  private dispatchers: ToolDispatchers

  constructor(private tabManager: TabManager) {
    this.eventBus = new AgentEventBus(
      { tabManager },
      [new CrashWatchdog(), new SecurityWatchdog(), new DefaultActionWatchdog()]
    )
    this.dispatchers = new ToolDispatchers(this.eventBus)
  }

  async readPage(): Promise<ReadPageResult | null> {
    const tab = this.tabManager.getActiveTab()
    if (!tab) return null
    return readPageFromTab(tab)
  }

  async executeAction(action: { type: 'click' | 'input'; id?: number; selector?: string; value?: string; frameId?: number }): Promise<ActionResult> {
    if (action.selector) {
      return { success: false, error: { type: 'policy', message: 'Selector-based actions are not allowed' } }
    }
    if (!action.id) {
      return { success: false, error: { type: 'validation', message: 'Action requires id' } }
    }

    return this.eventBus.dispatch({
      type: 'element',
      payload: {
        action: action.type,
        id: action.id,
        value: action.value,
        frameId: action.frameId,
      },
    })
  }

  async executeTool(toolCall: { name: string; args?: any }): Promise<ActionResult> {
    if (!toolCall?.name) {
      return this.error('validation', 'Tool name is required')
    }

    const args = toolCall.args || {}

    if (toolCall.name === 'elementAction') {
      return this.dispatchers.dispatchElementAction(args)
    }
    if (toolCall.name === 'navigate') {
      return this.dispatchers.dispatchNavigate(args)
    }
    if (toolCall.name === 'tabsManage') {
      return this.dispatchers.dispatchTabs(args)
    }
    if (toolCall.name === 'keyboard') {
      return this.dispatchers.dispatchKeyboard(args)
    }
    if (toolCall.name === 'pageAction') {
      return this.dispatchers.dispatchPage(args)
    }
    if (toolCall.name === 'visualAction') {
      return this.dispatchers.dispatchVisual(args)
    }
    if (toolCall.name === 'clickElement') {
      return this.dispatchers.dispatchElementAction({ action: 'click', id: args.id, frameId: args.frameId })
    }
    if (toolCall.name === 'inputElement') {
      return this.dispatchers.dispatchElementAction({ action: 'input', id: args.id, value: args.value, frameId: args.frameId })
    }
    if (toolCall.name === 'capturePage') {
      return this.capturePage(args)
    }

    return this.error('policy', `Unsupported tool: ${toolCall.name}`)
  }

  private error(type: ActionErrorType, message: string, context?: Record<string, unknown>): ActionResult {
    return { success: false, error: { type, message, context } }
  }

  private async capturePage(args: any): Promise<ActionResult> {
    const tab = this.tabManager.getActiveTab()
    if (!tab) return this.error('execution', 'No active tab')

    const rect = this.dispatchers.buildCaptureRect(args)
    try {
      const image = await this.withTimeout(
        rect ? tab.view.webContents.capturePage(rect) : tab.view.webContents.capturePage(),
        15000,
        'capturePage timed out'
      )
      const size = image.getSize()
      const dataUrl = `data:image/png;base64,${image.toPNG().toString('base64')}`
      return {
        success: true,
        attachments: [dataUrl],
        metadata: {
          width: size.width,
          height: size.height,
          rect: rect ?? null,
        },
      }
    } catch (error: any) {
      return this.error('execution', error?.message || 'capturePage failed')
    }
  }

  private async withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
    let timeoutId: NodeJS.Timeout | null = null
    const timeoutPromise = new Promise<T>((_, reject) => {
      timeoutId = setTimeout(() => {
        reject(new Error(message))
      }, timeoutMs)
    })

    try {
      return await Promise.race([promise, timeoutPromise])
    } finally {
      if (timeoutId) clearTimeout(timeoutId)
    }
  }
}
