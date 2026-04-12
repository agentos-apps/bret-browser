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

export type EvaluateToolArgs = {
  script?: string
  scriptId?: string
}

export type ScriptListToolArgs = Record<string, never>

export type ScriptGetToolArgs = {
  id: string
}

export type ScriptUpsertToolArgs = {
  id?: string
  name: string
  description?: string
  script: string
  tags?: string[]
}

export type ScriptDeleteToolArgs = {
  id: string
}

export type ScriptImportToolArgs = {
  path: string
  name?: string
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

export type BrowserScriptRunAction = {
  type: string
  timestamp?: number
  selector?: string
  xpath?: string
  value?: string
  url?: string
  duration?: number
  x?: number
  y?: number
  text?: string
  tag_name?: string
  key?: string
  js_code?: string
  variable_name?: string
  file_paths?: string[]
  attrs?: Record<string, string>
  extract_type?: string
  attribute_name?: string
  scroll_x?: number
  scroll_y?: number
  condition?: {
    variable?: string
    operator?: string
    value?: string
    enabled?: boolean
  }
  accessibility?: {
    role?: string
    name?: string
    value?: string
  }
}

export type BrowserScriptRunToolArgs = {
  scriptId?: string
  scriptName?: string
  startUrl?: string
  actions: BrowserScriptRunAction[]
  variables?: Record<string, string>
  options?: {
    closeOnFinish?: boolean
    stopOnError?: boolean
    maxStepRetry?: number
    stepDelayMs?: number
    showOverlayPanel?: boolean
    openInNewTab?: boolean
    waitForPageReady?: boolean
    pageReadyTimeoutMs?: number
    pageReadyStableMs?: number
    pageReadyPollMs?: number
  }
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
  | 'extract'
  | 'waitFor'
  | 'resize'
  | 'close'
  | 'handleDialog'
  | 'consoleMessages'
  | 'networkRequests'
  | 'downloadRecords'
  | 'scriptRun'
  | 'scriptList'
  | 'scriptGet'
  | 'scriptUpsert'
  | 'scriptDelete'
  | 'scriptImport'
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
  extract: BrowserExtractToolArgs
  waitFor: BrowserWaitForToolArgs
  resize: BrowserResizeToolArgs
  close: BrowserCloseToolArgs
  handleDialog: BrowserHandleDialogToolArgs
  consoleMessages: BrowserConsoleMessagesToolArgs
  networkRequests: BrowserNetworkRequestsToolArgs
  downloadRecords: BrowserDownloadRecordsToolArgs
  scriptRun: BrowserScriptRunToolArgs
  scriptList: ScriptListToolArgs
  scriptGet: ScriptGetToolArgs
  scriptUpsert: ScriptUpsertToolArgs
  scriptDelete: ScriptDeleteToolArgs
  scriptImport: ScriptImportToolArgs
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
