import { BrowserWindow, Rectangle, WebContentsView } from 'electron'
import { ViewLayoutManager } from './ViewLayoutManager'

type ShellViewKind = 'top' | 'side' | 'overlay'

type ViewUrlResolver = (view: ShellViewKind | 'host') => string

type ViewOptions = {
  transparent?: boolean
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

  initialize() {
    this.sideView = this.createView('side')
    this.topView = this.createView('top')
    this.overlayView = this.createView('overlay', { transparent: true })

    this.window.contentView.addChildView(this.sideView)
    this.window.contentView.addChildView(this.topView)
    this.window.contentView.addChildView(this.overlayView)

    this.layoutManager.applyToSideView(this.sideView)
    this.layoutManager.applyToTopView(this.topView)
    this.setOverlayBounds(null)
  }

  private createView(kind: ShellViewKind, options: ViewOptions = {}) {
    const view = new WebContentsView({
      webPreferences: {
        preload: this.preload,
        nodeIntegration: false,
        contextIsolation: true,
      },
    })

    if (options.transparent) {
      if (typeof (view as any).setBackgroundColor === 'function') {
        ;(view as any).setBackgroundColor('#00000000')
      } else if (typeof (view.webContents as any).setBackgroundColor === 'function') {
        ;(view.webContents as any).setBackgroundColor('#00000000')
      }
    }

    view.webContents.loadURL(this.resolveUrl(kind))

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
    const bounds = this.overlayBounds ?? { x: 0, y: 0, width: 0, height: 0 }
    this.overlayView.setBounds(bounds)
  }

  setOverlayInteractive(interactive: boolean) {
    if (!this.overlayView) return
    const ignore = !interactive
    if (typeof (this.overlayView as any).setIgnoreMouseEvents === 'function') {
      ;(this.overlayView as any).setIgnoreMouseEvents(ignore, { forward: true })
      return
    }
    if (typeof (this.overlayView.webContents as any).setIgnoreMouseEvents === 'function') {
      ;(this.overlayView.webContents as any).setIgnoreMouseEvents(ignore, { forward: true })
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

  broadcast(channel: string, payload?: any) {
    this.topView?.webContents.send(channel, payload)
    this.sideView?.webContents.send(channel, payload)
    this.overlayView?.webContents.send(channel, payload)
  }
}
