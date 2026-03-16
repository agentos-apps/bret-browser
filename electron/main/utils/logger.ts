type LogLevel = 'info' | 'warn' | 'error'

type LogMetadata = Record<string, unknown> | undefined

export function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }
  if (typeof error === 'string') {
    return error
  }
  try {
    return JSON.stringify(error)
  } catch {
    return String(error)
  }
}

function formatLogPayload(error: unknown, metadata?: LogMetadata): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    errorMessage: toErrorMessage(error),
  }

  if (error instanceof Error && error.stack) {
    payload.errorStack = error.stack
  }

  if (metadata) {
    Object.assign(payload, metadata)
  }

  return payload
}

function writeLog(level: LogLevel, scope: string, message: string, payload?: Record<string, unknown>): void {
  const prefix = `[${scope}] ${message}`
  if (payload && Object.keys(payload).length > 0) {
    console[level](prefix, payload)
    return
  }
  console[level](prefix)
}

export function logMainInfo(scope: string, message: string, metadata?: LogMetadata): void {
  writeLog('info', scope, message, metadata)
}

export function logMainWarn(scope: string, message: string, metadata?: LogMetadata): void {
  writeLog('warn', scope, message, metadata)
}

export function logMainError(scope: string, message: string, error: unknown, metadata?: LogMetadata): void {
  writeLog('error', scope, message, formatLogPayload(error, metadata))
}
