/// <reference types="vite/client" />

interface Window {
  // expose in the `electron/preload/index.ts`
  ipcRenderer: {
    on: (channel: string, listener: (event: any, ...args: any[]) => void) => () => void
    off: (channel: string, ...args: any[]) => void
    send: (channel: string, ...args: any[]) => void
    invoke: (channel: string, ...args: any[]) => Promise<any>
  }
  browserAPI: {
    updateLayout: (metrics: { sidebarWidth?: number, sidebarOpen?: boolean, headerHeight?: number }) => void
    createTab: (url?: string) => void
    switchTab: (id: number) => void
    closeTab: (id: number) => void
    windowControl: (action: 'minimize' | 'maximize' | 'close') => void
    navigate: (id: number, url: string) => void
    reload: (id: number) => void
    goBack: (id: number) => void
    goForward: (id: number) => void
  }
  agentAPI: {
    readPage: () => Promise<{
      url: string;
      title: string;
      content: string;
      elements: Array<{
        id: number;
        tagName: string;
        role: string;
        name: string;
        type?: string;
        value?: string;
        href?: string;
        bbox: { x: number; y: number; width: number; height: number };
        visible: boolean;
        enabled: boolean;
      }>;
      pageRevision: number;
      activeModal?: { name: string; bbox: { x: number; y: number; width: number; height: number } } | null;
    } | null>
    executeAction: (action: { type: 'click' | 'input'; id: number; value?: string }) => Promise<{
      success: boolean;
      error?: { type: 'validation' | 'execution' | 'policy' | 'budget' | 'timeout' | 'unknown'; message: string; context?: Record<string, unknown> };
      extracted_content?: string;
      attachments?: string[];
      metadata?: Record<string, unknown>;
    }>
    executeTool: (toolCall: { name: string; args?: any }) => Promise<{
      success: boolean;
      error?: { type: 'validation' | 'execution' | 'policy' | 'budget' | 'timeout' | 'unknown'; message: string; context?: Record<string, unknown> };
      extracted_content?: string;
      attachments?: string[];
      metadata?: Record<string, unknown>;
    }>
  }
}
