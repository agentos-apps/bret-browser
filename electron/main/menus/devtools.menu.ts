import { Menu, MenuItemConstructorOptions } from 'electron'
import type { ManagerContext } from '../types'
import { createBrowserMenu } from '../shortcuts/browserShortcuts'

/**
 * 创建应用菜单（始终提供编辑菜单；开发模式附加 DevTools 菜单）
 */
export function createDevToolsMenu(context: ManagerContext): Menu {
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
      label: '编辑',
      role: 'editMenu',
    },
    createBrowserMenu(context),
    ...(process.env.VITE_DEV_SERVER_URL
      ? [
          {
            label: '开发者工具',
            submenu: [
              {
                label: 'Host 视图开发者工具',
                accelerator: 'CommandOrControl+Alt+1',
                click: () => {
                  context.win?.webContents.openDevTools({ mode: 'detach' })
                },
              },
              {
                label: '顶部视图开发者工具',
                accelerator: 'CommandOrControl+Alt+2',
                click: () => {
                  context.shellViewManager?.openTopDevTools()
                },
              },
              {
                label: '侧边栏视图开发者工具',
                accelerator: 'CommandOrControl+Alt+3',
                click: () => {
                  context.shellViewManager?.openSideDevTools()
                },
              },
              {
                label: '覆盖层视图开发者工具',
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
            label: '窗口',
            role: 'windowMenu' as const,
          },
        ]
      : []),
  ]

  return Menu.buildFromTemplate(template)
}
