/**
 * AI Chat 类型定义
 */

// ============ Agent 配置 ============

export interface AgentConfig {
  /** Agent 显示名称 */
  name: string;
  /** 后端 API 地址 */
  baseUrl: string;
  /** 认证密钥 */
  apiKey?: string;
  /** 模型类型 */
  modelType?: string;
  /** LLM 配置 ID */
  llmConfigId?: string;
  /** 图标 URL */
  iconUrl?: string;
}

export type AgentRole = 'navigator' | 'reader' | 'form_filler';

export interface AgentProfile {
  role: AgentRole;
  config: AgentConfig;
}

// ============ 消息相关 ============

export type MessageRole = 'user' | 'assistant' | 'system';
export type MessageDisplayType = 'user' | 'assistant' | 'reasoning' | 'tool_call' | 'system_hidden';

export type MessageStatus = 'sending' | 'sent' | 'error' | 'streaming' | 'executing';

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
  | 'fileops'
  | 'bark'
  | 'git'
  | 'pyexec'
  | 'webfetch'
  | 'browser_script_list'
  | 'browser_script_get'
  | 'browser_script_upsert'
  | 'browser_script_delete'
  | 'browser_script_import';

export type ElementIdentifier = number | string;

export type ElementAction = 'click' | 'input' | 'select' | 'focus' | 'blur' | 'hover' | 'scrollIntoView';
export type NavigateAction = 'to' | 'back' | 'forward' | 'refresh';
export type TabsAction = 'list' | 'new' | 'close' | 'switch';
export type KeyboardAction = 'press' | 'type' | 'shortcut';
export type PageAction = 'scroll' | 'wait';
export type VisualAction = 'highlight' | 'clear' | 'ghostCursor';

export type VisualTarget = {
  id: number;
  frameId?: number;
  label?: string;
  color?: string;
};

export type ElementActionToolArgs = {
  action: ElementAction;
  id: ElementIdentifier;
  value?: string;
  label?: string;
  clear?: boolean;
  align?: 'start' | 'center' | 'end' | 'nearest';
  frameId?: number;
};

export type NavigateToolArgs = {
  action: NavigateAction;
  url?: string;
  newTab?: boolean;
};

export type TabsManageToolArgs = {
  action: TabsAction;
  id?: ElementIdentifier;
  url?: string;
};

export type KeyboardToolArgs = {
  action: KeyboardAction;
  key?: string;
  text?: string;
  modifiers?: string[];
};

export type PageActionToolArgs = {
  action: PageAction;
  direction?: 'up' | 'down' | 'left' | 'right';
  amount?: number;
  x?: number;
  y?: number;
  ms?: number;
};

export type VisualActionToolArgs = {
  action: VisualAction;
  targets?: VisualTarget[];
  durationMs?: number;
  hoverMs?: number;
};

export type CapturePageToolArgs = {
  rect?: { x: number; y: number; width: number; height: number };
};

export type ReadPageToolArgs = Record<string, never>;
export type PageInfoToolArgs = Record<string, never>;

export type EvaluateToolArgs = {
  script?: string;
  scriptId?: string;
};

export type ScriptListToolArgs = Record<string, never>;

export type ScriptGetToolArgs = {
  id: string;
};

export type ScriptUpsertToolArgs = {
  id?: string;
  name: string;
  description?: string;
  script: string;
  tags?: string[];
};

export type ScriptDeleteToolArgs = {
  id: string;
};

export type ScriptImportToolArgs = {
  path: string;
  name?: string;
};

export type BrowserDragToolArgs = {
  fromId: ElementIdentifier;
  toId: ElementIdentifier;
  frameId?: number;
  steps?: number;
  holdMs?: number;
};

export type BrowserFileUploadToolArgs = {
  id: ElementIdentifier;
  filePaths: string[];
  frameId?: number;
};

export type BrowserFillFormField = {
  id: ElementIdentifier;
  action?: 'input' | 'select';
  value?: string;
  label?: string;
  clear?: boolean;
  frameId?: number;
};

export type BrowserFillFormToolArgs = {
  fields: BrowserFillFormField[];
};

export type BrowserExtractToolArgs = {
  script?: string;
  id?: ElementIdentifier;
  frameId?: number;
};

export type BrowserWaitForToolArgs = {
  id?: ElementIdentifier;
  text?: string;
  timeoutMs?: number;
  intervalMs?: number;
  frameId?: number;
};

export type BrowserResizeToolArgs = {
  width: number;
  height: number;
};

export type BrowserCloseToolArgs = Record<string, never>;

export type BrowserHandleDialogToolArgs = {
  action?: 'accept' | 'dismiss';
  promptText?: string;
};

export type BrowserConsoleMessagesToolArgs = {
  limit?: number;
};

export type BrowserNetworkRequestsToolArgs = {
  limit?: number;
};

export type BrowserDownloadRecordsToolArgs = {
  limit?: number;
};

export type BrowserScriptRunAction = {
  type: string;
  timestamp?: number;
  selector?: string;
  xpath?: string;
  value?: string;
  url?: string;
  duration?: number;
  x?: number;
  y?: number;
  text?: string;
  tag_name?: string;
  key?: string;
  js_code?: string;
  variable_name?: string;
  file_paths?: string[];
  attrs?: Record<string, string>;
  extract_type?: string;
  attribute_name?: string;
  scroll_x?: number;
  scroll_y?: number;
  condition?: {
    variable?: string;
    operator?: string;
    value?: string;
    enabled?: boolean;
  };
  accessibility?: {
    role?: string;
    name?: string;
    value?: string;
  };
};

export type BrowserScriptRunToolArgs = {
  scriptId?: string;
  scriptName?: string;
  startUrl?: string;
  actions: BrowserScriptRunAction[];
  variables?: Record<string, string>;
  options?: {
    closeOnFinish?: boolean;
    stopOnError?: boolean;
    maxStepRetry?: number;
    stepDelayMs?: number;
    showOverlayPanel?: boolean;
    openInNewTab?: boolean;
    waitForPageReady?: boolean;
    pageReadyTimeoutMs?: number;
    pageReadyStableMs?: number;
    pageReadyPollMs?: number;
  };
};

export type ToolCallArgsMap = {
  browser_snapshot: ReadPageToolArgs;
  browser_element_action: ElementActionToolArgs;
  browser_get_page_info: PageInfoToolArgs;
  browser_evaluate: EvaluateToolArgs;
  browser_navigate: NavigateToolArgs;
  browser_tabs: TabsManageToolArgs;
  browser_keyboard: KeyboardToolArgs;
  browser_page_action: PageActionToolArgs;
  browser_visual_action: VisualActionToolArgs;
  browser_take_screenshot: CapturePageToolArgs;
  browser_drag: BrowserDragToolArgs;
  browser_file_upload: BrowserFileUploadToolArgs;
  browser_fill_form: BrowserFillFormToolArgs;
  browser_extract: BrowserExtractToolArgs;
  browser_wait_for: BrowserWaitForToolArgs;
  browser_resize: BrowserResizeToolArgs;
  browser_close: BrowserCloseToolArgs;
  browser_handle_dialog: BrowserHandleDialogToolArgs;
  browser_console_messages: BrowserConsoleMessagesToolArgs;
  browser_network_requests: BrowserNetworkRequestsToolArgs;
  browser_download_records: BrowserDownloadRecordsToolArgs;
  browser_script_run: BrowserScriptRunToolArgs;
  fileops: Record<string, unknown>;
  bark: Record<string, unknown>;
  git: Record<string, unknown>;
  pyexec: Record<string, unknown>;
  webfetch: Record<string, unknown>;
  browser_script_list: ScriptListToolArgs;
  browser_script_get: ScriptGetToolArgs;
  browser_script_upsert: ScriptUpsertToolArgs;
  browser_script_delete: ScriptDeleteToolArgs;
  browser_script_import: ScriptImportToolArgs;
};

export type ToolCallInput<T extends ToolCallName = ToolCallName> = {
  name: T;
  args?: ToolCallArgsMap[T];
};

export type ToolCallStatus = 'pending' | 'approved' | 'rejected' | 'executing' | 'executed' | 'failed';

export interface ActionError {
  type:
    | 'validation'
    | 'execution'
    | 'policy'
    | 'budget'
    | 'timeout'
    | 'unknown'
    | 'not_found'
    | 'not_visible'
    | 'blocked'
    | 'stale_id'
    | 'navigation';
  message: string;
  context?: Record<string, unknown>;
}

export interface ActionResult {
  success: boolean;
  error?: ActionError;
  extracted_content?: string;
  attachments?: string[];
  metadata?: Record<string, unknown>;
}

export interface ViewportMetrics {
  width: number;
  height: number;
}

export interface ScrollMetrics {
  x: number;
  y: number;
}

export interface FrameInfo {
  id: number;
  parentId?: number;
  url: string;
  name?: string;
  origin?: string;
  depth: number;
  rect?: { x: number; y: number; width: number; height: number } | null;
  viewport: ViewportMetrics;
  scroll: ScrollMetrics;
  readable: boolean;
}

export interface ReadPageResult {
  url: string;
  title: string;
  content: string;
  elements: Array<{
    id: number;
    ref?: string;
    frameId?: number;
    tagName: string;
    role: string;
    name: string;
    type?: string;
    value?: string;
    href?: string;
    bbox: { x: number; y: number; width: number; height: number };
    visible: boolean;
    enabled: boolean;
  }>;
  viewport: ViewportMetrics;
  scroll: ScrollMetrics;
  frames: FrameInfo[];
  pageRevision: number;
  activeModal?: { name: string; bbox: { x: number; y: number; width: number; height: number } } | null;
}

export interface AgentAPI {
  readPage: () => Promise<ReadPageResult | null>;
  executeTool: (toolCall: ToolCallInput) => Promise<ActionResult>;
}

export interface ToolCall<T extends ToolCallName = ToolCallName> {
  id: string;
  name: T;
  args?: ToolCallArgsMap[T];
  status: ToolCallStatus;
  result?: ActionResult | string;
  sequence?: number;
  instructions?: string;
  message?: string;
}

export type MessageAttachment = {
  id?: string;
  kind: 'image';
  url: string;
  mimeType?: string;
  name?: string;
  width?: number;
  height?: number;
  sizeBytes?: number;
  storageKey?: string;
};

export type MessageContentPart = 
  | { type: 'text'; content: string }
  | { type: 'tool'; toolCallId: string }
  | {
      type: 'image';
      url: string;
      attachmentId?: string;
      mimeType?: string;
      name?: string;
      width?: number;
      height?: number;
    };

export interface Message {
  /** 消息唯一 ID */
  id: string;
  /** 角色 */
  role: MessageRole;
  /** 渲染类型 */
  displayType?: MessageDisplayType;
  /** 消息内容 */
  content: string;
  /** 时间戳 */
  timestamp: number;
  /** 使用的 Agent 名称 */
  agentName?: string;
  /** 消息状态 */
  status?: MessageStatus;
  /** 错误信息 */
  error?: string;
  /** 关联的运行 ID */
  runId?: string;
  /** 任务状态 */
  taskState?: 'running' | 'done' | 'stopped' | 'error';
  /** 是否包含图片输入 */
  hasImageAttachment?: boolean;
  /** 消息附件 */
  attachments?: MessageAttachment[];
  /** Agent 工具调用请求 */
  toolCalls?: ToolCall[];
  /** 消息内容片段（支持文本和工具调用穿插） */
  parts?: MessageContentPart[];
}

// ============ 事件类型 ============

export enum EventType {
  MESSAGE_ADDED = 'message:added',
  MESSAGE_UPDATED = 'message:updated',
  MESSAGE_DELETED = 'message:deleted',
  MESSAGES_CLEARED = 'messages:cleared',
  MESSAGE_SEND = 'message:send',
  MESSAGE_EDIT_REQUEST = 'message:edit-request',
  MESSAGE_STOP_REQUEST = 'message:stop-request',
  TYPING_START = 'typing:start',
  TYPING_STOP = 'typing:stop',
  TOOL_CONFIRM = 'tool:confirm',
  TOOL_REJECT = 'tool:reject',
}

// ============ 输入消息类型 ============

export interface InputMessage {
  type: 'text' | 'imageUrl';
  message: string;
}

// ============ 附加标签页类型 ============

/**
 * 附加的标签页信息
 */
export interface AttachedTab {
  id: number;
  title: string;
  url: string;
  favicon?: string;
}

export type MessageContextType = 'page' | 'selection' | 'tab' | 'file' | 'instruction' | 'memory';

export interface MessageContext {
  type: MessageContextType;
  title?: string;
  content: string;
  priority?: number;
  ephemeral?: boolean;
}

/**
 * 消息发送 Payload（支持附加标签页）
 */
export interface MessageSendPayload {
  content: string;
  attachedTabs?: AttachedTab[];
  attachments?: Array<{
    name?: string;
    mimeType?: string;
    dataUrl: string;
  }>;
}

// ============ 聊天回调 ============

export interface ChatCallbacks {
  onRunStart?: (runId: string) => void;
  onChunk?: (chunk: string) => void;
  onToolCall?: (toolCall: ToolCall) => void;
  onReasoningChunk?: (chunk: string) => void;
  onToolActivity?: (activity: { id: string; text: string; status?: string }) => void;
  onComplete?: (fullMessage: string) => void;
  onError?: (error: Error) => void;
}
