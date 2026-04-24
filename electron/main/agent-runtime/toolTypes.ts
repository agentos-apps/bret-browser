import type {
  ElementAction,
  KeyboardAction,
  NavigateAction,
  PageAction,
  TabsAction,
  VisualAction,
  VisualTarget,
} from './types'

export type ElementIdentifier = number | string

export type ElementActionToolArgs = {
  action: ElementAction
  id: ElementIdentifier
  value?: string
  label?: string
  clear?: boolean
  align?: 'start' | 'center' | 'end' | 'nearest'
  frameId?: number
}

export type NavigateToolArgs = {
  action: NavigateAction
  url?: string
  newTab?: boolean
}

export type TabsManageToolArgs = {
  action: TabsAction
  id?: ElementIdentifier
  url?: string
}

export type KeyboardToolArgs = {
  action: KeyboardAction
  key?: string
  text?: string
  modifiers?: string[]
}

export type PageActionToolArgs = {
  action: PageAction
  direction?: 'up' | 'down' | 'left' | 'right'
  amount?: number
  x?: number
  y?: number
  ms?: number
}

export type VisualActionToolArgs = {
  action: VisualAction
  targets?: VisualTarget[]
  durationMs?: number
  hoverMs?: number
}

export type CapturePageToolArgs = {
  rect?: { x: number; y: number; width: number; height: number }
}

export type ReadPageToolArgs = Record<string, never>
export type PageInfoToolArgs = Record<string, never>
export type RuntimeContextToolArgs = Record<string, never>

export type EvaluateToolArgs = {
  script?: string
}

export type BrowserDragToolArgs = {
  fromId: ElementIdentifier
  toId: ElementIdentifier
  frameId?: number
  steps?: number
  holdMs?: number
}

export type BrowserFileUploadToolArgs = {
  id: ElementIdentifier
  filePaths: string[]
  frameId?: number
}

export type BrowserFillFormField = {
  id: ElementIdentifier
  action?: 'input' | 'select'
  value?: string
  label?: string
  clear?: boolean
  frameId?: number
}

export type BrowserFillFormToolArgs = {
  fields: BrowserFillFormField[]
}

export type BrowserExtractToolArgs = {
  script?: string
  id?: ElementIdentifier
  frameId?: number
}

export type BrowserWaitForToolArgs = {
  id?: ElementIdentifier
  text?: string
  timeoutMs?: number
  intervalMs?: number
  frameId?: number
}

export type BrowserResizeToolArgs = {
  width: number
  height: number
}

export type BrowserCloseToolArgs = Record<string, never>

export type BrowserHandleDialogToolArgs = {
  action?: 'accept' | 'dismiss'
  promptText?: string
}

export type BrowserConsoleMessagesToolArgs = {
  limit?: number
}

export type BrowserNetworkRequestsToolArgs = {
  limit?: number
}

export type BrowserDownloadRecordsToolArgs = {
  limit?: number
}

export type ToolCallName =
  | 'snapshot'
  | 'elementAction'
  | 'navigate'
  | 'tabs'
  | 'keyboard'
  | 'pageAction'
  | 'visualAction'
  | 'takeScreenshot'
  | 'evaluate'
  | 'drag'
  | 'fileUpload'
  | 'fillForm'
  | 'getPageInfo'
  | 'getRuntimeContext'
  | 'extract'
  | 'waitFor'
  | 'resize'
  | 'close'
  | 'handleDialog'
  | 'consoleMessages'
  | 'networkRequests'
  | 'downloadRecords'
  | 'navigateToUrl'
  | 'searchWeb'

export type ToolCallArgsMap = {
  snapshot: ReadPageToolArgs
  elementAction: ElementActionToolArgs
  navigate: NavigateToolArgs
  tabs: TabsManageToolArgs
  keyboard: KeyboardToolArgs
  pageAction: PageActionToolArgs
  visualAction: VisualActionToolArgs
  takeScreenshot: CapturePageToolArgs
  evaluate: EvaluateToolArgs
  drag: BrowserDragToolArgs
  fileUpload: BrowserFileUploadToolArgs
  fillForm: BrowserFillFormToolArgs
  getPageInfo: PageInfoToolArgs
  getRuntimeContext: RuntimeContextToolArgs
  extract: BrowserExtractToolArgs
  waitFor: BrowserWaitForToolArgs
  resize: BrowserResizeToolArgs
  close: BrowserCloseToolArgs
  handleDialog: BrowserHandleDialogToolArgs
  consoleMessages: BrowserConsoleMessagesToolArgs
  networkRequests: BrowserNetworkRequestsToolArgs
  downloadRecords: BrowserDownloadRecordsToolArgs
  navigateToUrl: { url: string }
  searchWeb: { query: string }
}

export type ToolCall<T extends ToolCallName = ToolCallName> = {
  name: T
  args?: ToolCallArgsMap[T]
}

export type NormalizedToolCall = {
  name: ToolCallName
  args: ToolCallArgsMap[ToolCallName]
}
