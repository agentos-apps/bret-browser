import { Menu, MenuItemConstructorOptions } from 'electron'
import type { ManagerContext } from '../types'

/**
 * 创建开发者工具菜单
 * 仅在开发模式下使用
 */
export function createDevToolsMenu(context: ManagerContext): Menu {
  const template: MenuItemConstructorOptions[] = [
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
    },
  ]

  return Menu.buildFromTemplate(template)
}
