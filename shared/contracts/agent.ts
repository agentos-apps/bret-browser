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

export interface BackendAgentMessage {
  id?: string
  role?: string
  content?: string
  timestamp?: string | number
  tool_calls?: BackendAgentToolCall[]
}

export interface BackendAgentSession {
  id: string
  llm_config_id?: string
  messages?: BackendAgentMessage[]
  created_at?: string | number
  updated_at?: string | number
}

export type AgentStreamChunk =
  | {
      type: 'message'
      content?: string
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
