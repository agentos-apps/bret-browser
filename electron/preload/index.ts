import { ipcRenderer, contextBridge } from 'electron'

// --------- Expose some API to the Renderer process ---------
contextBridge.exposeInMainWorld('ipcRenderer', {
  on(...args: Parameters<typeof ipcRenderer.on>) {
    const [channel, listener] = args
    const subscription = (_event: any, ...args: any[]) => listener(_event, ...args)
    ipcRenderer.on(channel, subscription)
    
    // Return a cleanup function
    return () => {
      ipcRenderer.removeListener(channel, subscription)
    }
  },
  off(...args: Parameters<typeof ipcRenderer.off>) {
    const [channel, ...omit] = args
    return ipcRenderer.off(channel, ...omit)
  },
  send(...args: Parameters<typeof ipcRenderer.send>) {
    const [channel, ...omit] = args
    return ipcRenderer.send(channel, ...omit)
  },
  invoke(...args: Parameters<typeof ipcRenderer.invoke>) {
    const [channel, ...omit] = args
    return ipcRenderer.invoke(channel, ...omit)
  },

  // You can add more specific APIs here.
})

contextBridge.exposeInMainWorld('browserAPI', {
  updateLayout: (metrics: any) => ipcRenderer.send('shell:layout:update', metrics),
  createTab: (url?: string) => ipcRenderer.send('shell:tabs:create', url),
  switchTab: (id: number) => ipcRenderer.send('shell:tabs:switch', { id }),
  closeTab: (id: number) => ipcRenderer.send('shell:tabs:close', { id }),
  windowControl: (action: string) => ipcRenderer.send(`window:${action}`),
  toggleSidebar: () => ipcRenderer.send('shell:sidebar:toggle'),
  showTooltip: (payload: any) => ipcRenderer.send('shell:overlay:tooltip:show', payload),
  hideTooltip: () => ipcRenderer.send('shell:overlay:tooltip:hide'),
  showOmnibox: (payload: any) => ipcRenderer.send('shell:overlay:omnibox:show', payload),
  hideOmnibox: () => ipcRenderer.send('shell:overlay:omnibox:hide'),
  setOverlayInteractive: (interactive: boolean) => ipcRenderer.send('shell:overlay:interactive', { interactive }),
  setOverlayBounds: (bounds: any | null) => ipcRenderer.send('shell:overlay:bounds', bounds),
  requestOmniboxClose: () => ipcRenderer.send('shell:omnibox:request-close'),
  selectOmniboxSuggestion: (url: string) => ipcRenderer.send('shell:omnibox:select', { url }),
  showUserMenu: (payload: any) => ipcRenderer.send('shell:overlay:usermenu:show', payload),
  hideUserMenu: () => ipcRenderer.send('shell:overlay:usermenu:hide'),
  
  // Navigation
  navigate: (id: number, url: string) => ipcRenderer.send('shell:navigate', { id, url }),
  reload: (id: number) => ipcRenderer.send('shell:reload', { id }),
  goBack: (id: number) => ipcRenderer.send('shell:goBack', { id }),
  goForward: (id: number) => ipcRenderer.send('shell:goForward', { id }),
})

contextBridge.exposeInMainWorld('agentAPI', {
  readPage: () => ipcRenderer.invoke('agent:read-page'),
  executeTool: (toolCall: any) => ipcRenderer.invoke('agent:tool', toolCall),
  getClientId: () => ipcRenderer.invoke('agent:client-id'),
  ensureBackendBridge: () => ipcRenderer.invoke('agent:ensure-bridge'),
})

contextBridge.exposeInMainWorld('authAPI', {
  check: () => ipcRenderer.invoke('auth:check'),
  login: (username: string, password: string) =>
    ipcRenderer.invoke('auth:login', { username, password }),
  register: (username: string, password: string) =>
    ipcRenderer.invoke('auth:register', { username, password }),
  logout: () => ipcRenderer.send('auth:logout'),
  onStateChanged: (callback: (event: any, data: any) => void) => {
    const subscription = (_event: any, ...args: any[]) => callback(_event, ...args)
    ipcRenderer.on('auth:state-changed', subscription)
    return () => ipcRenderer.removeListener('auth:state-changed', subscription)
  },
})
