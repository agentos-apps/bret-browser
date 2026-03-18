import { app, BrowserWindow } from 'electron'
import { logMainError } from '../utils/logger'

const DEV_RESTART_MESSAGE = 'bret-browser:dev-restart'

type LifecycleHandlers = {
  createWindow: () => Promise<void>
  clearWindowReference: () => void
  focusWindow: () => void
  cleanup: () => Promise<void>
}

export function registerAppLifecycleHandlers(handlers: LifecycleHandlers): void {
  if (import.meta.env.DEV) {
    process.on('message', (message) => {
      if (message === DEV_RESTART_MESSAGE) {
        app.quit()
      }
    })
  }

  process.on('uncaughtException', (error) => {
    logMainError('Lifecycle', '主进程未捕获异常', error)
  })

  process.on('unhandledRejection', (reason) => {
    logMainError('Lifecycle', '主进程未处理 Promise 拒绝', reason)
  })

  app.on('before-quit', () => {
    void handlers.cleanup().catch((error) => {
      logMainError('Lifecycle', '主进程退出清理失败', error)
    })
  })

  app.on('window-all-closed', () => {
    void handlers.cleanup()
      .catch((error) => {
        logMainError('Lifecycle', '窗口关闭时清理失败', error)
      })
      .finally(() => {
        handlers.clearWindowReference()
        if (process.platform !== 'darwin') {
          app.quit()
        }
      })
  })

  app.on('second-instance', () => {
    handlers.focusWindow()
  })

  app.on('activate', () => {
    const allWindows = BrowserWindow.getAllWindows()
    if (allWindows.length) {
      allWindows[0].focus()
      return
    }

    void handlers.createWindow().catch((error) => {
      logMainError('Lifecycle', '重新创建主窗口失败', error)
    })
  })
}
