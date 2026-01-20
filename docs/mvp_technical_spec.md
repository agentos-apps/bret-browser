# MVP Technical Specification

This document defines the technical implementation details for the MVP phase, deriving from `docs/architecture.md`.

## 1. Main Process Architecture

### 1.1 Directory Structure
```
electron/
  main/
    managers/
      app-window.ts      # Wraps BrowserWindow
      tab-manager.ts     # Manages Tab list & WebContentsViews
      view-layout.ts     # Calculates bounds for views
    ipc/
      handlers.ts        # IPC handler definitions
    index.ts             # Entry point
```

### 1.2 Class Definitions (TypeScript)

#### `ViewLayoutManager`
Responsible for the "physics" of where views go.
```typescript
interface LayoutMetrics {
  width: number;       // Window width
  height: number;      // Window height
  toolbarHeight: number;
  sidebarWidth: number;
  sidebarOpen: boolean;
}

class ViewLayoutManager {
  private metrics: LayoutMetrics;

  updateMetrics(newMetrics: Partial<LayoutMetrics>) {
    this.metrics = { ...this.metrics, ...newMetrics };
  }

  // Returns the rect where the Active Tab should be
  getContentBounds(): Electron.Rectangle {
    const { width, height, toolbarHeight, sidebarWidth, sidebarOpen } = this.metrics;
    const effectiveSidebarWidth = sidebarOpen ? sidebarWidth : 0;
    
    return {
      x: 0,
      y: toolbarHeight,
      width: width - effectiveSidebarWidth,
      height: height - toolbarHeight
    };
  }
}
```

#### `TabManager`
Responsible for the "content" and lifecycle.
```typescript
import { WebContentsView, BaseWindow } from 'electron';

interface Tab {
  id: number;
  view: WebContentsView;
  title: string;
  url: string;
}

class TabManager {
  private tabs: Map<number, Tab> = new Map();
  private activeTabId: number | null = null;
  private window: BaseWindow;
  private layoutManager: ViewLayoutManager;

  constructor(window: BaseWindow, layout: ViewLayoutManager) { ... }

  createTab(url: string = 'about:blank') {
    const view = new WebContentsView({
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true
      }
    });
    // Add view to window but maybe don't show it yet
    this.window.contentView.addChildView(view);
    // ... logic to track tab
  }

  setActiveTab(id: number) {
    // Hide current
    // Show new
    // Update bounds immediately
    this.layoutManager.updateViewBounds(this.tabs.get(id).view);
  }

  // Called when Window resizes or Sidebar resizes
  refreshLayout() {
    const activeTab = this.getActiveTab();
    if (activeTab) {
      const bounds = this.layoutManager.getContentBounds();
      activeTab.view.setBounds(bounds);
    }
  }
}
```

## 2. IPC Protocol

### 2.1 Renderer -> Main (Action)
*   `shell:layout:update`
    *   Payload: `{ sidebarWidth: number, toolbarHeight: number }`
    *   Action: Main updates `ViewLayoutManager` -> Calls `TabManager.refreshLayout()`.
*   `shell:tabs:create`
    *   Action: `TabManager.createTab()`.
*   `shell:tabs:switch`
    *   Payload: `{ tabId: number }`

### 2.2 Main -> Renderer (Event)
*   `shell:tabs:created` -> `{ id, title, url }`
*   `shell:tabs:updated` -> `{ id, change: { title: '...' } }`

## 3. Agent Execution Protocol (Draft)

Standardized interface for the "External Orchestrator" to drive the browser.

```typescript
// electron/main/executor/index.ts

class AgentExecutor {
  async execute(command: AgentCommand) {
    const tab = tabManager.getActiveTab();
    switch (command.action) {
      case 'navigate':
        await tab.view.webContents.loadURL(command.params.url);
        break;
      case 'click':
        // Safe DOM execution
        await tab.view.webContents.executeJavaScript(
          `document.querySelector("${command.params.selector}").click()`
        );
        break;
      case 'read':
        return await tab.view.webContents.executeJavaScript(
          `document.body.innerText`
        );
    }
  }
}
```

## 4. Implementation Steps (MVP)

1.  **Skeleton**: Clean up `electron/main/index.ts`.
2.  **Layout Logic**: Implement `ViewLayoutManager` & `TabManager`.
3.  **IPC Bridge**: Set up `preload/index.ts` to expose these layout controls.
4.  **UI Integration**: In React, hook up the Sidebar resize handle to send IPC messages.
