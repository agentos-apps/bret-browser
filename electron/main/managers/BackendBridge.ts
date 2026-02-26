import express from 'express'
import crypto from 'node:crypto'
import type { Server } from 'node:http'
import { AgentExecutor } from './AgentExecutor'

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
    await this.stopRecordingOnBackend()
    if (!this.localServer) return
    const server = this.localServer
    this.localServer = null
    this.authToken = null
    await new Promise<void>((resolve) => {
      server.close(() => resolve())
    })
  }

  private async stopRecordingOnBackend(): Promise<void> {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (this.authToken) {
        headers.Authorization = `Bearer ${this.authToken}`
      }
      await fetch(`${this.backendURL}/api/v1/browser/record/stop`, {
        method: 'POST',
        headers,
        signal: AbortSignal.timeout(3000),
      })
    } catch {
      // 关闭时后端可能已不可达，忽略错误
    }
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.queue.then(fn)
    this.queue = result.then(() => undefined, () => undefined)
    return result
  }

  private async startLocalServer(): Promise<void> {
    return new Promise((resolve) => {
      const app = express()
      app.use(express.json({ limit: '2mb' }))

      app.post('/api/v1/tools/execute', async (req, res) => {
        const auth = req.headers.authorization || ''
        if (auth !== `Bearer ${this.token}`) {
          res.status(401).json({ error: 'unauthorized' })
          return
        }

        const { name, args } = req.body || {}
        if (!name) {
          res.status(400).json({ error: 'tool name required' })
          return
        }

        const requestId = crypto.randomUUID()
        console.info('[工具日志] 收到后端工具调用', {
          requestId,
          tool: name,
          args: this.previewValue(args),
        })

        try {
          const result = await this.enqueue(() => this.executor.executeTool({ name, args }))
          console.info('[工具日志] 后端工具调用完成', {
            requestId,
            tool: name,
            success: result.success,
            errorType: result.error?.type,
            errorMessage: result.error?.message,
          })
          res.json({ success: true, data: result })
        } catch (error: any) {
          console.error('[工具日志] 后端工具调用异常', {
            requestId,
            tool: name,
            error: error?.message || 'execute tool failed',
          })
          res.status(500).json({ error: error?.message || 'execute tool failed' })
        }
      })

      const server = app.listen(0, () => {
        this.localServer = server
        this.localPort = (server.address() as any).port
        resolve()
      })
    })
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
        console.warn(`[BackendBridge] register failed: ${response.status} ${message}`)
        return false
      }

      this.isRegistered = true
      return true
    } catch (error) {
      console.warn('[BackendBridge] Failed to register with backend (offline?):', error)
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
