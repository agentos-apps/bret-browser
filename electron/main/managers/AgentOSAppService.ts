import {
  AgentOSEventHandler,
  AgentOSSDK,
  AgentOSSubscribeConnectionStatus,
  isOpenToolProvisionFailedEvent,
  isOpenToolProvisionSucceededEvent,
  type AppEvent,
  type ToolDto,
  type Welcome,
} from 'agentos-sdk-ts'
import type { LoadedOpenTool } from '../agent-runtime/documentConverterTool'
import { BRET_AGENTOS_APP_BUNDLE } from '../agent-runtime/appBundle'

const DEFAULT_AGENTOS_BASE_URL = process.env.BRET_AGENTOS_BASE_URL || process.env.AGENTOS_BASE_URL || 'http://127.0.0.1:8888'
const AGENTOS_CONNECT_TIMEOUT_MS = 120_000

export type AgentOSConnectionSnapshot = {
  status: 'connected' | 'reconnecting' | 'disconnected'
  attempt: number
  error?: string
}

class BretAgentOSEventHandler extends AgentOSEventHandler {
  constructor(private readonly callbacks: { onWelcome?: () => void } = {}) {
    super()
  }

  async onWelcome(welcome: Welcome): Promise<void> {
    console.info('[AgentOS appkit]', JSON.stringify({ event: 'welcome', welcome }))
    this.callbacks.onWelcome?.()
  }

  async onAppEvent(event: AppEvent): Promise<void> {
    if (isOpenToolProvisionSucceededEvent(event)) {
      console.info('[AgentOS appkit]', JSON.stringify({
        event: event.type,
        ref: event.data.ref,
        name: event.data.name,
        status: event.data.status,
        toolId: event.data.id,
        server: event.data.server,
      }))
      return
    }
    if (isOpenToolProvisionFailedEvent(event)) {
      console.error('[AgentOS appkit]', JSON.stringify({
        event: event.type,
        ref: event.data.ref,
        name: event.data.name,
        status: event.data.status,
        server: event.data.server,
        error: event.data.error,
      }))
      return
    }
    console.info('[AgentOS appkit]', JSON.stringify({
      event: event.type,
      id: event.id,
      source: event.source,
      subject: event.subject,
    }))
  }

  async onDone(): Promise<void> {
    console.info('[AgentOS appkit]', JSON.stringify({ event: 'done' }))
  }

  async onError(error: Error): Promise<void> {
    console.error('[AgentOS appkit]', error)
  }
}

export class AgentOSAppService {
  readonly sdk: AgentOSSDK
  private startPromise: Promise<void> | null = null
  private readonly baseUrl = DEFAULT_AGENTOS_BASE_URL
  private connectionEventsCleanup: (() => void) | null = null
  private readonly listeners = new Set<(snapshot: AgentOSConnectionSnapshot) => void>()
  private connectionSnapshot: AgentOSConnectionSnapshot = {
    status: 'disconnected',
    attempt: 0,
  }

  constructor() {
    this.sdk = new AgentOSSDK({
      baseUrl: this.baseUrl,
      connectTimeout: AGENTOS_CONNECT_TIMEOUT_MS,
      receiveTimeout: 0,
    })
  }

  async start(): Promise<void> {
    if (!this.startPromise) {
      this.startPromise = this.startInternal().catch((error) => {
        this.updateConnectionSnapshot({
          status: 'disconnected',
          attempt: 0,
          error: error instanceof Error ? error.message : String(error),
        })
        this.startPromise = null
        throw error
      })
    }
    await this.startPromise
  }

  async stop(): Promise<void> {
    await this.stopInternal({ emitDisconnected: true, disposeSdk: true })
  }

  private async stopInternal(options: { emitDisconnected: boolean; disposeSdk: boolean }): Promise<void> {
    const { emitDisconnected, disposeSdk } = options
    this.startPromise = null
    if (this.connectionEventsCleanup) {
      this.connectionEventsCleanup()
      this.connectionEventsCleanup = null
    }
    if (disposeSdk) {
      await this.sdk.dispose().catch(() => undefined)
    } else {
      this.sdk.shouldMaintainAgentOsSubscription = false
      this.sdk.agentOsEventHandler = undefined
      await this.sdk.cancelAgentOsSubscription().catch(() => undefined)
      await this.sdk.agentOsReconnectTask?.catch(() => undefined)
    }
    if (emitDisconnected) {
      this.updateConnectionSnapshot({
        status: 'disconnected',
        attempt: 0,
      })
    }
  }

  async reconnect(): Promise<void> {
    this.updateConnectionSnapshot({
      status: 'reconnecting',
      attempt: 0,
    })
    await this.stopInternal({ emitDisconnected: false, disposeSdk: false })
    await this.start()
  }

  getConnectionSnapshot(): AgentOSConnectionSnapshot {
    return { ...this.connectionSnapshot }
  }

  onConnectionSnapshot(listener: (snapshot: AgentOSConnectionSnapshot) => void): () => void {
    this.listeners.add(listener)
    listener(this.getConnectionSnapshot())
    return () => {
      this.listeners.delete(listener)
    }
  }

  async listTools(): Promise<ToolDto[]> {
    return this.sdk.toolkit.listTool()
  }

  async loadTool(toolId: string): Promise<LoadedOpenTool | null> {
    const normalizedToolId = toolId.trim()
    if (!normalizedToolId) return null
    return this.sdk.toolkit.loadTool(normalizedToolId)
  }

  async callTool(
    toolId: string,
    functionCall: { id: string; name: string; arguments: Record<string, unknown> },
  ): Promise<unknown> {
    const normalizedToolId = toolId.trim()
    if (!normalizedToolId) {
      throw new TypeError('toolId must not be empty.')
    }
    const response = await this.sdk.toolkit.callTool({
      toolId: normalizedToolId,
      functionCall,
    })
    return response.result
  }

  private async startInternal(): Promise<void> {
    this.updateConnectionSnapshot({
      status: 'reconnecting',
      attempt: 0,
    })
    this.ensureConnectionLogging()

    const auth = await this.sdk.agentos.registerBundle(BRET_AGENTOS_APP_BUNDLE)

    console.info('[AgentOS appkit]', JSON.stringify({
      event: 'register',
      baseUrl: this.baseUrl,
      bundleId: auth.bundleId || BRET_AGENTOS_APP_BUNDLE.bundleId,
      appGroupId: auth.appGroupId || BRET_AGENTOS_APP_BUNDLE.appGroupId,
      hasToken: Boolean(auth.token),
      opentoolServers: auth.opentoolServers || [],
    }))

    await this.sdk.agentos.subscribe(new BretAgentOSEventHandler({
      onWelcome: () => {
        this.updateConnectionSnapshot({
          status: 'connected',
          attempt: 0,
        })
      },
    }), {
      autoReconnect: true,
      maxReconnectAttempts: 1000,
      reconnectDelay: 1000,
    })
  }

  private ensureConnectionLogging(): void {
    if (this.connectionEventsCleanup) return
    this.connectionEventsCleanup = this.sdk.agentos.connectionEvents.subscribe((event) => {
      this.updateConnectionSnapshot({
        status: this.normalizeStatus(event.status),
        attempt: Math.max(0, Number(event.attempt) || 0),
        error: event.error?.message,
      })
      console.info('[AgentOS appkit]', JSON.stringify({
        event: 'connection',
        baseUrl: this.baseUrl,
        status: event.status,
        attempt: event.attempt,
        error: event.error?.message,
      }))
    })
  }

  private normalizeStatus(status: AgentOSSubscribeConnectionStatus): AgentOSConnectionSnapshot['status'] {
    if (status === AgentOSSubscribeConnectionStatus.reconnecting) {
      return 'reconnecting'
    }
    if (status === AgentOSSubscribeConnectionStatus.disconnected) {
      return 'disconnected'
    }
    return 'connected'
  }

  private updateConnectionSnapshot(snapshot: AgentOSConnectionSnapshot): void {
    this.connectionSnapshot = snapshot
    for (const listener of this.listeners) {
      listener({ ...snapshot })
    }
  }
}
