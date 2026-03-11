import { ipcMain } from 'electron'
import type { ManagerContext } from '../types'

export function registerBackendHandlers(context: ManagerContext) {
  ipcMain.handle('backend:get-config', async () => {
    return context.backendProcessManager?.getConfig() || {
      baseUrl: process.env.BRET_BROWSER_BACKEND_URL || 'http://127.0.0.1:8080',
      managed: false,
      pid: null,
    }
  })
}
