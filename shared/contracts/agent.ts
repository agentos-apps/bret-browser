export type AgentToolExecutionStatus = 'pending' | 'executing' | 'executed' | 'failed'

export interface BackendAgentToolCall {
  id?: string
  tool_name?: string
  status?: string
  message?: string
  instructions?: string
  arguments?: Record<string, unknown>
  result?: string
  timestamp?: string | number
}

export interface BackendAgentAttachment {
  id?: string
  kind?: 'image'
  url?: string
  mimeType?: string
  name?: string
  width?: number
  height?: number
  sizeBytes?: number
  storageKey?: string
}

export type BackendAgentMessagePart =
  | {
      type: 'text'
      content: string
    }
  | {
      type: 'tool'
      toolCallId: string
    }
  | {
      type: 'image'
      url: string
      attachmentId?: string
      mimeType?: string
      name?: string
      width?: number
      height?: number
    }

export interface BackendAgentMessage {
  id?: string
  role?: string
  displayType?: string
  content?: string
  runId?: string
  taskState?: 'running' | 'done' | 'stopped' | 'error'
  hasImageAttachment?: boolean
  status?: string
  timestamp?: string | number
  tool_calls?: BackendAgentToolCall[]
  attachments?: BackendAgentAttachment[]
  parts?: BackendAgentMessagePart[]
}

export interface BackendAgentSession {
  id: string
  title?: string
  llm_config_id?: string
  messages?: BackendAgentMessage[]
  created_at?: string | number
  updated_at?: string | number
}

export type AgentStreamChunk =
  | {
      type: 'message'
      content?: string
      mode?: 'append' | 'replace'
    }
  | {
      type: 'tool_call'
      tool_call?: BackendAgentToolCall
    }
  | {
      type: 'done'
    }
  | {
      type: 'error'
      error?: string
    }
