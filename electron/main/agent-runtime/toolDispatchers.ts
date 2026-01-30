import type { AgentEventBus } from './eventBus'
import type {
  ActionErrorType,
  ActionResult,
  ElementAction,
  NavigateAction,
  TabsAction,
  KeyboardAction,
  PageAction,
} from './types'
import type {
  CapturePageToolArgs,
  ElementActionToolArgs,
  KeyboardToolArgs,
  NavigateToolArgs,
  PageActionToolArgs,
  TabsManageToolArgs,
  VisualActionToolArgs,
} from './toolTypes'

export class ToolDispatchers {
  constructor(private eventBus: AgentEventBus) {}

  dispatchElementAction(args: ElementActionToolArgs): Promise<ActionResult> {
    const action = args?.action as ElementAction
    if (!this.isElementAction(action)) {
      return Promise.resolve(this.error('validation', 'Unsupported element action', { action }))
    }
    const id = this.parseNumber(args?.id)
    if (!id) {
      return Promise.resolve(this.error('validation', 'Element id required'))
    }
    const frameId = this.parseNumber(args?.frameId)

    return this.eventBus.dispatch({
      type: 'element',
      payload: {
        action,
        id,
        value: args?.value,
        label: args?.label,
        clear: args?.clear,
        align: args?.align,
        frameId: frameId ?? undefined,
      },
    })
  }

  dispatchNavigate(args: NavigateToolArgs): Promise<ActionResult> {
    const action = args?.action as NavigateAction
    if (!this.isNavigateAction(action)) {
      return Promise.resolve(this.error('validation', 'Unsupported navigate action', { action }))
    }

    return this.eventBus.dispatch({
      type: 'navigate',
      payload: {
        action,
        url: args?.url,
        newTab: args?.newTab,
      },
    })
  }

  dispatchTabs(args: TabsManageToolArgs): Promise<ActionResult> {
    const action = args?.action as TabsAction
    if (!this.isTabsAction(action)) {
      return Promise.resolve(this.error('validation', 'Unsupported tabs action', { action }))
    }

    return this.eventBus.dispatch({
      type: 'tabs',
      payload: {
        action,
        id: this.parseNumber(args?.id) ?? undefined,
        url: args?.url,
      },
    })
  }

  dispatchKeyboard(args: KeyboardToolArgs): Promise<ActionResult> {
    const action = args?.action as KeyboardAction
    if (!this.isKeyboardAction(action)) {
      return Promise.resolve(this.error('validation', 'Unsupported keyboard action', { action }))
    }

    return this.eventBus.dispatch({
      type: 'keyboard',
      payload: {
        action,
        key: args?.key,
        text: args?.text,
        modifiers: Array.isArray(args?.modifiers) ? args.modifiers : undefined,
      },
    })
  }

  dispatchPage(args: PageActionToolArgs): Promise<ActionResult> {
    const action = args?.action as PageAction
    if (!this.isPageAction(action)) {
      return Promise.resolve(this.error('validation', 'Unsupported page action', { action }))
    }

    return this.eventBus.dispatch({
      type: 'page',
      payload: {
        action,
        direction: args?.direction,
        amount: args?.amount,
        x: args?.x,
        y: args?.y,
        ms: args?.ms,
      },
    })
  }

  dispatchVisual(args: VisualActionToolArgs): Promise<ActionResult> {
    const action = args?.action as any
    if (!['highlight', 'clear', 'ghostCursor'].includes(action)) {
      return Promise.resolve(this.error('validation', 'Unsupported visual action', { action }))
    }

    return this.eventBus.dispatch({
      type: 'visual',
      payload: {
        action,
        targets: Array.isArray(args?.targets) ? args.targets : undefined,
        durationMs: typeof args?.durationMs === 'number' ? args.durationMs : undefined,
        hoverMs: typeof args?.hoverMs === 'number' ? args.hoverMs : undefined,
      },
    })
  }

  buildCaptureRect(args: CapturePageToolArgs): { x: number; y: number; width: number; height: number } | null {
    const rect = args?.rect
    if (!rect) return null
    const x = this.parseNumber(rect.x)
    const y = this.parseNumber(rect.y)
    const width = this.parseNumber(rect.width)
    const height = this.parseNumber(rect.height)
    if (x === null || y === null || width === null || height === null) return null
    if (width <= 0 || height <= 0) return null
    return { x, y, width, height }
  }

  private error(type: ActionErrorType, message: string, context?: Record<string, unknown>): ActionResult {
    return { success: false, error: { type, message, context } }
  }

  private parseNumber(value: unknown): number | null {
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim()) {
      const trimmed = value.trim()
      const refMatch = trimmed.match(/^@?e(\d+)$/i)
      if (refMatch) {
        const parsedRef = Number(refMatch[1])
        return Number.isFinite(parsedRef) ? parsedRef : null
      }
      const parsed = Number(trimmed)
      return Number.isFinite(parsed) ? parsed : null
    }
    return null
  }

  private isElementAction(value: any): value is ElementAction {
    return ['click', 'input', 'select', 'focus', 'blur', 'hover', 'scrollIntoView'].includes(value)
  }

  private isNavigateAction(value: any): value is NavigateAction {
    return ['to', 'back', 'forward', 'refresh'].includes(value)
  }

  private isTabsAction(value: any): value is TabsAction {
    return ['list', 'new', 'close', 'switch'].includes(value)
  }

  private isKeyboardAction(value: any): value is KeyboardAction {
    return ['press', 'type', 'shortcut'].includes(value)
  }

  private isPageAction(value: any): value is PageAction {
    return ['scroll', 'wait'].includes(value)
  }
}
