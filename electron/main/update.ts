import { app, ipcMain } from 'electron'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import type {
  ProgressInfo,
  UpdateDownloadedEvent,
  UpdateInfo,
} from 'electron-updater'

type UpdateResult = {
  message: string
  disabled: true
}

type AutoUpdaterLike = {
  autoDownload: boolean
  disableWebInstaller: boolean
  allowDowngrade: boolean
  on: (event: string, listener: (...args: any[]) => void) => void
  once: (event: string, listener: (...args: any[]) => void) => void
  removeListener: (event: string, listener: (...args: any[]) => void) => void
  checkForUpdatesAndNotify: () => Promise<unknown>
  downloadUpdate: () => void
  quitAndInstall: (isSilent?: boolean, isForceRunAfter?: boolean) => void
}

let updateWindow: Electron.BrowserWindow | null = null
let registeredAutoUpdater: AutoUpdaterLike | null | undefined
let updaterEventsBound = false
let updateHandlersRegistered = false

export function update(win: Electron.BrowserWindow) {
  updateWindow = win
  const autoUpdater = getAutoUpdater()

  if (autoUpdater) {
    configureAutoUpdater(autoUpdater)
    bindAutoUpdaterEvents(autoUpdater)
  }

  registerUpdateHandlers(autoUpdater)
}

function getAutoUpdater(): AutoUpdaterLike | null {
  if (registeredAutoUpdater !== undefined) {
    return registeredAutoUpdater
  }

  registeredAutoUpdater = loadAutoUpdater()
  return registeredAutoUpdater
}

function loadAutoUpdater(): AutoUpdaterLike | null {
  try {
    const { autoUpdater } = createRequire(import.meta.url)('electron-updater')
    return autoUpdater
  } catch (error) {
    console.warn('[update] 自动更新模块加载失败，已禁用自动更新。', error)
    return null
  }
}

function configureAutoUpdater(autoUpdater: AutoUpdaterLike) {
  autoUpdater.autoDownload = false
  autoUpdater.disableWebInstaller = false
  autoUpdater.allowDowngrade = false
}

function bindAutoUpdaterEvents(autoUpdater: AutoUpdaterLike) {
  if (updaterEventsBound) {
    return
  }

  updaterEventsBound = true

  autoUpdater.on('checking-for-update', function () { })
  autoUpdater.on('update-available', (arg: UpdateInfo) => {
    sendToUpdateWindow('update-can-available', {
      update: true,
      version: app.getVersion(),
      newVersion: arg?.version,
    })
  })
  autoUpdater.on('update-not-available', (arg: UpdateInfo) => {
    sendToUpdateWindow('update-can-available', {
      update: false,
      version: app.getVersion(),
      newVersion: arg?.version,
    })
  })
}

function registerUpdateHandlers(autoUpdater: AutoUpdaterLike | null) {
  if (updateHandlersRegistered) {
    return
  }

  updateHandlersRegistered = true

  ipcMain.handle('check-update', async () => {
    if (!autoUpdater) {
      return disabledUpdateResult()
    }

    if (!app.isPackaged) {
      const error = new Error('The update feature is only available after the package.')
      return { message: error.message, error }
    }

    if (!hasAppUpdateConfig()) {
      return {
        message: '自动更新未配置发布源',
        disabled: true,
      }
    }

    try {
      return await autoUpdater.checkForUpdatesAndNotify()
    } catch (error) {
      return { message: '自动更新检查失败', error }
    }
  })

  ipcMain.handle('start-download', async (event: Electron.IpcMainInvokeEvent) => {
    if (!autoUpdater) {
      return disabledUpdateResult()
    }

    startDownload(
      autoUpdater,
      (error, progressInfo) => {
        if (error) {
          event.sender.send('update-error', { message: error.message, error })
        } else {
          event.sender.send('download-progress', progressInfo)
        }
      },
      () => {
        event.sender.send('update-downloaded')
      }
    )

    return { started: true }
  })

  ipcMain.handle('quit-and-install', async () => {
    if (!autoUpdater) {
      return disabledUpdateResult()
    }

    autoUpdater.quitAndInstall(false, true)
    return { started: true }
  })
}

function disabledUpdateResult(): UpdateResult {
  return {
    message: '自动更新当前不可用',
    disabled: true,
  }
}

function hasAppUpdateConfig() {
  return fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))
}

function startDownload(
  autoUpdater: AutoUpdaterLike,
  callback: (error: Error | null, info: ProgressInfo | null) => void,
  complete: (event: UpdateDownloadedEvent) => void,
) {
  const handleProgress = (info: ProgressInfo) => callback(null, info)
  const handleError = (error: Error) => {
    cleanup()
    callback(error, null)
  }
  const handleDownloaded = (event: UpdateDownloadedEvent) => {
    cleanup()
    complete(event)
  }
  const cleanup = () => {
    autoUpdater.removeListener('download-progress', handleProgress)
    autoUpdater.removeListener('error', handleError)
    autoUpdater.removeListener('update-downloaded', handleDownloaded)
  }

  autoUpdater.on('download-progress', handleProgress)
  autoUpdater.once('error', handleError)
  autoUpdater.once('update-downloaded', handleDownloaded)
  autoUpdater.downloadUpdate()
}

function sendToUpdateWindow(channel: string, payload: unknown) {
  const win = updateWindow
  if (!win) {
    return
  }

  const isDestroyed = typeof win.isDestroyed === 'function' ? win.isDestroyed() : false
  if (isDestroyed) {
    return
  }

  win.webContents.send(channel, payload)
}
