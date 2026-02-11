import { BrowserWindow, WebContentsView, Rectangle } from 'electron'

export interface LayoutMetrics {
  width: number;       // Window width
  height: number;      // Window height
  headerHeight: number; // Height of the top bar (tabs + address bar)
  sidebarWidth: number;
  sidebarOpen: boolean;
}

export class ViewLayoutManager {
  private window: BrowserWindow
  private metrics: LayoutMetrics = {
    width: 800,
    height: 600,
    headerHeight: 80, // Default approximation
    sidebarWidth: 620,
    sidebarOpen: true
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
    const { width, height, headerHeight, sidebarWidth, sidebarOpen } = this.metrics;
    const effectiveSidebarWidth = sidebarOpen ? sidebarWidth : 0;
    const contentWidth = Math.max(0, width - effectiveSidebarWidth);
    const contentHeight = Math.max(0, height - headerHeight);
    
    // Assuming sidebar is on the right as per "Right-side AI agent chat panel" goal
    // If sidebar is on the left, x would be effectiveSidebarWidth
    
    return {
      x: 0,
      y: headerHeight,
      width: contentWidth,
      height: contentHeight
    };
  }

  getTopBounds(): Rectangle {
    const { width, headerHeight } = this.metrics;
    return {
      x: 0,
      y: 0,
      width,
      height: headerHeight,
    };
  }

  getSideBounds(): Rectangle {
    const { width, height, sidebarWidth, sidebarOpen, headerHeight } = this.metrics;
    const effectiveSidebarWidth = sidebarOpen ? sidebarWidth : 0;
    const clampedWidth = Math.max(0, Math.min(width, effectiveSidebarWidth));
    return {
      x: Math.max(0, width - clampedWidth),
      y: headerHeight,
      width: clampedWidth,
      height: Math.max(0, height - headerHeight),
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
