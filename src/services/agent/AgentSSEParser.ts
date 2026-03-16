import type { AgentStreamChunk } from '../../../shared/contracts/agent'

export class AgentSSEParser {
  parseEventChunk(raw: string): AgentStreamChunk[] {
    const events: AgentStreamChunk[] = []

    for (const line of raw.split('\n')) {
      if (!line.startsWith('data:')) continue
      const dataText = line.slice(5).trim()
      if (!dataText) continue

      try {
        events.push(JSON.parse(dataText) as AgentStreamChunk)
      } catch (error) {
        console.warn('解析 SSE 数据失败:', error, 'Raw:', dataText)
      }
    }

    return events
  }
}
