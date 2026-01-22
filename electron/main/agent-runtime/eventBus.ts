import type { AgentEvent, AgentWatchdog, ActionResult, EventContext } from './types'

const DEFAULT_TIMEOUTS: Record<AgentEvent['type'], number> = {
  element: 15000,
  navigate: 30000,
  tabs: 8000,
  keyboard: 8000,
  page: 8000,
  visual: 8000,
}

export class AgentEventBus {
  constructor(private context: EventContext, private watchdogs: AgentWatchdog[]) {}

  async dispatch(event: AgentEvent): Promise<ActionResult> {
    for (const watchdog of this.watchdogs) {
      if (!watchdog.before) continue
      const earlyResult = await watchdog.before(event, this.context)
      if (earlyResult) return earlyResult
    }

    const handler = this.watchdogs.find((watchdog) => watchdog.handle)
    if (!handler || !handler.handle) {
      return {
        success: false,
        error: { type: 'execution', message: `No handler for event: ${event.type}` },
      }
    }

    const timeoutMs = event.timeoutMs ?? this.resolveTimeout(event)
    let result: ActionResult

    try {
      result = await this.withTimeout(handler.handle(event, this.context), timeoutMs, event)
    } catch (error: any) {
      result = {
        success: false,
        error: {
          type: 'execution',
          message: error?.message || 'Unknown execution error',
          context: { event: event.type },
        },
      }
    }

    for (const watchdog of this.watchdogs) {
      if (!watchdog.after) continue
      const afterResult = await watchdog.after(event, result, this.context)
      if (afterResult) result = afterResult
    }

    return result
  }

  private resolveTimeout(event: AgentEvent): number {
    if (event.type === 'element' && event.payload.action === 'input') {
      return 60000
    }
    if (event.type === 'page' && event.payload.action === 'wait') {
      const ms = typeof event.payload.ms === 'number' ? event.payload.ms : DEFAULT_TIMEOUTS.page
      return Math.max(1000, ms)
    }
    return DEFAULT_TIMEOUTS[event.type]
  }

  private async withTimeout(
    promise: Promise<ActionResult>,
    timeoutMs: number,
    event: AgentEvent
  ): Promise<ActionResult> {
    if (!timeoutMs || timeoutMs <= 0) return promise

    let timeoutId: NodeJS.Timeout | null = null
    const timeoutPromise = new Promise<ActionResult>((resolve) => {
      timeoutId = setTimeout(() => {
        resolve({
          success: false,
          error: {
            type: 'timeout',
            message: `${event.type} timed out after ${timeoutMs}ms`,
            context: { timeoutMs, event: event.type },
          },
        })
      }, timeoutMs)
    })

    const result = await Promise.race([promise, timeoutPromise])
    if (timeoutId) clearTimeout(timeoutId)
    return result
  }
}
