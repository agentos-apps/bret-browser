import { Menu, MenuItemConstructorOptions } from 'electron'
import type { ManagerContext } from '../types'

/**
 * 创建应用菜单（始终提供编辑菜单；开发模式附加 DevTools 菜单）
 */
export function createDevToolsMenu(context: ManagerContext): Menu {
  const template: MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin'
      ? [
          {
            role: 'appMenu' as const,
          },
        ]
      : []),
    {
      role: 'editMenu',
    },
    ...(process.env.VITE_DEV_SERVER_URL
      ? [
          {
            label: '开发者工具',
            submenu: [
              {
                label: 'Host View DevTools',
                accelerator: 'CommandOrControl+Alt+1',
                click: () => {
                  context.win?.webContents.openDevTools({ mode: 'detach' })
                },
              },
              {
                label: 'Top View DevTools',
                accelerator: 'CommandOrControl+Alt+2',
                click: () => {
                  context.shellViewManager?.openTopDevTools()
                },
              },
              {
                label: 'Side View DevTools',
                accelerator: 'CommandOrControl+Alt+3',
                click: () => {
                  context.shellViewManager?.openSideDevTools()
                },
              },
              {
                label: 'Overlay View DevTools',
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
            role: 'windowMenu' as const,
          },
        ]
      : []),
  ]

  return Menu.buildFromTemplate(template)
}
