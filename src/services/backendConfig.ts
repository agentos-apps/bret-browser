export type BackendRuntimeConfig = {
  baseUrl: string
  managed: boolean
  pid: number | null
}

const FALLBACK_BASE_URL = import.meta.env.VITE_BROWSER_BACKEND_URL || 'http://127.0.0.1:8080'

let runtimeConfigPromise: Promise<BackendRuntimeConfig> | null = null

export function getFallbackBackendBaseUrl(): string {
  return FALLBACK_BASE_URL.replace(/\/+$/, '')
}

export async function getBackendRuntimeConfig(): Promise<BackendRuntimeConfig> {
  if (!window.backendAPI?.getConfig) {
    return {
      baseUrl: getFallbackBackendBaseUrl(),
      managed: false,
      pid: null,
    }
  }

  if (!runtimeConfigPromise) {
    runtimeConfigPromise = window.backendAPI.getConfig().then((config) => ({
      baseUrl: typeof config?.baseUrl === 'string' && config.baseUrl.trim()
        ? config.baseUrl.replace(/\/+$/, '')
        : getFallbackBackendBaseUrl(),
      managed: Boolean(config?.managed),
      pid: typeof config?.pid === 'number' ? config.pid : null,
    }))
  }

  return await runtimeConfigPromise
}

export async function getBackendBaseUrl(): Promise<string> {
  const config = await getBackendRuntimeConfig()
  return config.baseUrl
}
