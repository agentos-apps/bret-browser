import type { MenuItemConstructorOptions, WebContents } from 'electron'
import type { ManagerContext } from '../types'

const BROWSER_SHORTCUTS_BOUND = Symbol('bret:browser-shortcuts:bound')

type BindableWebContents = WebContents & {
  [BROWSER_SHORTCUTS_BOUND]?: boolean
}

export type BrowserShortcutActionContext = {
  createTab: () => void
  closeActiveTab: () => void
  toggleActiveTabBookmark: () => void
  showFindInPage: () => void
  focusOmnibox: () => void
  goBackActiveTab: () => void
  goForwardActiveTab: () => void
  reloadActiveTab: () => void
  forceReloadActiveTab: () => void
  switchToLastTab: () => void
  switchToTabByIndex: (index: number) => void
}

type MenuLanguage = 'en' | 'zh-CN'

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
        if (process.platform !== 'darwin') return
        event.preventDefault()
        context.reloadActiveTab()
        return
      }
      if (input.shift && key === 'r' && process.platform === 'darwin') {
        event.preventDefault()
        context.forceReloadActiveTab()
        return
      }
      if (!input.shift && key === 'f') {
        event.preventDefault()
        context.showFindInPage()
        return
      }
      if (!input.shift && key === 'd') {
        event.preventDefault()
        context.toggleActiveTabBookmark()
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

    if (!primaryModifierPressed && !input.alt && key === 'f5') {
      event.preventDefault()
      if (input.shift) {
        context.forceReloadActiveTab()
      } else {
        context.reloadActiveTab()
      }
      return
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
    toggleActiveTabBookmark: () => {
      const activeTab = context.tabManager?.getActiveTab()
      if (!activeTab?.url || activeTab.url.startsWith('bret://') || /\/new-tab\.html(?:$|[?#])/i.test(activeTab.url)) return
      context.tabManager?.toggleBookmark({
        title: activeTab.title || activeTab.url,
        url: activeTab.url,
        favicon: activeTab.favicon,
        sourceTabId: activeTab.id,
      })
    },
    showFindInPage: () => {
      context.tabManager?.showFindInPage()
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
    forceReloadActiveTab: () => {
      const activeTabId = context.tabManager?.getActiveTabId()
      if (typeof activeTabId === 'number') {
        context.tabManager?.reloadIgnoringCache(activeTabId)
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

export function createBrowserMenu(context: ManagerContext, language: MenuLanguage = 'zh-CN'): MenuItemConstructorOptions {
  const actions = createBrowserShortcutActionContext(context)
  const copy = language === 'en'
    ? {
        menu: 'Shortcuts',
        focusOmnibox: 'Focus Address Bar',
        findInPage: 'Find In Page',
        toggleBookmark: 'Add or Remove Bookmark',
        reload: 'Reload',
        forceReload: 'Force Reload',
        back: 'Back',
        forward: 'Forward',
        newTab: 'New Tab',
        closeTab: 'Close Current Tab',
      }
    : {
        menu: '快捷键',
        focusOmnibox: '聚焦地址栏',
        findInPage: '在页面中查找',
        toggleBookmark: '添加或取消收藏',
        reload: '刷新',
        forceReload: '强制刷新',
        back: '后退',
        forward: '前进',
        newTab: '新建标签页',
        closeTab: '关闭当前标签页',
      }
  return {
    label: copy.menu,
    submenu: [
      {
        label: copy.focusOmnibox,
        accelerator: 'CommandOrControl+L',
        click: () => actions.focusOmnibox(),
      },
      {
        label: copy.findInPage,
        accelerator: 'CommandOrControl+F',
        click: () => actions.showFindInPage(),
      },
      {
        label: copy.toggleBookmark,
        accelerator: 'CommandOrControl+D',
        click: () => actions.toggleActiveTabBookmark(),
      },
      {
        label: copy.reload,
        accelerator: process.platform === 'darwin' ? 'Command+R' : 'F5',
        click: () => actions.reloadActiveTab(),
      },
      {
        label: copy.forceReload,
        accelerator: process.platform === 'darwin' ? 'Command+Shift+R' : 'Shift+F5',
        click: () => actions.forceReloadActiveTab(),
      },
      { type: 'separator' },
      {
        label: copy.back,
        accelerator: process.platform === 'darwin' ? 'Command+[' : 'Alt+Left',
        click: () => actions.goBackActiveTab(),
      },
      {
        label: copy.forward,
        accelerator: process.platform === 'darwin' ? 'Command+]' : 'Alt+Right',
        click: () => actions.goForwardActiveTab(),
      },
      { type: 'separator' },
      {
        label: copy.newTab,
        accelerator: 'CommandOrControl+T',
        click: () => actions.createTab(),
      },
      {
        label: copy.closeTab,
        accelerator: 'CommandOrControl+W',
        click: () => actions.closeActiveTab(),
      },
    ],
  }
}
