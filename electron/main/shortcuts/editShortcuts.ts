import type { WebContents } from 'electron'

const EDIT_SHORTCUTS_BOUND = Symbol('bret:edit-shortcuts:bound')

type BindableWebContents = WebContents & {
  [EDIT_SHORTCUTS_BOUND]?: boolean
}

/**
 * 为 WebContents 提供稳定的编辑快捷键支持（全选/复制/粘贴/剪切/撤销/重做）。
 * 适配多 WebContentsView 架构，避免依赖菜单聚焦链路。
 */
export function bindStandardEditShortcuts(webContents: WebContents) {
  const target = webContents as BindableWebContents
  if (target[EDIT_SHORTCUTS_BOUND]) return
  target[EDIT_SHORTCUTS_BOUND] = true

  webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return

    const modifierPressed = process.platform === 'darwin' ? input.meta : input.control
    if (!modifierPressed || input.alt) return

    const key = input.key.toLowerCase()

    if (!input.shift && key === 'a') {
      event.preventDefault()
      webContents.selectAll()
      return
    }
    if (!input.shift && key === 'c') {
      event.preventDefault()
      webContents.copy()
      return
    }
    if (!input.shift && key === 'v') {
      event.preventDefault()
      webContents.paste()
      return
    }
    if (!input.shift && key === 'x') {
      event.preventDefault()
      webContents.cut()
      return
    }
    if (!input.shift && key === 'z') {
      event.preventDefault()
      webContents.undo()
      return
    }
    if ((input.shift && key === 'z') || (!input.shift && key === 'y')) {
      event.preventDefault()
      webContents.redo()
    }
  })
}
