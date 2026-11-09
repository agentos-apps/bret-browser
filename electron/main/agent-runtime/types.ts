import type { TabManager } from '../managers/TabManager'

export type ActionErrorType =
  | 'validation'
  | 'execution'
  | 'policy'
  | 'timeout'
  | 'not_found'
  | 'not_visible'
  | 'blocked'
  | 'stale_id'
  | 'navigation'

export type ActionError = {
  type: ActionErrorType
  message: string
  context?: Record<string, unknown>
}

export type ActionResult = {
  success: boolean
  error?: ActionError
  extracted_content?: string
  attachments?: string[]
  metadata?: Record<string, unknown>
}

export type BBox = { x: number; y: number; width: number; height: number }
export type ViewportMetrics = { width: number; height: number }
export type ScrollMetrics = { x: number; y: number }

export type InteractiveElement = {
  id: number
  ref?: string
  frameId?: number
  tagName: string
  role: string
  name: string
  type?: string
  value?: string
  href?: string
  bbox: BBox
  visible: boolean
  enabled: boolean
}

export type FrameInfo = {
  id: number
  parentId?: number
  url: string
  name?: string
  origin?: string
  depth: number
  rect?: BBox | null
  viewport: ViewportMetrics
  scroll: ScrollMetrics
  readable: boolean
}

export type ReadPageResult = {
  url: string
  title: string
  content: string
  elements: InteractiveElement[]
  viewport: ViewportMetrics
  scroll: ScrollMetrics
  frames: FrameInfo[]
  pageRevision: number
  activeModal?: { name: string; bbox: BBox } | null
}

export type ElementAction = 'click' | 'input' | 'select' | 'focus' | 'blur' | 'hover' | 'scrollIntoView'
export type NavigateAction = 'to' | 'back' | 'forward' | 'refresh'
export type TabsAction = 'list' | 'new' | 'close' | 'switch'
export type KeyboardAction = 'press' | 'type' | 'shortcut'
export type PageAction = 'scroll' | 'wait'
export type VisualAction = 'highlight' | 'clear' | 'ghostCursor'

export type VisualTarget = {
  id: number
  frameId?: number
  label?: string
  color?: string
}

export type AgentEvent =
  | {
      type: 'element'
      payload: {
        action: ElementAction
        id: number
        value?: string
        label?: string
        clear?: boolean
        align?: 'start' | 'center' | 'end' | 'nearest'
        frameId?: number
      }
      timeoutMs?: number
    }
  | {
      type: 'navigate'
      payload: {
        action: NavigateAction
        url?: string
        newTab?: boolean
      }
      timeoutMs?: number
    }
  | {
      type: 'tabs'
      payload: {
        action: TabsAction
        id?: number
        url?: string
      }
      timeoutMs?: number
    }
  | {
      type: 'keyboard'
      payload: {
        action: KeyboardAction
        key?: string
        text?: string
        modifiers?: string[]
      }
      timeoutMs?: number
    }
  | {
      type: 'page'
      payload: {
        action: PageAction
        direction?: 'up' | 'down' | 'left' | 'right'
        amount?: number
        x?: number
        y?: number
        ms?: number
      }
      timeoutMs?: number
    }
  | {
      type: 'visual'
      payload: {
        action: VisualAction
        targets?: VisualTarget[]
        durationMs?: number
        hoverMs?: number
      }
      timeoutMs?: number
    }

export type EventContext = {
  tabManager: TabManager
  refStore?: import('./refStore').RefStore
  targetTabId?: number | null
}

export interface AgentWatchdog {
  name: string
  before?(event: AgentEvent, context: EventContext): Promise<ActionResult | void> | ActionResult | void
  after?(event: AgentEvent, result: ActionResult, context: EventContext): Promise<ActionResult | void> | ActionResult | void
  handle?(event: AgentEvent, context: EventContext): Promise<ActionResult>
}
