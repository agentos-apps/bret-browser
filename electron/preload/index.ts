import { ipcRenderer, contextBridge } from 'electron'

const SHELL_VIEW_NAMES = new Set(['host', 'top', 'side', 'overlay'])
const SHELL_ENTRY_PATHS = new Set(['/', '/index.html'])
const DEV_SERVER_ORIGIN = resolveDevServerOrigin(process.env.VITE_DEV_SERVER_URL)

function parseCurrentUrl() {
  try {
    return new URL(window.location.href)
  } catch {
    return null
  }
}

function getFileNameFromUrl(url: URL) {
  const decodedPath = decodeURIComponent(url.pathname || '')
  const segments = decodedPath.split('/')
  return (segments[segments.length - 1] || '').toLowerCase()
}

function resolveDevServerOrigin(rawUrl?: string) {
  if (!rawUrl) return null
  try {
    return new URL(rawUrl).origin.toLowerCase()
  } catch {
    return null
  }
}

function normalizePathname(pathname: string) {
  const trimmed = pathname.toLowerCase().replace(/\/+$/, '')
  return trimmed || '/'
}

function isShellViewPage(url: URL) {
  const view = (url.searchParams.get('view') || '').toLowerCase()
  if (!SHELL_VIEW_NAMES.has(view)) return false

  if (url.protocol === 'file:') {
    const fileName = getFileNameFromUrl(url)
    if (fileName !== 'index.html') return false

    const decodedPath = decodeURIComponent(url.pathname || '').toLowerCase()
    return decodedPath.includes('/dist/index.html') || decodedPath.includes('.asar/dist/index.html')
  }

  if (url.protocol === 'http:' || url.protocol === 'https:') {
    if (!DEV_SERVER_ORIGIN) return false
    if (url.origin.toLowerCase() !== DEV_SERVER_ORIGIN) return false
    return SHELL_ENTRY_PATHS.has(normalizePathname(url.pathname || '/'))
  }

  return false
}

function isToolsPage(url: URL) {
  if (url.protocol !== 'file:') return false
  return getFileNameFromUrl(url) === 'bret-tools.html'
}

function isSettingsPage(url: URL) {
  if (url.protocol !== 'file:') return false
  return getFileNameFromUrl(url) === 'bret-settings.html'
}

type Cleanup = () => void
type SidebarStatePayload = { open?: boolean }
type WindowMetricsPayload = { width?: number; height?: number }
type TabSyncPayload = { tabs?: unknown[]; activeTabId?: number | null }
type TabUpdatedPayload = { id: number; change: Record<string, unknown> }
type TabIdPayload = { id: number }
type OmniboxSelectPayload = { url?: string }

function onIpcEvent<T>(channel: string, listener: (payload: T) => void): Cleanup {
  const subscription = (_event: Electron.IpcRendererEvent, payload: T) => listener(payload)
  ipcRenderer.on(channel, subscription)
  return () => {
    ipcRenderer.removeListener(channel, subscription)
  }
}

function onIpcSignal(channel: string, listener: () => void): Cleanup {
  const subscription = () => listener()
  ipcRenderer.on(channel, subscription)
  return () => {
    ipcRenderer.removeListener(channel, subscription)
  }
}

const browserBridge = {
  updateLayout: (metrics: any) => ipcRenderer.send('shell:layout:update', metrics),
  createTab: (url?: string) => ipcRenderer.send('shell:tabs:create', url),
  switchTab: (id: number) => ipcRenderer.send('shell:tabs:switch', { id }),
  closeTab: (id: number) => ipcRenderer.send('shell:tabs:close', { id }),
  windowControl: (action: string) => ipcRenderer.send(`window:${action}`),
  toggleSidebar: () => ipcRenderer.send('shell:sidebar:toggle'),
  focusTopView: () => ipcRenderer.send('shell:top:focus'),
  showOmnibox: (payload: any) => ipcRenderer.send('shell:overlay:omnibox:show', payload),
  hideOmnibox: () => ipcRenderer.send('shell:overlay:omnibox:hide'),
  setOverlayInteractive: (interactive: boolean) => ipcRenderer.send('shell:overlay:interactive', { interactive }),
  setOverlayBounds: (bounds: any | null) => ipcRenderer.send('shell:overlay:bounds', bounds),
  requestOmniboxClose: () => ipcRenderer.send('shell:omnibox:request-close'),
  selectOmniboxSuggestion: (url: string) => ipcRenderer.send('shell:omnibox:select', { url }),
  showUserMenu: (payload: any) => ipcRenderer.send('shell:overlay:usermenu:show', payload),
  hideUserMenu: () => ipcRenderer.send('shell:overlay:usermenu:hide'),
  stopScriptRun: (runId?: string) => ipcRenderer.invoke('shell:script-run:stop', { runId }),
  getRecordingStateSnapshot: () => ipcRenderer.invoke('shell:recording:state:snapshot'),
  refreshRecordingState: () => ipcRenderer.send('shell:recording:state:refresh'),
  
  // Navigation
  navigate: (id: number, url: string) => ipcRenderer.send('shell:navigate', { id, url }),
  reload: (id: number) => ipcRenderer.send('shell:reload', { id }),
  goBack: (id: number) => ipcRenderer.send('shell:goBack', { id }),
  goForward: (id: number) => ipcRenderer.send('shell:goForward', { id }),
}

const shellEventBridge = {
  onSidebarToggle: (listener: () => void) => onIpcSignal('sidebar:toggle', listener),
  onSidebarSet: (listener: (payload: SidebarStatePayload) => void) => onIpcEvent('sidebar:set', listener),
  requestSidebarState: () => ipcRenderer.send('shell:sidebar:state:request'),
  onWindowMetrics: (listener: (payload: WindowMetricsPayload) => void) => onIpcEvent('shell:window:metrics', listener),
  requestWindowMetrics: () => ipcRenderer.send('shell:window:metrics:request'),
  onOmniboxShow: (listener: (payload: unknown) => void) => onIpcEvent('overlay:omnibox:show', listener),
  onOmniboxUpdate: (listener: (payload: unknown) => void) => onIpcEvent('overlay:omnibox:update', listener),
  onOmniboxHide: (listener: () => void) => onIpcSignal('overlay:omnibox:hide', listener),
  onUserMenuShow: (listener: (payload: unknown) => void) => onIpcEvent('overlay:usermenu:show', listener),
  onUserMenuHide: (listener: () => void) => onIpcSignal('overlay:usermenu:hide', listener),
  onScriptRunState: (listener: (payload: unknown) => void) => onIpcEvent('overlay:script-run:state', listener),
  onRecordingState: (listener: (payload: unknown) => void) => onIpcEvent('overlay:recording:state', listener),
  onTabCreated: (listener: (payload: unknown) => void) => onIpcEvent('tab:created', listener),
  onTabUpdated: (listener: (payload: TabUpdatedPayload) => void) => onIpcEvent('tab:updated', listener),
  onTabActive: (listener: (payload: TabIdPayload) => void) => onIpcEvent('tab:active', listener),
  onTabDestroyed: (listener: (payload: TabIdPayload) => void) => onIpcEvent('tab:destroyed', listener),
  onTabSync: (listener: (payload: TabSyncPayload) => void) => onIpcEvent('tab:sync', listener),
  requestTabsSync: () => ipcRenderer.send('shell:tabs:sync:request'),
  onNewTabDidFinishLoad: (listener: (payload: TabIdPayload) => void) => onIpcEvent('tab:new-tab:did-finish-load', listener),
  onHistoryUpdate: (listener: (payload: unknown) => void) => onIpcEvent('browser:history:update', listener),
  requestHistorySync: () => ipcRenderer.send('shell:history:sync:request'),
  onSettingsUpdate: (listener: (payload: { searchEngine?: string }) => void) => onIpcEvent('browser:settings:update', listener),
  requestSettingsSync: () => ipcRenderer.send('shell:settings:sync:request'),
  onOmniboxRequestClose: (listener: () => void) => onIpcSignal('omnibox:request-close', listener),
  onOmniboxSelect: (listener: (payload: OmniboxSelectPayload) => void) => onIpcEvent('omnibox:select', listener),
}

const recordingBridge = {
  start: () => ipcRenderer.invoke('shell:recording:start'),
  stop: () => ipcRenderer.invoke('shell:recording:stop'),
  getState: () => ipcRenderer.invoke('shell:recording:state:get'),
  clearState: () => ipcRenderer.invoke('shell:recording:state:clear'),
  deleteActionAt: (index: number) => ipcRenderer.invoke('shell:recording:action:delete', { index }),
  previewExecuteJSAt: (index: number) => ipcRenderer.invoke('shell:recording:action:preview-js', { index }),
  setMode: (payload: {
    extractMode?: boolean
    extractType?: 'text' | 'html' | 'attribute'
    aiExtractMode?: boolean
    aiFormFillMode?: boolean
  }) => ipcRenderer.invoke('shell:recording:mode:set', payload),
}

const agentBridge = {
  readPage: () => ipcRenderer.invoke('agent:read-page'),
  executeTool: (toolCall: any) => ipcRenderer.invoke('agent:tool', toolCall),
  ensureBackendBridge: (token?: string | null) => ipcRenderer.invoke('agent:ensure-bridge', token),
}

const TOOLS_PAGE_ALLOWED_TOOLS = new Set(['browser_script_run'])

const toolsAgentBridge = {
  executeTool: async (toolCall: any) => {
    const toolName = typeof toolCall?.name === 'string' ? toolCall.name : ''
    if (!TOOLS_PAGE_ALLOWED_TOOLS.has(toolName)) {
      return {
        success: false,
        error: {
          type: 'policy',
          message: `bret://tools 仅允许调用: ${Array.from(TOOLS_PAGE_ALLOWED_TOOLS).join(', ')}`,
        },
      }
    }
    return ipcRenderer.invoke('agent:tool', toolCall)
  },
}

const authBridge = {
  check: () => ipcRenderer.invoke('auth:check'),
  login: (username: string, password: string) =>
    ipcRenderer.invoke('auth:login', { username, password }),
  register: (username: string, password: string) =>
    ipcRenderer.invoke('auth:register', { username, password }),
  getToken: () => ipcRenderer.invoke('auth:token'),
  logout: () => ipcRenderer.send('auth:logout'),
  onStateChanged: (callback: (event: any, data: any) => void) => {
    const subscription = (_event: any, data: any) => callback(_event, data)
    ipcRenderer.on('auth:state-changed', subscription)
    return () => ipcRenderer.removeListener('auth:state-changed', subscription)
  },
}

const backendBridge = {
  getConfig: () => ipcRenderer.invoke('backend:get-config'),
}

const currentUrl = parseCurrentUrl()

if (currentUrl && isShellViewPage(currentUrl)) {
  contextBridge.exposeInMainWorld('shellEventAPI', shellEventBridge)
  contextBridge.exposeInMainWorld('browserAPI', browserBridge)
  contextBridge.exposeInMainWorld('recordingAPI', recordingBridge)
  contextBridge.exposeInMainWorld('agentAPI', agentBridge)
  contextBridge.exposeInMainWorld('authAPI', authBridge)
  contextBridge.exposeInMainWorld('backendAPI', backendBridge)
} else if (currentUrl && isToolsPage(currentUrl)) {
  contextBridge.exposeInMainWorld('agentAPI', toolsAgentBridge)
  contextBridge.exposeInMainWorld('authAPI', authBridge)
} else if (currentUrl && isSettingsPage(currentUrl)) {
  contextBridge.exposeInMainWorld('authAPI', authBridge)
}
