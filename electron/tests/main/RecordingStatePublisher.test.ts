import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RecordingStatePublisher } from '../../main/managers/RecordingStatePublisher'

const defaultSnapshot = {
  activeTabUrl: 'https://example.com',
  browserStatus: { is_running: true, engine: 'electron' as const },
  recordingStatus: {
    is_recording: true,
    in_page_stopped: false,
    actions: [],
    downloaded_files: [],
    start_url: 'https://example.com',
  },
  modeState: {
    extractMode: false,
    extractType: 'text' as const,
    aiExtractMode: false,
    aiFormFillMode: false,
    currentActionText: '',
    currentActionTimestamp: 0,
  },
}

describe('RecordingStatePublisher', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('start 后会推送首帧和变更帧，stop 会清理轮询', async () => {
    const getStateSnapshot = vi
      .fn()
      .mockResolvedValueOnce(defaultSnapshot)
      .mockResolvedValueOnce(defaultSnapshot)
      .mockResolvedValueOnce({
        ...defaultSnapshot,
        recordingStatus: {
          ...defaultSnapshot.recordingStatus,
          actions: [{ type: 'click' }],
        },
      })
    const sendToOverlay = vi.fn()

    const publisher = new RecordingStatePublisher({
      getRecordingCoordinator: () => ({ getStateSnapshot, refreshNow: vi.fn() } as never),
      sendToOverlay,
      pollIntervalMs: 200,
    })

    publisher.start()
    await vi.waitFor(() => {
      expect(sendToOverlay).toHaveBeenCalledTimes(1)
    })

    expect(sendToOverlay).toHaveBeenCalledWith('overlay:recording:state', defaultSnapshot)

    await vi.advanceTimersByTimeAsync(200)
    expect(sendToOverlay).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(200)
    expect(sendToOverlay).toHaveBeenCalledTimes(2)

    publisher.stop()
    await vi.advanceTimersByTimeAsync(1000)
    expect(sendToOverlay).toHaveBeenCalledTimes(2)
  })

  it('在没有 coordinator 或获取快照异常时返回默认快照', async () => {
    const sendToOverlay = vi.fn()
    const fallbackPublisher = new RecordingStatePublisher({
      getRecordingCoordinator: () => null,
      sendToOverlay,
      pollIntervalMs: 200,
    })
    const errorPublisher = new RecordingStatePublisher({
      getRecordingCoordinator: () => ({
        getStateSnapshot: vi.fn().mockRejectedValue(new Error('boom')),
      } as never),
      sendToOverlay,
      pollIntervalMs: 200,
    })

    const fallback = await fallbackPublisher.getSnapshot()
    const errored = await errorPublisher.getSnapshot()

    expect(fallback.browserStatus.is_running).toBe(false)
    expect(fallback.recordingStatus.is_recording).toBe(false)
    expect(errored).toEqual(fallback)
  })
})
