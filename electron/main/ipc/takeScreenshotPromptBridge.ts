import { randomUUID } from 'node:crypto'

export type TakeScreenshotUserChoice = 'skip' | 'copy' | 'save' | 'cancel'

export type TakeScreenshotUserActionResult = {
  choice: TakeScreenshotUserChoice
  detail?: string
  savedPath?: string
}

type BroadcastFn = (channel: string, payload: { requestId: string; dataUrl: string }) => void

const PROMPT_TIMEOUT_MS = 120_000

let broadcastToAgentSurfaces: BroadcastFn | null = null
const pending = new Map<string, (result: TakeScreenshotUserActionResult) => void>()

export function configureTakeScreenshotPrompt(broadcast: BroadcastFn): void {
  broadcastToAgentSurfaces = broadcast
}

export function promptTakeScreenshotInUi(dataUrl: string): Promise<TakeScreenshotUserActionResult> {
  if (!broadcastToAgentSurfaces) {
    return Promise.resolve({ choice: 'skip', detail: 'prompt_unavailable' })
  }
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,')) {
    return Promise.resolve({ choice: 'skip', detail: 'invalid_data_url' })
  }
  const requestId = randomUUID()
  return new Promise((resolve) => {
    pending.set(requestId, resolve)
    broadcastToAgentSurfaces?.('agent:take-screenshot-prompt', { requestId, dataUrl })
    setTimeout(() => {
      const fn = pending.get(requestId)
      if (fn) {
        pending.delete(requestId)
        fn({ choice: 'skip', detail: 'prompt_timeout' })
      }
    }, PROMPT_TIMEOUT_MS)
  })
}

export function resolveTakeScreenshotPrompt(requestId: string, result: TakeScreenshotUserActionResult): boolean {
  const fn = pending.get(requestId)
  if (!fn) return false
  pending.delete(requestId)
  fn(result)
  return true
}
