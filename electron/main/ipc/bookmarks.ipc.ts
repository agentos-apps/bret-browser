import { ipcMain } from 'electron'
import type { ManagerContext } from '../types'

export function registerBookmarksHandlers(context: ManagerContext) {
  ipcMain.on('shell:bookmarks:sync:request', (event) => {
    event.sender.send('browser:bookmarks:update', context.tabManager?.getBookmarks() ?? [])
  })

  ipcMain.handle('browser:bookmarks:add', (_event, payload) => {
    if (!context.tabManager || !payload?.url) return null
    return context.tabManager.addBookmark(payload)
  })

  ipcMain.handle('browser:bookmarks:add-folder', (_event, payload) => {
    if (!context.tabManager) return null
    return context.tabManager.addBookmarkFolder(payload ?? {})
  })

  ipcMain.handle('browser:bookmarks:update', (_event, id, patch) => {
    if (!context.tabManager || !id) return null
    return context.tabManager.updateBookmark(id, patch ?? {})
  })

  ipcMain.handle('browser:bookmarks:move', (_event, id, target) => {
    if (!context.tabManager || !id) return null
    return context.tabManager.moveBookmark(id, target ?? {})
  })

  ipcMain.handle('browser:bookmarks:delete', (_event, id) => {
    if (!context.tabManager || !id) return false
    return context.tabManager.deleteBookmark(id)
  })

  ipcMain.handle('browser:bookmarks:toggle', (_event, payload) => {
    if (!context.tabManager || !payload?.url) return { bookmarked: false, item: null }
    return context.tabManager.toggleBookmark(payload)
  })
}
