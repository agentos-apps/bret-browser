import type { MenuItemConstructorOptions, WebContents } from 'electron'
import type { ManagerContext } from '../types'

const BROWSER_SHORTCUTS_BOUND = Symbol('bret:browser-shortcuts:bound')

type BindableWebContents = WebContents & {
  [BROWSER_SHORTCUTS_BOUND]?: boolean
}

export type BrowserShortcutActionContext = {
  createTab: () => void
  closeActiveTab: () => void
  focusOmnibox: () => void
  goBackActiveTab: () => void
  goForwardActiveTab: () => void
  reloadActiveTab: () => void
  switchToLastTab: () => void
  switchToTabByIndex: (index: number) => void
}

function isPrimaryModifierPressed(input: Electron.Input) {
  return process.platform === 'darwin' ? input.meta : input.control
}

function isMacPrimaryBracketShortcut(input: Electron.Input) {
  return process.platform === 'darwin' && input.meta && !input.alt
}

function isAltArrowShortcut(input: Electron.Input) {
  return process.platform !== 'darwin' && input.alt && !input.shift && !isPrimaryModifierPressed(input)
}

export function bindBrowserShortcuts(webContents: WebContents, context: BrowserShortcutActionContext) {
  const target = webContents as BindableWebContents
  if (target[BROWSER_SHORTCUTS_BOUND]) return
  target[BROWSER_SHORTCUTS_BOUND] = true

  webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return

    const key = input.key.toLowerCase()
    const primaryModifierPressed = isPrimaryModifierPressed(input)

    if (primaryModifierPressed && !input.alt) {
      if (!input.shift && key === 'l') {
        event.preventDefault()
        context.focusOmnibox()
        return
      }
      if (!input.shift && key === 'r') {
        event.preventDefault()
        context.reloadActiveTab()
        return
      }
      if (!input.shift && key === 't') {
        event.preventDefault()
        context.createTab()
        return
      }
      if (!input.shift && key === 'w') {
        event.preventDefault()
        context.closeActiveTab()
        return
      }
      if (!input.shift && /^[1-8]$/.test(key)) {
        event.preventDefault()
        context.switchToTabByIndex(Number(key) - 1)
        return
      }
      if (!input.shift && key === '9') {
        event.preventDefault()
        context.switchToLastTab()
        return
      }
    }

    if (isAltArrowShortcut(input) && key === 'arrowleft') {
      event.preventDefault()
      context.goBackActiveTab()
      return
    }
    if (isAltArrowShortcut(input) && key === 'arrowright') {
      event.preventDefault()
      context.goForwardActiveTab()
      return
    }
    if (isMacPrimaryBracketShortcut(input) && key === '[') {
      event.preventDefault()
      context.goBackActiveTab()
      return
    }
    if (isMacPrimaryBracketShortcut(input) && key === ']') {
      event.preventDefault()
      context.goForwardActiveTab()
    }
  })
}

export function createBrowserShortcutActionContext(context: ManagerContext): BrowserShortcutActionContext {
  return {
    createTab: () => {
      context.tabManager?.createTab()
    },
    closeActiveTab: () => {
      const activeTabId = context.tabManager?.getActiveTabId()
      if (typeof activeTabId === 'number') {
        context.tabManager?.closeTab(activeTabId)
      }
    },
    focusOmnibox: () => {
      context.shellViewManager?.focusOmnibox()
    },
    goBackActiveTab: () => {
      const activeTabId = context.tabManager?.getActiveTabId()
      if (typeof activeTabId === 'number') {
        context.tabManager?.goBack(activeTabId)
      }
    },
    goForwardActiveTab: () => {
      const activeTabId = context.tabManager?.getActiveTabId()
      if (typeof activeTabId === 'number') {
        context.tabManager?.goForward(activeTabId)
      }
    },
    reloadActiveTab: () => {
      const activeTabId = context.tabManager?.getActiveTabId()
      if (typeof activeTabId === 'number') {
        context.tabManager?.reload(activeTabId)
      }
    },
    switchToLastTab: () => {
      const tabs = context.tabManager?.listTabs() ?? []
      if (!tabs.length) return
      context.tabManager?.setActiveTab(tabs[tabs.length - 1].id)
    },
    switchToTabByIndex: (index: number) => {
      if (!Number.isInteger(index) || index < 0) return
      const tabs = context.tabManager?.listTabs() ?? []
      const target = tabs[index]
      if (!target) return
      context.tabManager?.setActiveTab(target.id)
    },
  }
}

export function createBrowserMenu(context: ManagerContext): MenuItemConstructorOptions {
  const actions = createBrowserShortcutActionContext(context)
  return {
    label: '快捷键',
    submenu: [
      {
        label: '聚焦地址栏',
        accelerator: 'CommandOrControl+L',
        click: () => actions.focusOmnibox(),
      },
      {
        label: '刷新',
        accelerator: 'CommandOrControl+R',
        click: () => actions.reloadActiveTab(),
      },
      { type: 'separator' },
      {
        label: '后退',
        accelerator: process.platform === 'darwin' ? 'Command+[' : 'Alt+Left',
        click: () => actions.goBackActiveTab(),
      },
      {
        label: '前进',
        accelerator: process.platform === 'darwin' ? 'Command+]' : 'Alt+Right',
        click: () => actions.goForwardActiveTab(),
      },
      { type: 'separator' },
      {
        label: '新建标签页',
        accelerator: 'CommandOrControl+T',
        click: () => actions.createTab(),
      },
      {
        label: '关闭当前标签页',
        accelerator: 'CommandOrControl+W',
        click: () => actions.closeActiveTab(),
      },
    ],
  }
}
