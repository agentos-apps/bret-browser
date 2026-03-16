import { describe, expect, it, vi } from 'vitest'
import { AgentSSEParser } from './AgentSSEParser'

describe('AgentSSEParser', () => {
  it('解析单个 chunk 内的多条 data 事件', () => {
    const parser = new AgentSSEParser()
    const events = parser.parseEventChunk([
      'event: message',
      'data: {"type":"message","content":"你好"}',
      '',
      'data: {"type":"done"}',
    ].join('\n'))

    expect(events).toEqual([
      { type: 'message', content: '你好' },
      { type: 'done' },
    ])
  })

  it('忽略非法 JSON 数据', () => {
    const parser = new AgentSSEParser()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const events = parser.parseEventChunk('data: not-json')

    expect(events).toEqual([])
    expect(warn).toHaveBeenCalledOnce()

    warn.mockRestore()
  })
})
