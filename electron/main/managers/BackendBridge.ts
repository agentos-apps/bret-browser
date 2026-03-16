import crypto from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { AgentExecutor } from './AgentExecutor'
import type { ToolCall, ToolCallName } from '../agent-runtime/toolTypes'
import { logMainError, logMainInfo, logMainWarn, toErrorMessage } from '../utils/logger'

type BackendBridgeOptions = {
  backendURL?: string
}

export class BackendBridge {
  private backendURL: string
  private localServer: Server | null = null
  private localPort: number | null = null
  private executor: AgentExecutor
  private token = crypto.randomUUID()
  private queue: Promise<void> = Promise.resolve()
  private isRegistered = false
  private authToken: string | null = null

  private isToolCallPayload(payload: unknown): payload is ToolCall {
    if (!payload || typeof payload !== 'object') return false
    const value = payload as Partial<ToolCall>
    return typeof value.name === 'string'
  }

  constructor(executor: AgentExecutor, options?: BackendBridgeOptions) {
    this.executor = executor
    this.backendURL = options?.backendURL || 'http://127.0.0.1:8080'
  }

  async ensureRegistered(authToken?: string | null): Promise<void> {
    if (!this.localServer) {
      await this.startLocalServer()
    }
    if (authToken != null) {
      this.authToken = authToken
    }
    this.isRegistered = await this.registerWithBackend(authToken)
  }

  async start(): Promise<void> {
    await this.startLocalServer()
    await this.registerWithBackend()
  }

  async stop(): Promise<void> {
    this.isRegistered = false
    if (!this.localServer) return
    const server = this.localServer
    this.localServer = null
    this.authToken = null
    await new Promise<void>((resolve) => {
      server.close(() => resolve())
    })
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.queue.then(fn)
    this.queue = result.then(() => undefined, () => undefined)
    return result
  }

  private async startLocalServer(): Promise<void> {
    return new Promise((resolve) => {
      const server = createServer(async (req, res) => {
        await this.handleRequest(req, res)
      })

      server.listen(0, () => {
        this.localServer = server
        const address = server.address()
        this.localPort = address && typeof address === 'object' ? address.port : null
        resolve()
      })
    })
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method !== 'POST' || req.url !== '/api/v1/tools/execute') {
      this.sendJson(res, 404, { error: 'not found' })
      return
    }

    const auth = req.headers.authorization || ''
    if (auth !== `Bearer ${this.token}`) {
      this.sendJson(res, 401, { error: 'unauthorized' })
      return
    }

    let payload: unknown
    try {
      payload = await this.readJsonBody(req)
    } catch (error) {
      this.sendJson(res, 400, { error: toErrorMessage(error) || 'invalid json body' })
      return
    }

    if (!this.isToolCallPayload(payload)) {
      this.sendJson(res, 400, { error: 'tool name required' })
      return
    }
    const { name, args } = payload

    const requestId = crypto.randomUUID()
    logMainInfo('BackendBridge', '收到后端工具调用', {
      requestId,
      tool: name,
      args: this.previewValue(args),
    })

    try {
      const result = await this.enqueue(() => this.executor.executeTool({ name: name as ToolCallName, args }))
      logMainInfo('BackendBridge', '后端工具调用完成', {
        requestId,
        tool: name,
        success: result.success,
        errorType: result.error?.type,
        errorMessage: result.error?.message,
      })
      this.sendJson(res, 200, { success: true, data: result })
    } catch (error) {
      logMainError('BackendBridge', '后端工具调用异常', error, { requestId, tool: name })
      this.sendJson(res, 500, { error: toErrorMessage(error) || 'execute tool failed' })
    }
  }

  private async readJsonBody(req: IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = []
    let totalSize = 0
    const maxSize = 2 * 1024 * 1024

    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      totalSize += buffer.length
      if (totalSize > maxSize) {
        throw new Error('request body too large')
      }
      chunks.push(buffer)
    }

    if (!chunks.length) {
      return {}
    }

    const raw = Buffer.concat(chunks).toString('utf8')
    return JSON.parse(raw)
  }

  private sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
    const body = JSON.stringify(payload)
    res.statusCode = statusCode
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Content-Length', Buffer.byteLength(body))
    res.end(body)
  }

  private async registerWithBackend(authToken?: string | null): Promise<boolean> {
    if (!this.localPort) {
      throw new Error('local server not started')
    }

    const payload = {
      callback_url: `http://127.0.0.1:${this.localPort}`,
      token: this.token,
    }

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`
      }

      const response = await fetch(`${this.backendURL}/api/v1/tools/register`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      })

      if (!response.ok) {
        const message = await response.text()
        logMainWarn('BackendBridge', '注册 backend bridge 失败', {
          status: response.status,
          message,
        })
        return false
      }

      this.isRegistered = true
      return true
    } catch (error) {
      logMainError('BackendBridge', '注册 backend bridge 异常', error)
      return false
    }
  }

  private previewValue(value: unknown, maxLength = 800): string | undefined {
    if (value === undefined || value === null) return undefined
    if (typeof value === 'string') {
      return value.length > maxLength ? `${value.slice(0, maxLength)}...` : value
    }
    try {
      const json = JSON.stringify(value)
      return json.length > maxLength ? `${json.slice(0, maxLength)}...` : json
    } catch {
      const text = String(value)
      return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text
    }
  }
}
