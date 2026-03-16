import { describe, expect, it } from 'vitest'
import { ToolCallMapper } from './ToolCallMapper'

describe('ToolCallMapper', () => {
  it('为没有 id 的工具调用分配稳定序号', () => {
    const mapper = new ToolCallMapper()

    const first = mapper.map({ tool_name: 'browser_snapshot', status: 'calling' })
    const second = mapper.map({ tool_name: 'browser_snapshot', status: 'completed' })

    expect(first.toolCall.id).toBe('tool_browser_snapshot_1')
    expect(second.toolCall.id).toBe('tool_browser_snapshot_1')
    expect(second.toolCall.sequence).toBe(1)
    expect(second.toolCall.status).toBe('executed')
    expect(second.changed).toBe(true)
  })

  it('reset 后重新开始编号', () => {
    const mapper = new ToolCallMapper()
    mapper.map({ tool_name: 'browser_snapshot', status: 'calling' })
    mapper.reset()

    const next = mapper.map({ tool_name: 'browser_snapshot', status: 'calling' })

    expect(next.toolCall.id).toBe('tool_browser_snapshot_1')
  })
})
