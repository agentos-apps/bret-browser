import { app, safeStorage } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import type { AuthCheckResult, AuthLoginResult, AuthUser } from '../../../shared/contracts/auth'
import { logMainError, toErrorMessage } from '../utils/logger'

interface PersistedAuth {
  token: string
  user: AuthUser
}

type AuthBackendResponse = {
  token?: string
  user?: AuthUser
  error?: string
  message?: string
}

export class AuthManager {
  private token: string | null = null
  private user: AuthUser | null = null
  private backendURL: string
  private authFilePath: string

  constructor(options: { backendURL: string }) {
    this.backendURL = options.backendURL
    this.authFilePath = path.join(app.getPath('userData'), 'auth.enc')
  }

  /**
   * 检查认证状态
   */
  async checkAuth(): Promise<AuthCheckResult> {
    try {
      const loaded = await this.loadPersistedToken()
      if (!loaded) {
        return { state: 'need_login' }
      }

      // 3. 验证 token 是否过期
      if (!this.validateJWTExpiry(this.token!)) {
        this.clearPersistedToken()
        return { state: 'need_login' }
      }

      // Token 有效
      return {
        state: 'authenticated',
        user: this.user!,
      }
    } catch (error) {
      logMainError('AuthManager', '认证检查失败', error)
      return {
        state: 'error',
        reason: 'network',
      }
    }
  }

  /**
   * 用户登录
   */
  async login(username: string, password: string): Promise<AuthLoginResult> {
    try {
      const response = await this.callBackend('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      }) as AuthBackendResponse

      if (!response.token || !response.user) {
        return {
          success: false,
          error: response.error || '登录失败',
        }
      }

      this.token = response.token
      this.user = {
        id: response.user.id,
        username: response.user.username,
      }

      // 持久化 token
      await this.persistToken(this.token!, this.user!)

      return {
        success: true,
        user: this.user,
      }
    } catch (error) {
      logMainError('AuthManager', '登录失败', error)
      return {
        success: false,
        error: toErrorMessage(error) || '网络错误',
      }
    }
  }

  /**
   * 用户注册
   */
  async register(username: string, password: string): Promise<AuthLoginResult> {
    try {
      const response = await this.callBackend('/api/v1/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      }) as AuthBackendResponse

      // 注册成功后自动登录
      if (!response.token || !response.user) {
        // 如果后端注册只返回 success, 我们需要尝试手动登录
        if (response.message === 'User created successfully') {
            return this.login(username, password)
        }
        return {
          success: false,
          error: response.error || '注册失败',
        }
      }

      this.token = response.token
      this.user = {
        id: response.user.id,
        username: response.user.username,
      }

      // 持久化 token
      await this.persistToken(this.token!, this.user!)

      return {
        success: true,
        user: this.user,
      }
    } catch (error) {
      logMainError('AuthManager', '注册失败', error)
      return {
        success: false,
        error: toErrorMessage(error) || '网络错误',
      }
    }
  }

  /**
   * 登出
   */
  logout(): void {
    this.token = null
    this.user = null
    this.clearPersistedToken()
  }

  /**
   * 获取当前 token
   */
  getToken(): string | null {
    return this.token
  }

  /**
   * 获取当前用户
   */
  getUser(): AuthUser | null {
    return this.user
  }

  /**
   * 是否已认证
   */
  isAuthenticated(): boolean {
    return this.token !== null && this.user !== null
  }

  /**
   * 加载持久化的 token
   */
  private async loadPersistedToken(): Promise<boolean> {
    try {
      if (!fs.existsSync(this.authFilePath)) {
        return false
      }

      const encrypted = fs.readFileSync(this.authFilePath)
      const decrypted = safeStorage.decryptString(encrypted)
      const data: PersistedAuth = JSON.parse(decrypted)

      if (!data.token || !data.user) {
        return false
      }

      this.token = data.token
      this.user = data.user
      return true
    } catch (error) {
      logMainError('AuthManager', '加载 token 失败', error)
      return false
    }
  }

  /**
   * 持久化 token
   */
  private async persistToken(token: string, user: AuthUser): Promise<void> {
    try {
      const data: PersistedAuth = { token, user }
      const json = JSON.stringify(data)
      const encrypted = safeStorage.encryptString(json)
      fs.writeFileSync(this.authFilePath, encrypted)
    } catch (error) {
      logMainError('AuthManager', '持久化 token 失败', error)
    }
  }

  /**
   * 清除持久化的 token
   */
  private clearPersistedToken(): void {
    try {
      if (fs.existsSync(this.authFilePath)) {
        fs.unlinkSync(this.authFilePath)
      }
    } catch (error) {
      logMainError('AuthManager', '清除 token 失败', error)
    }
  }

  /**
   * 验证 JWT 是否过期
   */
  private validateJWTExpiry(token: string): boolean {
    try {
      // JWT 格式: header.payload.signature
      const parts = token.split('.')
      if (parts.length !== 3) {
        return false
      }

      // 解码 payload (base64url)
      const payload = JSON.parse(
        Buffer.from(parts[1], 'base64').toString('utf-8')
      )

      if (typeof payload.exp !== 'number') {
        return false
      }

      // 检查过期时间 (exp 是秒级时间戳)
      const now = Math.floor(Date.now() / 1000)
      return payload.exp > now
    } catch (error) {
      logMainError('AuthManager', 'JWT 解析失败', error)
      return false
    }
  }

  /**
   * 调用后端 API
   */
  private async callBackend<T>(endpoint: string, options?: RequestInit): Promise<T> {
    const url = `${this.backendURL}${endpoint}`
    const response = await fetch(url, {
      ...options,
      headers: {
        ...options?.headers,
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
    })

    if (!response.ok) {
      const error = await response.json().catch(() => ({}))
      throw new Error(error.error || `HTTP ${response.status}`)
    }

    return response.json() as Promise<T>
  }
}
