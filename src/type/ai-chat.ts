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
  apiKey: string;
  /** 模型类型 */
  modelType?: string;
  /** 图标 URL */
  iconUrl?: string;
}

export type AgentRole = 'navigator' | 'reader' | 'form_filler' | 'verifier';

export interface AgentProfile {
  role: AgentRole;
  config: AgentConfig;
}

// ============ 消息相关 ============

export type MessageRole = 'user' | 'assistant' | 'system';

export type MessageStatus = 'sending' | 'sent' | 'error' | 'streaming';

export type ToolCallName =
  | 'readPage'
  | 'elementAction'
  | 'pageInfo'
  | 'evaluate'
  | 'navigate'
  | 'tabsManage'
  | 'keyboard'
  | 'pageAction'
  | 'visualAction'
  | 'capturePage'
  | 'clickElement'
  | 'inputElement'
  | 'browser_navigate'
  | 'browser_navigate_back'
  | 'browser_navigate_forward'
  | 'browser_scroll'
  | 'browser_click'
  | 'browser_type'
  | 'browser_select'
  | 'browser_select_option'
  | 'browser_press_key'
  | 'browser_drag'
  | 'browser_file_upload'
  | 'browser_fill_form'
  | 'browser_extract'
  | 'browser_snapshot'
  | 'browser_get_page_info'
  | 'browser_wait_for'
  | 'browser_take_screenshot'
  | 'browser_evaluate'
  | 'browser_resize'
  | 'browser_close'
  | 'browser_tabs'
  | 'browser_handle_dialog'
  | 'browser_console_messages'
  | 'browser_network_requests'
  | 'fileops'
  | 'bark'
  | 'git'
  | 'pyexec'
  | 'webfetch'
  | 'scriptList'
  | 'scriptGet'
  | 'scriptUpsert'
  | 'scriptDelete'
  | 'scriptImport';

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

export interface WorkspaceItem {
  id: string;
  type: 'note' | 'snippet' | 'link' | 'image';
  content: string;
  source?: {
    url?: string;
    elementId?: number;
    frameId?: number;
    screenshotId?: string;
  };
  tags?: string[];
  timestamp: number;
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
  executeAction: (action: { type: 'click' | 'input'; id: number; value?: string; frameId?: number }) => Promise<ActionResult>;
  executeTool: (toolCall: { name: ToolCallName; args?: any }) => Promise<ActionResult>;
}

export interface ToolCall {
  id: string;
  name: ToolCallName;
  args: any;
  status: ToolCallStatus;
  result?: string;
  sequence?: number;
}

export interface Message {
  /** 消息唯一 ID */
  id: string;
  /** 角色 */
  role: MessageRole;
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
  /** Agent 工具调用请求 */
  toolCalls?: ToolCall[];
}

// ============ 事件类型 ============

export enum EventType {
  MESSAGE_ADDED = 'message:added',
  MESSAGE_UPDATED = 'message:updated',
  MESSAGE_DELETED = 'message:deleted',
  MESSAGES_CLEARED = 'messages:cleared',
  MESSAGE_SEND = 'message:send',
  TYPING_START = 'typing:start',
  TYPING_STOP = 'typing:stop',
  TOOL_CONFIRM = 'tool:confirm',
  TOOL_REJECT = 'tool:reject',
  WORKSPACE_ADD = 'workspace:add',
  WORKSPACE_REMOVE = 'workspace:remove',
  WORKSPACE_CLEAR = 'workspace:clear',
}

// ============ 输入消息类型 ============

export interface InputMessage {
  type: 'text' | 'imageUrl';
  message: string;
}

// ============ 聊天回调 ============

export interface ChatCallbacks {
  onChunk?: (chunk: string) => void;
  onToolCall?: (toolCall: any) => void;
  onComplete?: (fullMessage: string) => void;
  onError?: (error: Error) => void;
}
