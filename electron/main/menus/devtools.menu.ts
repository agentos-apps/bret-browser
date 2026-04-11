import { app, Menu, MenuItemConstructorOptions } from 'electron'
import type { ManagerContext } from '../types'
import { createBrowserMenu } from '../shortcuts/browserShortcuts'
import type { BrowserLanguage } from '../../../shared/contracts/browserSettings'

type MenuLanguage = 'en' | 'zh-CN'

function resolveMenuLanguage(language?: BrowserLanguage): MenuLanguage {
  if (language === 'en' || language === 'zh-CN') return language
  return app.getLocale().toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
}

/**
 * 创建应用菜单（始终提供编辑菜单；开发模式附加 DevTools 菜单）
 */
export function createDevToolsMenu(context: ManagerContext, language?: BrowserLanguage): Menu {
  const locale = resolveMenuLanguage(language)
  const copy = locale === 'en'
    ? {
        edit: 'Edit',
        devTools: 'Developer Tools',
        hostDevTools: 'Host View DevTools',
        topDevTools: 'Top View DevTools',
        sideDevTools: 'Sidebar View DevTools',
        overlayDevTools: 'Overlay View DevTools',
        window: 'Window',
      }
    : {
        edit: '编辑',
        devTools: '开发者工具',
        hostDevTools: 'Host 视图开发者工具',
        topDevTools: '顶部视图开发者工具',
        sideDevTools: '侧边栏视图开发者工具',
        overlayDevTools: '覆盖层视图开发者工具',
        window: '窗口',
      }
  const template: MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin'
      ? [
          {
            label: 'Bret',
            role: 'appMenu' as const,
          },
        ]
      : []),
    {
      label: copy.edit,
      role: 'editMenu',
    },
    createBrowserMenu(context, locale),
    ...(process.env.VITE_DEV_SERVER_URL
      ? [
          {
            label: copy.devTools,
            submenu: [
              {
                label: copy.hostDevTools,
                accelerator: 'CommandOrControl+Alt+1',
                click: () => {
                  context.win?.webContents.openDevTools({ mode: 'detach' })
                },
              },
              {
                label: copy.topDevTools,
                accelerator: 'CommandOrControl+Alt+2',
                click: () => {
                  context.shellViewManager?.openTopDevTools()
                },
              },
              {
                label: copy.sideDevTools,
                accelerator: 'CommandOrControl+Alt+3',
                click: () => {
                  context.shellViewManager?.openSideDevTools()
                },
              },
              {
                label: copy.overlayDevTools,
                accelerator: 'CommandOrControl+Alt+4',
                click: () => {
                  context.shellViewManager?.openOverlayDevTools()
                },
              },
            ],
          } satisfies MenuItemConstructorOptions,
        ]
      : []),
    ...(process.platform === 'darwin'
      ? [
          {
            label: copy.window,
            role: 'windowMenu' as const,
          },
        ]
      : []),
  ]

  return Menu.buildFromTemplate(template)
}
