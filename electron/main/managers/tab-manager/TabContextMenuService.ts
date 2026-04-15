import { app, BrowserWindow, clipboard, dialog, DownloadItem, Menu, MenuItem, shell } from 'electron'
import path from 'node:path'
import type { Tab } from './types'

type SaveKind = 'image' | 'file'

export class TabContextMenuService {
  private pendingDownloadSavePaths: Map<string, string[]> = new Map()

  constructor(
    private window: BrowserWindow,
    private openInAppTab: (url: string) => void,
  ) {}

  show(tab: Tab, params: Electron.ContextMenuParams) {
    const menu = new Menu()
    const linkUrl = this.normalizeContextUrl(params.linkURL)
    const sourceUrl = this.normalizeContextUrl(params.srcURL)
    const editFlags = params.editFlags
    const hasImageContext = params.mediaType === 'image' || Boolean(params.hasImageContents)

    menu.append(new MenuItem({
      label: '后退',
      enabled: tab.view.webContents.navigationHistory.canGoBack(),
      click: () => tab.view.webContents.navigationHistory.goBack(),
    }))
    menu.append(new MenuItem({
      label: '前进',
      enabled: tab.view.webContents.navigationHistory.canGoForward(),
      click: () => tab.view.webContents.navigationHistory.goForward(),
    }))
    menu.append(new MenuItem({
      label: '重新加载',
      click: () => tab.view.webContents.reload(),
    }))

    if (linkUrl || hasImageContext) {
      menu.append(new MenuItem({ type: 'separator' }))
    }

    if (linkUrl) {
      menu.append(new MenuItem({
        label: '在新标签页打开链接',
        enabled: this.canOpenInNewTab(linkUrl),
        click: () => this.openUrlInNewTab(linkUrl),
      }))
      menu.append(new MenuItem({
        label: '复制链接地址',
        click: () => clipboard.writeText(linkUrl),
      }))
      menu.append(new MenuItem({
        label: '链接另存为...',
        enabled: this.isDownloadableUrl(linkUrl),
        click: () => {
          void this.downloadResourceAs(tab, linkUrl, 'file')
        },
      }))
      menu.append(new MenuItem({
        label: '下载链接目标',
        enabled: this.isDownloadableUrl(linkUrl),
        click: () => this.startDownloadFromTab(tab, linkUrl),
      }))
    }

    if (hasImageContext) {
      if (linkUrl) {
        menu.append(new MenuItem({ type: 'separator' }))
      }
      menu.append(new MenuItem({
        label: '复制图片',
        enabled: Boolean(params.hasImageContents),
        click: () => this.copyImageFromContext(tab, params, sourceUrl),
      }))
      if (sourceUrl) {
        menu.append(new MenuItem({
          label: '在新标签页打开图片',
          enabled: this.canOpenInNewTab(sourceUrl),
          click: () => this.openUrlInNewTab(sourceUrl),
        }))
        menu.append(new MenuItem({
          label: '复制图片地址',
          click: () => clipboard.writeText(sourceUrl),
        }))
        menu.append(new MenuItem({
          label: '图片另存为...',
          enabled: this.isDownloadableUrl(sourceUrl),
          click: () => {
            void this.downloadResourceAs(tab, sourceUrl, 'image')
          },
        }))
      }
    }

    menu.append(new MenuItem({ type: 'separator' }))
    menu.append(new MenuItem({
      label: '剪切',
      enabled: Boolean(editFlags?.canCut),
      click: () => tab.view.webContents.cut(),
    }))
    menu.append(new MenuItem({
      label: '复制',
      enabled: Boolean(editFlags?.canCopy),
      click: () => tab.view.webContents.copy(),
    }))
    menu.append(new MenuItem({
      label: '粘贴',
      enabled: Boolean(editFlags?.canPaste),
      click: () => tab.view.webContents.paste(),
    }))
    menu.append(new MenuItem({
      label: '全选',
      enabled: Boolean(editFlags?.canSelectAll),
      click: () => tab.view.webContents.selectAll(),
    }))

    menu.append(new MenuItem({ type: 'separator' }))
    menu.append(new MenuItem({
      label: '检查元素',
      click: () => tab.view.webContents.inspectElement(params.x, params.y),
    }))

    menu.popup({ window: this.window })
  }

  prepareWillDownload(item: DownloadItem, askBeforeDownload: boolean) {
    const pendingSavePath = this.consumePendingSavePath(item.getURL())
    if (pendingSavePath) {
      item.setSavePath(pendingSavePath)
      return
    }

    if (!askBeforeDownload) return

    item.setSaveDialogOptions({
      title: '保存文件',
      buttonLabel: '保存',
      defaultPath: path.join(app.getPath('downloads'), this.sanitizeFilename(item.getFilename()) || 'download'),
    })
  }

  private normalizeContextUrl(value: string) {
    return typeof value === 'string' ? value.trim() : ''
  }

  private canOpenInNewTab(url: string) {
    if (!url) return false
    return !url.toLowerCase().startsWith('javascript:')
  }

  private openUrlInNewTab(url: string) {
    if (!this.canOpenInNewTab(url)) return
    if (this.isSupportedNavigationUrl(url)) {
      this.openInAppTab(url)
      return
    }
    void shell.openExternal(url).catch(() => {
      // 忽略系统无法处理协议的情况
    })
  }

  private copyImageFromContext(tab: Tab, params: Electron.ContextMenuParams, sourceUrl: string) {
    try {
      tab.view.webContents.copyImageAt(params.x, params.y)
    } catch {
      if (sourceUrl) {
        clipboard.writeText(sourceUrl)
      }
    }
  }

  private async downloadResourceAs(tab: Tab, resourceUrl: string, kind: SaveKind) {
    if (!this.isDownloadableUrl(resourceUrl)) return

    const fileName = this.buildSuggestedFilename(resourceUrl, kind)
    const result = await dialog.showSaveDialog(this.window, {
      title: kind === 'image' ? '图片另存为' : '文件另存为',
      buttonLabel: '保存',
      defaultPath: path.join(app.getPath('downloads'), fileName),
    })
    if (result.canceled || !result.filePath) return

    this.startDownloadFromTab(tab, resourceUrl, result.filePath)
  }

  private startDownloadFromTab(tab: Tab, downloadUrl: string, savePath?: string) {
    if (!this.isDownloadableUrl(downloadUrl)) return

    if (savePath) {
      this.queuePendingSavePath(downloadUrl, savePath)
    }

    try {
      tab.view.webContents.downloadURL(downloadUrl)
    } catch {
      if (savePath) {
        this.removePendingSavePath(downloadUrl, savePath)
      }
    }
  }

  private queuePendingSavePath(downloadUrl: string, savePath: string) {
    const key = this.normalizeContextUrl(downloadUrl)
    if (!key || !savePath) return

    const queue = this.pendingDownloadSavePaths.get(key) ?? []
    queue.push(savePath)
    this.pendingDownloadSavePaths.set(key, queue)
  }

  private consumePendingSavePath(downloadUrl: string) {
    const key = this.normalizeContextUrl(downloadUrl)
    if (!key) return undefined

    const queue = this.pendingDownloadSavePaths.get(key)
    if (!queue || queue.length === 0) return undefined

    const savePath = queue.shift()
    if (!queue.length) {
      this.pendingDownloadSavePaths.delete(key)
    }
    return savePath
  }

  private removePendingSavePath(downloadUrl: string, savePath: string) {
    const key = this.normalizeContextUrl(downloadUrl)
    if (!key) return

    const queue = this.pendingDownloadSavePaths.get(key)
    if (!queue || queue.length === 0) return

    const index = queue.lastIndexOf(savePath)
    if (index >= 0) {
      queue.splice(index, 1)
    }
    if (queue.length === 0) {
      this.pendingDownloadSavePaths.delete(key)
    }
  }

  private isSupportedNavigationUrl(url: string) {
    const lower = url.toLowerCase()
    return (
      lower.startsWith('http:') ||
      lower.startsWith('https:') ||
      lower.startsWith('file:') ||
      lower.startsWith('data:') ||
      lower.startsWith('bret://')
    )
  }

  private isDownloadableUrl(url: string) {
    if (!url) return false
    const lower = url.toLowerCase()
    return lower.startsWith('http://') || lower.startsWith('https://') || lower.startsWith('file://')
  }

  private buildSuggestedFilename(resourceUrl: string, kind: SaveKind) {
    const fallback = kind === 'image' ? 'image' : 'download'
    let filename = fallback

    try {
      const parsed = new URL(resourceUrl)
      const fromPath = path.basename(parsed.pathname)
      if (fromPath) {
        filename = fromPath
      }
    } catch {
      filename = fallback
    }

    let decoded = filename
    try {
      decoded = decodeURIComponent(filename)
    } catch {
      decoded = filename
    }

    const safeName = this.sanitizeFilename(decoded) || fallback
    if (kind === 'image' && !path.extname(safeName)) {
      return `${safeName}.png`
    }
    return safeName
  }

  private sanitizeFilename(name: string) {
    const normalized = name.trim().replace(/[\\/:*?"<>|]/g, '_')
    return normalized.replace(/\s+/g, ' ').trim()
  }
}
