import type { OverlayRecordingStateSnapshot, RecordingCoordinator } from './RecordingCoordinator'

type RecordingStatePublisherDeps = {
  getRecordingCoordinator: () => RecordingCoordinator | null
  sendToOverlay: (channel: string, payload?: any) => void
  pollIntervalMs?: number
}

export class RecordingStatePublisher {
  private readonly getRecordingCoordinator: () => RecordingCoordinator | null
  private readonly sendToOverlay: (channel: string, payload?: any) => void
  private readonly pollIntervalMs: number

  private timer: NodeJS.Timeout | null = null
  private pollingBusy = false
  private lastSignature = ''

  constructor(deps: RecordingStatePublisherDeps) {
    this.getRecordingCoordinator = deps.getRecordingCoordinator
    this.sendToOverlay = deps.sendToOverlay
    this.pollIntervalMs = Math.max(deps.pollIntervalMs || 500, 200)
  }

  start() {
    if (this.timer) return
    void this.pushSnapshot({ force: true })
    this.timer = setInterval(() => {
      void this.pushSnapshot()
    }, this.pollIntervalMs)
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    this.pollingBusy = false
    this.lastSignature = ''
  }

  async getSnapshot(): Promise<OverlayRecordingStateSnapshot> {
    const snapshot = await this.collectSnapshotOrDefault()
    this.lastSignature = this.signature(snapshot)
    return snapshot
  }

  async refreshNow(): Promise<void> {
    await this.getRecordingCoordinator()?.refreshNow()
    await this.pushSnapshot({ force: true })
  }

  private async pushSnapshot({ force = false }: { force?: boolean } = {}) {
    if (this.pollingBusy) return
    this.pollingBusy = true
    try {
      const snapshot = await this.collectSnapshotOrDefault()
      const nextSignature = this.signature(snapshot)
      if (force || nextSignature !== this.lastSignature) {
        this.lastSignature = nextSignature
        this.sendToOverlay('overlay:recording:state', snapshot)
      }
    } finally {
      this.pollingBusy = false
    }
  }

  private signature(snapshot: OverlayRecordingStateSnapshot): string {
    return JSON.stringify(snapshot)
  }

  private async collectSnapshotOrDefault(): Promise<OverlayRecordingStateSnapshot> {
    try {
      const coordinator = this.getRecordingCoordinator()
      if (!coordinator) {
        return {
          activeTabUrl: '',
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
        }
      }
      return await coordinator.getStateSnapshot()
    } catch {
      return {
        activeTabUrl: '',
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
      }
    }
  }
}
