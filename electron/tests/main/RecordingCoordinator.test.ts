import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RecordingCoordinator } from '../../main/managers/RecordingCoordinator'

describe('RecordingCoordinator', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('在没有执行器时返回默认浏览器状态，且 start 失败', async () => {
    const coordinator = new RecordingCoordinator({
      getActiveTabUrl: () => 'https://example.com',
      getAgentExecutor: () => null,
      pollIntervalMs: 200,
    })

    const snapshot = await coordinator.getStateSnapshot()
    const result = await coordinator.start()

    expect(snapshot).toEqual({
      activeTabUrl: 'https://example.com',
      browserStatus: { is_running: false, engine: 'electron' },
      recordingStatus: {
        is_recording: false,
        in_page_stopped: false,
        actions: [],
        downloaded_files: [],
        start_url: '',
      },
      modeState: {
        extractMode: false,
        extractType: 'text',
        aiExtractMode: false,
        aiFormFillMode: false,
        currentActionText: '',
        currentActionTimestamp: 0,
      },
    })
    expect(result).toEqual({ ok: false, error: '录制执行器不可用' })
  })

  it('setMode 在 bridge 缺失时返回错误', async () => {
    const executeTool = vi.fn().mockResolvedValue({
      success: true,
      metadata: { result: { ok: false, error: 'bridge_missing' } },
    })
    const coordinator = new RecordingCoordinator({
      getActiveTabUrl: () => '',
      getAgentExecutor: () => ({ executeTool } as never),
      pollIntervalMs: 200,
    })

    const result = await coordinator.setMode({ extractMode: true })

    expect(result).toEqual({ ok: false, error: 'bridge_missing' })
  })

  it('setMode 成功时更新本地 modeState', async () => {
    const executeTool = vi.fn().mockResolvedValue({
      success: true,
      metadata: {
        result: {
          ok: true,
          modeState: {
            extractMode: true,
            extractType: 'html',
            aiExtractMode: false,
            aiFormFillMode: true,
            currentAction: { text: '抓取中', timestamp: 123 },
          },
        },
      },
    })
    const coordinator = new RecordingCoordinator({
      getActiveTabUrl: () => '',
      getAgentExecutor: () => ({ executeTool } as never),
      pollIntervalMs: 200,
    })

    const result = await coordinator.setMode({ extractMode: true, extractType: 'html', aiFormFillMode: true })
    const snapshot = await coordinator.getStateSnapshot()

    expect(result).toEqual({
      ok: true,
      modeState: {
        extractMode: true,
        extractType: 'html',
        aiExtractMode: false,
        aiFormFillMode: true,
        currentActionText: '抓取中',
        currentActionTimestamp: 123,
      },
    })
    expect(snapshot.modeState).toEqual(result.modeState)
  })

  it('合并录制动作时会压缩重复输入和短等待', () => {
    const coordinator = new RecordingCoordinator({
      getActiveTabUrl: () => '',
      getAgentExecutor: () => null,
      pollIntervalMs: 200,
    })

    const merged = (coordinator as any).mergeScriptActionsByTimestamp(
      [],
      [
        { type: 'input', selector: '#kw', value: 'a', timestamp: 1000 },
        { type: 'sleep', duration: 300, timestamp: 1100 },
        { type: 'input', selector: '#kw', value: 'ab', timestamp: 1200 },
        { type: 'keyboard', key: 'backspace', selector: '#kw', timestamp: 1250 },
        { type: 'click', selector: '#submit', text: '搜索', x: 1, y: 1, timestamp: 2000 },
        { type: 'click', selector: '#submit', text: '搜索', x: 1, y: 1, timestamp: 2050 },
      ],
    )

    expect(merged).toEqual([
      { type: 'input', selector: '#kw', value: 'ab', timestamp: 1200 },
      { type: 'click', selector: '#submit', text: '搜索', x: 1, y: 1, timestamp: 2000 },
    ])
  })

  it('mergeDownloadedFiles 会按 file_path/url 去重并排序', () => {
    const coordinator = new RecordingCoordinator({
      getActiveTabUrl: () => '',
      getAgentExecutor: () => null,
      pollIntervalMs: 200,
    })

    const merged = (coordinator as any).mergeDownloadedFiles(
      [
        { file_name: 'b.txt', file_path: '/tmp/b.txt', url: 'https://b', download_time: '2024-01-02T00:00:00Z' },
      ],
      [
        { file_name: 'a.txt', file_path: '/tmp/a.txt', url: 'https://a', download_time: '2024-01-01T00:00:00Z' },
        { file_name: 'b.txt', file_path: '/tmp/b.txt', url: 'https://b', download_time: '2024-01-03T00:00:00Z' },
      ],
    )

    expect(merged).toEqual([
      { file_name: 'a.txt', file_path: '/tmp/a.txt', url: 'https://a', download_time: '2024-01-01T00:00:00Z' },
      { file_name: 'b.txt', file_path: '/tmp/b.txt', url: 'https://b', download_time: '2024-01-03T00:00:00Z' },
    ])
  })

  it('start 会注入脚本、读取页面 URL 并进入录制态', async () => {
    const executeTool = vi.fn(async ({ name, args }: any) => {
      if (name === 'browser_get_page_info') {
        return {
          success: true,
          metadata: { pageInfo: { url: 'https://current.example/page' } },
        }
      }
      if (name === 'browser_evaluate') {
        const script = String(args?.script ?? '')
        if (script.includes('window.__bretRecordingMode__ = true')) {
          return { success: true, metadata: { result: true } }
        }
        if (script.includes('return { stopRequested, actions, modeState };')) {
          return {
            success: true,
            metadata: {
              result: {
                stopRequested: false,
                actions: [{ type: 'click', timestamp: 1000 }],
                modeState: { extractMode: true, extractType: 'text' },
              },
            },
          }
        }
        return { success: true, metadata: { result: true } }
      }
      if (name === 'browser_download_records') {
        return {
          success: true,
          metadata: {
            records: [
              {
                filename: 'a.txt',
                savePath: '/tmp/a.txt',
                url: 'https://example.com/a.txt',
                totalBytes: 12,
                completedAt: 1704067200000,
                state: 'completed',
              },
            ],
          },
        }
      }
      return null
    })

    const coordinator = new RecordingCoordinator({
      getActiveTabUrl: () => '',
      getAgentExecutor: () => ({ executeTool } as never),
      pollIntervalMs: 200,
    })

    const result = await coordinator.start()
    const snapshot = await coordinator.getStateSnapshot()

    expect(result).toEqual({ ok: true })
    expect(snapshot.recordingStatus.is_recording).toBe(true)
    expect(snapshot.recordingStatus.start_url).toBe('https://current.example/page')
    expect(snapshot.recordingStatus.actions).toEqual([{ type: 'click', timestamp: 1000 }])
    expect(snapshot.recordingStatus.downloaded_files).toEqual([
      {
        file_name: 'a.txt',
        file_path: '/tmp/a.txt',
        url: 'https://example.com/a.txt',
        size: 12,
        download_time: '2024-01-01T00:00:00.000Z',
      },
    ])
  })

  it('stop 会合并页内动作与下载记录并退出录制态', async () => {
    const executeTool = vi.fn(async ({ name, args }: any) => {
      if (name === 'browser_evaluate') {
        const script = String(args?.script ?? '')
        if (script.includes('window.__bretRecordingMode__ = true')) {
          return { success: true, metadata: { result: true } }
        }
        if (script.includes('return { stopRequested, actions, modeState };')) {
          return {
            success: true,
            metadata: {
              result: {
                stopRequested: false,
                actions: [{ type: 'input', selector: '#kw', value: 'ab', timestamp: 1200 }],
                modeState: null,
              },
            },
          }
        }
        if (script.includes("return window.__recordedActions__ || [];")) {
          return {
            success: true,
            metadata: {
              result: [
                { type: 'input', selector: '#kw', value: 'abc', timestamp: 1300 },
                { type: 'click', selector: '#submit', text: '搜索', x: 1, y: 1, timestamp: 2000 },
              ],
            },
          }
        }
        return { success: true, metadata: { result: true } }
      }
      if (name === 'browser_get_page_info') {
        return { success: true, metadata: { pageInfo: { url: 'https://start.example' } } }
      }
      if (name === 'browser_download_records') {
        return {
          success: true,
          metadata: {
            records: [
              {
                filename: 'a.txt',
                savePath: '/tmp/a.txt',
                url: 'https://example.com/a.txt',
                totalBytes: 12,
                completedAt: 1704067200000,
                state: 'completed',
              },
            ],
          },
        }
      }
      return null
    })

    const coordinator = new RecordingCoordinator({
      getActiveTabUrl: () => '',
      getAgentExecutor: () => ({ executeTool } as never),
      pollIntervalMs: 200,
    })

    await coordinator.start()
    const stopped = await coordinator.stop()
    const snapshot = await coordinator.getStateSnapshot()

    expect(stopped.ok).toBe(true)
    expect(stopped.start_url).toBe('https://start.example')
    expect(stopped.actions).toEqual([
      { type: 'input', selector: '#kw', value: 'abc', timestamp: 1300 },
      { type: 'click', selector: '#submit', text: '搜索', x: 1, y: 1, timestamp: 2000 },
    ])
    expect(snapshot.recordingStatus.is_recording).toBe(false)
    expect(snapshot.recordingStatus.in_page_stopped).toBe(false)
    expect(snapshot.recordingStatus.actions).toEqual(stopped.actions)
  })

  it('syncOnce 遇到页内 stop 请求时会自动停止录制', async () => {
    const executeTool = vi.fn(async ({ name, args }: any) => {
      if (name === 'browser_evaluate') {
        const script = String(args?.script ?? '')
        if (script.includes('window.__bretRecordingMode__ = true')) {
          return { success: true, metadata: { result: true } }
        }
        if (script.includes('return { stopRequested, actions, modeState };')) {
          return {
            success: true,
            metadata: {
              result: {
                stopRequested: true,
                actions: [{ type: 'click', timestamp: 1000 }],
                modeState: null,
              },
            },
          }
        }
        if (script.includes("return window.__recordedActions__ || [];")) {
          return {
            success: true,
            metadata: {
              result: [{ type: 'click', timestamp: 1000 }],
            },
          }
        }
        return { success: true, metadata: { result: true } }
      }
      if (name === 'browser_get_page_info') {
        return { success: true, metadata: { pageInfo: { url: 'https://stop.example' } } }
      }
      if (name === 'browser_download_records') {
        return { success: true, metadata: { records: [] } }
      }
      return null
    })

    const coordinator = new RecordingCoordinator({
      getActiveTabUrl: () => '',
      getAgentExecutor: () => ({ executeTool } as never),
      pollIntervalMs: 200,
    })

    await coordinator.start()
    await (coordinator as any).syncOnce({ forceEnsure: false })
    const snapshot = await coordinator.getStateSnapshot()

    expect(snapshot.recordingStatus.is_recording).toBe(false)
    expect(snapshot.recordingStatus.in_page_stopped).toBe(true)
    expect(snapshot.recordingStatus.actions).toEqual([{ type: 'click', timestamp: 1000 }])
  })
})
