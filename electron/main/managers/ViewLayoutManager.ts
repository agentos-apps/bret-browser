import { BrowserWindow, WebContentsView, Rectangle } from 'electron'

export interface LayoutMetrics {
  width: number;       // Window width
  height: number;      // Window height
  headerHeight: number; // Height of the top bar (tabs + address bar)
  sidebarWidth: number;
  sidebarOpen: boolean;
  chromeHidden: boolean;
}

export class ViewLayoutManager {
  private static readonly HIDDEN_SHELL_OFFSET = 10000
  private window: BrowserWindow
  private metrics: LayoutMetrics = {
    width: 800,
    height: 600,
    headerHeight: 105,
    sidebarWidth: 620,
    sidebarOpen: false,
    chromeHidden: false,
  }

  constructor(window: BrowserWindow) {
    this.window = window
    
    // Initialize metrics from window size
    const [w, h] = window.getContentSize()
    this.metrics.width = w
    this.metrics.height = h
  }

  updateMetrics(newMetrics: Partial<LayoutMetrics>) {
    this.metrics = { ...this.metrics, ...newMetrics }
    // Note: We don't automatically apply layout here because we might need to apply it to a specific view
    // or the caller might want to batch updates.
  }

  getMetrics() {
    return { ...this.metrics }
  }

  getContentBounds(): Rectangle {
    const { width, height, headerHeight, sidebarWidth, sidebarOpen, chromeHidden } = this.metrics;
    const effectiveHeaderHeight = chromeHidden ? 0 : headerHeight;
    const effectiveSidebarWidth = chromeHidden ? 0 : (sidebarOpen ? sidebarWidth : 0);
    const contentWidth = Math.max(0, width - effectiveSidebarWidth);
    const contentHeight = Math.max(0, height - effectiveHeaderHeight);
    
    // Assuming sidebar is on the right as per "Right-side AI agent chat panel" goal
    // If sidebar is on the left, x would be effectiveSidebarWidth
    
    return {
      x: 0,
      y: effectiveHeaderHeight,
      width: contentWidth,
      height: contentHeight
    };
  }

  getTopBounds(): Rectangle {
    const { width, headerHeight, chromeHidden } = this.metrics;
    return {
      x: 0,
      y: chromeHidden ? -ViewLayoutManager.HIDDEN_SHELL_OFFSET : 0,
      width,
      height: headerHeight,
    };
  }

  getSideBounds(): Rectangle {
    const { width, height, sidebarWidth, sidebarOpen, headerHeight, chromeHidden } = this.metrics;
    const effectiveHeaderHeight = chromeHidden ? 0 : headerHeight;
    const effectiveSidebarWidth = chromeHidden ? 0 : (sidebarOpen ? sidebarWidth : 0);
    const clampedWidth = Math.max(0, Math.min(width, effectiveSidebarWidth));
    return {
      x: Math.max(0, width - clampedWidth),
      y: chromeHidden ? -ViewLayoutManager.HIDDEN_SHELL_OFFSET : effectiveHeaderHeight,
      width: clampedWidth,
      height: Math.max(0, height - effectiveHeaderHeight),
    };
  }

  getOverlayBounds(): Rectangle {
    const { width, height } = this.metrics;
    return {
      x: 0,
      y: 0,
      width,
      height,
    };
  }

  applyToPageView(view: WebContentsView) {
    view.setBounds(this.getContentBounds())
  }

  applyToTopView(view: WebContentsView) {
    view.setBounds(this.getTopBounds())
  }

  applyToSideView(view: WebContentsView) {
    view.setBounds(this.getSideBounds())
  }

  applyToOverlayView(view: WebContentsView) {
    view.setBounds(this.getOverlayBounds())
  }

  refreshWindowSize() {
    const [width, height] = this.window.getContentSize()
    this.metrics.width = width
    this.metrics.height = height
  }
}
