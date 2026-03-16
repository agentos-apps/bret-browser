export type BrowserStatusResponse = {
  is_running?: boolean
  engine?: string
}

export type RecordingStatusResponse = {
  is_recording?: boolean
  in_page_stopped?: boolean
  actions?: Array<Record<string, unknown>>
  downloaded_files?: Array<Record<string, unknown>>
  start_url?: string
}

export type RecorderModeSnapshot = {
  extractMode: boolean
  extractType: 'text' | 'html' | 'attribute'
  aiExtractMode: boolean
  aiFormFillMode: boolean
  currentActionText: string
  currentActionTimestamp: number
}

export type OverlayRecordingStateSnapshot = {
  activeTabUrl: string
  browserStatus: BrowserStatusResponse
  recordingStatus: RecordingStatusResponse
  modeState: RecorderModeSnapshot
}

export type RecordingStopResult = {
  ok: boolean
  actions: Array<Record<string, unknown>>
  downloaded_files: Array<Record<string, unknown>>
  start_url: string
  error?: string
}
