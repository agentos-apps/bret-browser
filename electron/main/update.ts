import { app, ipcMain } from 'electron'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import type {
  ProgressInfo,
  UpdateDownloadedEvent,
  UpdateInfo,
} from 'electron-updater'

export function update(win: Electron.BrowserWindow) {
  const autoUpdater = loadAutoUpdater()
  if (!autoUpdater) {
    registerDisabledUpdateHandlers()
    return
  }

  // When set to false, the update download will be triggered through the API
  autoUpdater.autoDownload = false
  autoUpdater.disableWebInstaller = false
  autoUpdater.allowDowngrade = false

  // start check
  autoUpdater.on('checking-for-update', function () { })
  // update available
  autoUpdater.on('update-available', (arg: UpdateInfo) => {
    win.webContents.send('update-can-available', { update: true, version: app.getVersion(), newVersion: arg?.version })
  })
  // update not available
  autoUpdater.on('update-not-available', (arg: UpdateInfo) => {
    win.webContents.send('update-can-available', { update: false, version: app.getVersion(), newVersion: arg?.version })
  })

  // Checking for updates
  ipcMain.handle('check-update', async () => {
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

  // Start downloading and feedback on progress
  ipcMain.handle('start-download', (event: Electron.IpcMainInvokeEvent) => {
    startDownload(
      autoUpdater,
      (error, progressInfo) => {
        if (error) {
          // feedback download error message
          event.sender.send('update-error', { message: error.message, error })
        } else {
          // feedback update progress message
          event.sender.send('download-progress', progressInfo)
        }
      },
      () => {
        // feedback update downloaded message
        event.sender.send('update-downloaded')
      }
    )
  })

  // Install now
  ipcMain.handle('quit-and-install', () => {
    autoUpdater.quitAndInstall(false, true)
  })
}

function loadAutoUpdater() {
  try {
    const { autoUpdater } = createRequire(import.meta.url)('electron-updater')
    return autoUpdater
  } catch (error) {
    console.warn('[update] 自动更新模块加载失败，已禁用自动更新。', error)
    return null
  }
}

function registerDisabledUpdateHandlers() {
  ipcMain.handle('check-update', async () => {
    return {
      message: '自动更新当前不可用',
      disabled: true,
    }
  })

  ipcMain.handle('start-download', async () => {
    return {
      message: '自动更新当前不可用',
      disabled: true,
    }
  })

  ipcMain.handle('quit-and-install', async () => {
    return {
      message: '自动更新当前不可用',
      disabled: true,
    }
  })
}

function hasAppUpdateConfig() {
  return fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))
}

function startDownload(
  autoUpdater: {
    on: (event: string, listener: (...args: any[]) => void) => void
    downloadUpdate: () => void
  },
  callback: (error: Error | null, info: ProgressInfo | null) => void,
  complete: (event: UpdateDownloadedEvent) => void,
) {
  autoUpdater.on('download-progress', (info: ProgressInfo) => callback(null, info))
  autoUpdater.on('error', (error: Error) => callback(error, null))
  autoUpdater.on('update-downloaded', complete)
  autoUpdater.downloadUpdate()
}
