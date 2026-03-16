import type { AgentToolExecutionStatus, BackendAgentToolCall } from '../../../shared/contracts/agent'
import type { ToolCallName } from '../../type/ai-chat'

export interface MappedToolCall {
  id: string
  name: ToolCallName
  args: Record<string, unknown>
  status: AgentToolExecutionStatus
  result?: string
  instructions?: string
  message?: string
  sequence: number
}

export class ToolCallMapper {
  private toolCallSeq = 0
  private toolCallMap = new Map<string, { id: string; sequence: number }>()
  private toolStatusMap = new Map<string, AgentToolExecutionStatus>()

  reset(): void {
    this.toolCallSeq = 0
    this.toolCallMap.clear()
    this.toolStatusMap.clear()
  }

  map(toolCall: BackendAgentToolCall): { toolCall: MappedToolCall; changed: boolean } {
    const toolName = (toolCall.tool_name || 'tool') as ToolCallName
    const rawCallId = typeof toolCall.id === 'string' ? toolCall.id.trim() : ''
    const mapKey = rawCallId ? `id:${rawCallId}` : `name:${toolName}`
    const existing = this.toolCallMap.get(mapKey)
    let toolId = existing?.id
    let sequence = existing?.sequence

    if (!toolId || !sequence) {
      const nextSeq = this.toolCallSeq + 1
      this.toolCallSeq = nextSeq
      toolId = rawCallId || `tool_${toolName}_${nextSeq}`
      sequence = nextSeq
      this.toolCallMap.set(mapKey, { id: toolId, sequence })
    }

    const status = this.mapStatus(toolCall.status)
    const previousStatus = this.toolStatusMap.get(toolId)
    const changed = previousStatus !== status
    this.toolStatusMap.set(toolId, status)

    return {
      changed,
      toolCall: {
        id: toolId,
        name: toolName,
        args: toolCall.arguments || {},
        status,
        result: toolCall.result,
        instructions: toolCall.instructions,
        message: toolCall.message,
        sequence,
      },
    }
  }

  private mapStatus(status?: string): AgentToolExecutionStatus {
    if (status === 'completed' || status === 'success') return 'executed'
    if (status === 'error' || status === 'failed') return 'failed'
    if (status === 'pending') return 'pending'
    if (status === 'calling' || status === 'executing') return 'executing'
    return 'executing'
  }
}
