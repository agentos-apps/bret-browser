import { ipcMain } from 'electron'
import type { ManagerContext } from '../types'

export function registerPageHandlers(context: ManagerContext) {
  ipcMain.on('page:fullscreen-change', (event, payload: { fullscreen?: boolean }) => {
    const webContentsId = event.sender.id
    context.tabManager?.setTabHtmlFullscreenByWebContentsId(webContentsId, Boolean(payload?.fullscreen))
    context.shellViewManager?.refreshLayout()
  })
}
