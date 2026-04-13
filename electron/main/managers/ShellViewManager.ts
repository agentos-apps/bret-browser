import * as electron from 'electron'
import { BrowserWindow, Rectangle, WebContentsView } from 'electron'
import { ViewLayoutManager } from './ViewLayoutManager'
import { bindStandardEditShortcuts } from '../shortcuts/editShortcuts'
import { bindBrowserShortcuts, type BrowserShortcutActionContext } from '../shortcuts/browserShortcuts'

type ShellViewKind = 'top' | 'side' | 'overlay'

type ViewUrlResolver = (view: ShellViewKind | 'host') => string

type ViewOptions = {
  transparent?: boolean
}

type ChromeTransitionCoverPayload = {
  visible: boolean
  height: number
  color: string
}

export class ShellViewManager {
  private window: BrowserWindow
  private layoutManager: ViewLayoutManager
  private preload: string
  private resolveUrl: ViewUrlResolver
  private topView: WebContentsView | null = null
  private sideView: WebContentsView | null = null
  private overlayView: WebContentsView | null = null
  private overlayBounds: Rectangle | null = null
  private overlayInteractive = false
  private chromeTransitionCover: ChromeTransitionCoverPayload | null = null
  private browserShortcutActions: BrowserShortcutActionContext | null = null

  constructor(
    window: BrowserWindow,
    layoutManager: ViewLayoutManager,
    preload: string,
    resolveUrl: ViewUrlResolver,
  ) {
    this.window = window
    this.layoutManager = layoutManager
    this.preload = preload
    this.resolveUrl = resolveUrl
  }

  setBrowserShortcutActions(actions: BrowserShortcutActionContext) {
    this.browserShortcutActions = actions
  }

  private canMutateWindowContentView() {
    return !(typeof this.window.isDestroyed === 'function' && this.window.isDestroyed()) && !!this.window.contentView
  }

  async initialize(): Promise<void> {
    this.sideView = this.createView('side')
    this.topView = this.createView('top')
    this.overlayView = this.createView('overlay', { transparent: true })

    if (this.canMutateWindowContentView()) {
      this.window.contentView.addChildView(this.sideView)
      this.window.contentView.addChildView(this.topView)
      this.window.contentView.addChildView(this.overlayView)
    }

    this.layoutManager.applyToSideView(this.sideView)
    this.layoutManager.applyToTopView(this.topView)
    this.setOverlayBounds(null)

    // 等待关键 views 加载完成（topView 和 sideView）
    // overlayView 是透明的，不影响视觉，不需要等待
    await Promise.all([
      new Promise<void>((resolve) => {
        if (this.topView) {
          this.topView.webContents.once('did-finish-load', () => resolve())
        } else {
          resolve()
        }
      }),
      new Promise<void>((resolve) => {
        if (this.sideView) {
          this.sideView.webContents.once('did-finish-load', () => resolve())
        } else {
          resolve()
        }
      }),
    ])
  }

  private createView(kind: ShellViewKind, options: ViewOptions = {}) {
    const view = new WebContentsView({
      webPreferences: {
        preload: this.preload,
        nodeIntegration: false,
        contextIsolation: true,
      },
    })

    const shouldUseDarkColors = 'nativeTheme' in electron
      ? Boolean((electron as typeof electron & { nativeTheme?: { shouldUseDarkColors?: boolean } }).nativeTheme?.shouldUseDarkColors)
      : false
    const backgroundColor = options.transparent
      ? '#00000000'
      : (shouldUseDarkColors ? '#1a1a1a' : '#f3f5f8')
    this.setViewBackgroundColor(view, backgroundColor)

    view.webContents.loadURL(this.resolveUrl(kind))
    bindStandardEditShortcuts(view.webContents)
    if (this.browserShortcutActions) {
      bindBrowserShortcuts(view.webContents, this.browserShortcutActions)
    }

    return view
  }

  refreshLayout() {
    if (this.topView) this.layoutManager.applyToTopView(this.topView)
    if (this.sideView) this.layoutManager.applyToSideView(this.sideView)
    this.applyOverlayBounds()
  }

  setOverlayBounds(bounds: Rectangle | null) {
    this.overlayBounds = bounds
    this.applyOverlayBounds()
  }

  private applyOverlayBounds() {
    if (!this.overlayView) return
    const bounds = this.chromeTransitionCover
      ? {
          x: 0,
          y: 0,
          width: this.layoutManager.getOverlayBounds().width,
          height: this.chromeTransitionCover.height,
        }
      : (this.overlayBounds ?? { x: 0, y: 0, width: 0, height: 0 })
    this.overlayView.setBounds(bounds)
    this.applyOverlayInteractivity()
  }

  setOverlayInteractive(interactive: boolean) {
    this.overlayInteractive = interactive
    this.applyOverlayInteractivity()
  }

  private applyOverlayInteractivity() {
    if (!this.overlayView) return
    const shouldCaptureInput = this.overlayInteractive && !this.chromeTransitionCover
    const ignore = !shouldCaptureInput
    if (typeof (this.overlayView as any).setIgnoreMouseEvents === 'function') {
      ;(this.overlayView as any).setIgnoreMouseEvents(ignore, { forward: true })
      return
    }
    if (typeof (this.overlayView.webContents as any).setIgnoreMouseEvents === 'function') {
      ;(this.overlayView.webContents as any).setIgnoreMouseEvents(ignore, { forward: true })
    }
  }

  setChromeTransitionCover(cover: ChromeTransitionCoverPayload | null) {
    this.chromeTransitionCover = cover
    if (this.overlayView) {
      this.setViewBackgroundColor(this.overlayView, cover?.color ?? '#00000000')
    }
    this.overlayView?.webContents.send('overlay:chrome-cover:set', cover ?? { visible: false, height: 0, color: '#00000000' })
    this.applyOverlayBounds()
  }

  private setViewBackgroundColor(view: WebContentsView, color: string) {
    if (typeof (view as any).setBackgroundColor === 'function') {
      ;(view as any).setBackgroundColor(color)
      return
    }
    if (typeof (view.webContents as any).setBackgroundColor === 'function') {
      ;(view.webContents as any).setBackgroundColor(color)
    }
  }

  sendToOverlay(channel: string, payload?: any) {
    this.overlayView?.webContents.send(channel, payload)
  }

  sendToTop(channel: string, payload?: any) {
    this.topView?.webContents.send(channel, payload)
  }

  sendToSide(channel: string, payload?: any) {
    this.sideView?.webContents.send(channel, payload)
  }

  focusTopView() {
    this.topView?.webContents.focus()
  }

  focusOmnibox() {
    this.focusTopView()
    this.topView?.webContents.send('omnibox:focus')
  }

  broadcast(channel: string, payload?: any) {
    this.topView?.webContents.send(channel, payload)
    this.sideView?.webContents.send(channel, payload)
    this.overlayView?.webContents.send(channel, payload)
  }

  /**
   * 销毁所有 Shell 视图
   * 用于退出浏览器模式时清理资源
   */
  destroy() {
    // 从窗口中移除所有视图
    if (this.topView) {
      if (this.canMutateWindowContentView()) {
        this.window.contentView.removeChildView(this.topView)
      }
      this.topView = null
    }
    
    if (this.sideView) {
      if (this.canMutateWindowContentView()) {
        this.window.contentView.removeChildView(this.sideView)
      }
      this.sideView = null
    }
    
    if (this.overlayView) {
      if (this.canMutateWindowContentView()) {
        this.window.contentView.removeChildView(this.overlayView)
      }
      this.overlayView = null
    }
    
    // 清理 overlayBounds
    this.overlayBounds = null
  }

  /**
   * 打开 Top View 的开发者工具
   */
  openTopDevTools() {
    if (this.topView) {
      this.topView.webContents.openDevTools({ mode: 'detach' })
    }
  }

  /**
   * 打开 Side View 的开发者工具
   */
  openSideDevTools() {
    if (this.sideView) {
      this.sideView.webContents.openDevTools({ mode: 'detach' })
    }
  }

  /**
   * 打开 Overlay View 的开发者工具
   */
  openOverlayDevTools() {
    if (this.overlayView) {
      this.overlayView.webContents.openDevTools({ mode: 'detach' })
    }
  }
}
