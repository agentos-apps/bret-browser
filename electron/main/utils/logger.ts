import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

type LogLevel = 'info' | 'warn' | 'error'

type LogMetadata = Record<string, unknown> | undefined

const DEBUG_LOG_PATH = path.join(os.tmpdir(), 'bret-agent-debug.log')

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
    appendDebugLog(level, scope, message, payload)
    return
  }
  console[level](prefix)
  appendDebugLog(level, scope, message)
}

function appendDebugLog(level: LogLevel, scope: string, message: string, payload?: Record<string, unknown>): void {
  try {
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      level,
      scope,
      message,
      payload: payload || null,
    })
    fs.appendFileSync(DEBUG_LOG_PATH, `${line}\n`, 'utf8')
  } catch {
    // ignore file logging failures
  }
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

export function getMainDebugLogPath(): string {
  return DEBUG_LOG_PATH
}
