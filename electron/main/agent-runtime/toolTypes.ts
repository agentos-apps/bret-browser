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
  | 'browser_snapshot'
  | 'browser_element_action'
  | 'browser_get_page_info'
  | 'browser_evaluate'
  | 'browser_navigate'
  | 'browser_tabs'
  | 'browser_keyboard'
  | 'browser_page_action'
  | 'browser_visual_action'
  | 'browser_take_screenshot'
  | 'browser_drag'
  | 'browser_file_upload'
  | 'browser_fill_form'
  | 'browser_extract'
  | 'browser_wait_for'
  | 'browser_resize'
  | 'browser_close'
  | 'browser_handle_dialog'
  | 'browser_console_messages'
  | 'browser_network_requests'
  | 'browser_download_records'
  | 'browser_script_run'
  | 'browser_script_list'
  | 'browser_script_get'
  | 'browser_script_upsert'
  | 'browser_script_delete'
  | 'browser_script_import'

export type ToolCallArgsMap = {
  browser_snapshot: ReadPageToolArgs
  browser_element_action: ElementActionToolArgs
  browser_get_page_info: PageInfoToolArgs
  browser_evaluate: EvaluateToolArgs
  browser_navigate: NavigateToolArgs
  browser_tabs: TabsManageToolArgs
  browser_keyboard: KeyboardToolArgs
  browser_page_action: PageActionToolArgs
  browser_visual_action: VisualActionToolArgs
  browser_take_screenshot: CapturePageToolArgs
  browser_drag: BrowserDragToolArgs
  browser_file_upload: BrowserFileUploadToolArgs
  browser_fill_form: BrowserFillFormToolArgs
  browser_extract: BrowserExtractToolArgs
  browser_wait_for: BrowserWaitForToolArgs
  browser_resize: BrowserResizeToolArgs
  browser_close: BrowserCloseToolArgs
  browser_handle_dialog: BrowserHandleDialogToolArgs
  browser_console_messages: BrowserConsoleMessagesToolArgs
  browser_network_requests: BrowserNetworkRequestsToolArgs
  browser_download_records: BrowserDownloadRecordsToolArgs
  browser_script_run: BrowserScriptRunToolArgs
  browser_script_list: ScriptListToolArgs
  browser_script_get: ScriptGetToolArgs
  browser_script_upsert: ScriptUpsertToolArgs
  browser_script_delete: ScriptDeleteToolArgs
  browser_script_import: ScriptImportToolArgs
}

export type ToolCall<T extends ToolCallName = ToolCallName> = {
  name: T
  args?: ToolCallArgsMap[T]
}

export type NormalizedToolCall = {
  name: ToolCallName
  args: ToolCallArgsMap[ToolCallName]
}
