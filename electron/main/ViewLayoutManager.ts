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
    sidebarWidth: 0,
    sidebarOpen: false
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

  getContentBounds(): Rectangle {
    const { width, height, headerHeight, sidebarWidth, sidebarOpen } = this.metrics;
    const effectiveSidebarWidth = sidebarOpen ? sidebarWidth : 0;
    
    // Assuming sidebar is on the right as per "Right-side AI agent chat panel" goal
    // If sidebar is on the left, x would be effectiveSidebarWidth
    
    return {
      x: 0,
      y: headerHeight,
      width: width - effectiveSidebarWidth,
      height: height - headerHeight
    };
  }
  
  applyToView(view: WebContentsView) {
    const bounds = this.getContentBounds()
    view.setBounds(bounds)
  }
}