import { app } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'

export type BackendRuntimeConfig = {
  baseUrl: string
  managed: boolean
  pid: number | null
}

type BackendProcessManagerOptions = {
  defaultBaseUrl?: string
}

const DEFAULT_EXTERNAL_BACKEND_URL = 'http://127.0.0.1:8080'
const LOOPBACK_HOST = '127.0.0.1'
const HEALTH_CHECK_PATH = '/health'

export class BackendProcessManager {
  private readonly defaultBaseUrl: string
  private readonly runtimeDir: string
  private readonly configPath: string
  private child: ChildProcess | null = null
  private startPromise: Promise<string> | null = null
  private baseUrl: string

  constructor(options?: BackendProcessManagerOptions) {
    this.defaultBaseUrl = options?.defaultBaseUrl || DEFAULT_EXTERNAL_BACKEND_URL
    this.baseUrl = this.resolveExternalBaseUrl()
    this.runtimeDir = path.join(app.getPath('userData'), 'backend-runtime')
    this.configPath = path.join(this.runtimeDir, 'config.toml')
  }

  isManaged(): boolean {
    return app.isPackaged || process.env.BRET_MANAGED_BACKEND === '1'
  }

  getBaseUrl(): string {
    return this.baseUrl
  }

  getConfig(): BackendRuntimeConfig {
    return {
      baseUrl: this.baseUrl,
      managed: this.isManaged(),
      pid: this.child?.pid ?? null,
    }
  }

  async start(): Promise<string> {
    if (this.startPromise) {
      return this.startPromise
    }

    this.startPromise = this.doStart()
    try {
      this.baseUrl = await this.startPromise
      return this.baseUrl
    } finally {
      this.startPromise = null
    }
  }

  async stop(): Promise<void> {
    const child = this.child
    this.child = null
    if (!child) return

    await new Promise<void>((resolve) => {
      const childEvents = child as ChildProcess & {
        on: (event: string, listener: (...args: any[]) => void) => void
      }
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        resolve()
      }
      const onExit = () => finish()
      const onError = () => finish()

      childEvents.on('exit', onExit)
      childEvents.on('error', onError)

      try {
        child.kill('SIGTERM')
      } catch {
        finish()
        return
      }

      setTimeout(() => {
        if (settled) return
        try {
          child.kill('SIGKILL')
        } catch {
          // ignore
        }
        finish()
      }, 3000)
    })
  }

  private async doStart(): Promise<string> {
    if (!this.isManaged()) {
      return this.resolveExternalBaseUrl()
    }

    this.ensureRuntimeDirectories()
    this.ensureRuntimeConfig()

    const port = await this.findFreePort()
    const executablePath = this.resolveExecutablePath()
    const args = ['--host', LOOPBACK_HOST, '--port', String(port), '--config', this.configPath]

    const child = spawn(executablePath, args, {
      cwd: this.runtimeDir,
      env: {
        ...process.env,
        HOST: LOOPBACK_HOST,
        PORT: String(port),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    this.child = child
    const childEvents = child as ChildProcess & {
      on: (event: string, listener: (...args: any[]) => void) => void
    }

    child.stdout?.on('data', (chunk) => {
      const output = String(chunk).trim()
      if (output) {
        console.info(`[backend] ${output}`)
      }
    })

    child.stderr?.on('data', (chunk) => {
      const output = String(chunk).trim()
      if (output) {
        console.error(`[backend] ${output}`)
      }
    })

    childEvents.on('exit', (code: number | null, signal: NodeJS.Signals | null) => {
      if (this.child?.pid === child.pid) {
        this.child = null
      }
      console.warn('[BackendProcessManager] backend exited', { code, signal })
    })

    childEvents.on('error', (error: Error) => {
      console.error('[BackendProcessManager] backend process error', error)
    })

    const baseUrl = `http://${LOOPBACK_HOST}:${port}`
    try {
      await this.waitForHealthy(baseUrl, child)
      return baseUrl
    } catch (error) {
      if (this.child?.pid === child.pid) {
        await this.stop()
      }
      throw error
    }
  }

  private resolveExternalBaseUrl(): string {
    return process.env.BRET_BROWSER_BACKEND_URL || this.defaultBaseUrl
  }

  private ensureRuntimeDirectories() {
    fs.mkdirSync(this.runtimeDir, { recursive: true })
    fs.mkdirSync(path.join(this.runtimeDir, 'data'), { recursive: true })
    fs.mkdirSync(path.join(this.runtimeDir, 'log'), { recursive: true })
    fs.mkdirSync(path.join(this.runtimeDir, 'assets'), { recursive: true })
  }

  private ensureRuntimeConfig() {
    if (fs.existsSync(this.configPath)) return

    const config = [
      '[server]',
      `host = "${LOOPBACK_HOST}"`,
      'port = "8080"',
      '',
      '[database]',
      'path = "./data/bret.db"',
      '',
      '[browser]',
      'electron_tool_timeout_ms = 30000',
      'electron_retry = 1',
      'locator_retry_max = 2',
      'locator_snapshot_retry = 1',
      'locator_enable_xpath_fallback = true',
      'script_run_mode = "app"',
      '',
      'assets_dir = "./assets"',
      '',
      '[log]',
      'level = "info"',
      'file = "./log/bret.log"',
      'max_size = 100',
      'max_backups = 3',
      'max_age = 7',
      'compress = false',
      '',
      '[auth]',
      'enabled = false',
      'app_key = "default-secret-key-change-in-production"',
      'default_username = "admin"',
      'default_password = "admin123"',
      '',
    ].join('\n')

    fs.writeFileSync(this.configPath, config, 'utf8')
  }

  private resolveExecutablePath(): string {
    const executableName = process.platform === 'win32' ? 'bret.exe' : 'bret'

    if (app.isPackaged) {
      const packagedPath = path.join(process.resourcesPath, 'backend', executableName)
      if (!fs.existsSync(packagedPath)) {
        throw new Error(`未找到内置 backend 可执行文件: ${packagedPath}`)
      }
      return packagedPath
    }

    const customExecutable = process.env.BRET_BROWSER_BACKEND_EXECUTABLE
    if (customExecutable) {
      return customExecutable
    }

    const localExecutable = path.join(app.getAppPath(), 'backend', 'dist', executableName)
    if (!fs.existsSync(localExecutable)) {
      throw new Error(
        `开发环境未找到 backend 可执行文件: ${localExecutable}。` +
        '请先构建 backend，或直接启动外部 backend，或设置 BRET_BROWSER_BACKEND_EXECUTABLE。',
      )
    }
    return localExecutable
  }

  private async findFreePort(): Promise<number> {
    return await new Promise<number>((resolve, reject) => {
      const server = net.createServer()
      const serverEvents = server as net.Server & {
        on: (event: string, listener: (...args: any[]) => void) => void
      }

      serverEvents.on('error', (error: Error) => reject(error))
      server.listen(0, LOOPBACK_HOST, () => {
        const address = server.address()
        if (!address || typeof address === 'string') {
          server.close(() => reject(new Error('无法分配 backend 端口')))
          return
        }

        const port = address.port
        server.close((error) => {
          if (error) {
            reject(error)
            return
          }
          resolve(port)
        })
      })
    })
  }

  private async waitForHealthy(baseUrl: string, child: ChildProcess): Promise<void> {
    const startedAt = Date.now()
    const timeoutMs = 15000

    while (Date.now() - startedAt < timeoutMs) {
      if (child.exitCode !== null) {
        throw new Error(`backend 提前退出，退出码 ${child.exitCode}`)
      }

      try {
        const response = await fetch(`${baseUrl}${HEALTH_CHECK_PATH}`)
        if (response.ok) {
          return
        }
      } catch {
        // ignore
      }

      await new Promise((resolve) => setTimeout(resolve, 250))
    }

    throw new Error(`backend 健康检查超时: ${baseUrl}${HEALTH_CHECK_PATH}`)
  }
}
