/// <reference types="vite/client" />

import type { ToolCallInput } from './type/ai-chat';
import type { Tab } from './components/Browser/types';
import type { ScriptRunOverlaySnapshot } from './components/Browser/ScriptRunOverlayPanel';

type OverlayRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type OmniboxSuggestionKind = 'url' | 'search' | 'tab' | 'history';

type OmniboxSuggestion = {
  id: string;
  kind: OmniboxSuggestionKind;
  url: string;
  label: string;
  meta?: string;
  score: number;
  lastVisited?: number;
};

type OmniboxOverlayPayload = {
  rect: OverlayRect;
  suggestions: OmniboxSuggestion[];
  selectedIndex: number;
};

type UserMenuPayload = {
  rect: OverlayRect;
  user: {
    id: string;
    username: string;
  };
};

type OverlayRecordingStateSnapshot = {
  activeTabUrl: string;
  browserStatus: {
    is_running?: boolean;
    engine?: string;
  };
  recordingStatus: {
    is_recording?: boolean;
    in_page_stopped?: boolean;
    actions?: Array<Record<string, unknown>>;
    downloaded_files?: Array<Record<string, unknown>>;
    start_url?: string;
  };
  modeState: {
    extractMode: boolean;
    extractType: 'text' | 'html' | 'attribute';
    aiExtractMode: boolean;
    aiFormFillMode: boolean;
    currentActionText: string;
    currentActionTimestamp: number;
  };
};

type RecordingStopResult = {
  ok: boolean;
  actions: Array<Record<string, unknown>>;
  downloaded_files: Array<Record<string, unknown>>;
  start_url: string;
  error?: string;
};

declare global {
interface Window {
  // expose in the `electron/preload/index.ts`
  shellEventAPI: {
    onSidebarToggle: (listener: () => void) => () => void
    onSidebarSet: (listener: (payload: { open?: boolean }) => void) => () => void
    requestSidebarState: () => void
    onWindowMetrics: (listener: (payload: { width?: number; height?: number }) => void) => () => void
    requestWindowMetrics: () => void
    onOmniboxShow: (listener: (payload: OmniboxOverlayPayload) => void) => () => void
    onOmniboxUpdate: (listener: (payload: OmniboxOverlayPayload) => void) => () => void
    onOmniboxHide: (listener: () => void) => () => void
    onUserMenuShow: (listener: (payload: UserMenuPayload) => void) => () => void
    onUserMenuHide: (listener: () => void) => () => void
    onScriptRunState: (listener: (payload: ScriptRunOverlaySnapshot | null) => void) => () => void
    onRecordingState: (listener: (payload: OverlayRecordingStateSnapshot | null) => void) => () => void
    onTabCreated: (listener: (payload: Tab) => void) => () => void
    onTabUpdated: (listener: (payload: { id: number; change: Partial<Tab> }) => void) => () => void
    onTabActive: (listener: (payload: { id: number }) => void) => () => void
    onTabDestroyed: (listener: (payload: { id: number }) => void) => () => void
    onTabSync: (listener: (payload: { tabs: Tab[]; activeTabId: number | null }) => void) => () => void
    requestTabsSync: () => void
    onNewTabDidFinishLoad: (listener: (payload: { id?: number }) => void) => () => void
    onHistoryUpdate: (listener: (payload: unknown) => void) => () => void
    requestHistorySync: () => void
    onSettingsUpdate: (listener: (payload: { searchEngine?: string }) => void) => () => void
    requestSettingsSync: () => void
    onOmniboxRequestClose: (listener: () => void) => () => void
    onOmniboxSelect: (listener: (payload: { url?: string }) => void) => () => void
  }
  browserAPI: {
    updateLayout: (metrics: { sidebarWidth?: number, sidebarOpen?: boolean, headerHeight?: number }) => void
    createTab: (url?: string) => void
    switchTab: (id: number) => void
    closeTab: (id: number) => void
    windowControl: (action: 'minimize' | 'maximize' | 'close') => void
    updateLayout: (metrics: { headerHeight?: number; sidebarWidth?: number; sidebarOpen?: boolean }) => void
    toggleSidebar: () => void
    focusTopView: () => void
    showOmnibox: (payload: OmniboxOverlayPayload) => void
    hideOmnibox: () => void
    setOverlayInteractive: (interactive: boolean) => void
    setOverlayBounds: (bounds: OverlayRect | null) => void
    requestOmniboxClose: () => void
    selectOmniboxSuggestion: (url: string) => void
    showUserMenu: (payload: UserMenuPayload) => void
    hideUserMenu: () => void
    stopScriptRun: (runId?: string) => Promise<{ ok: boolean; stopped: boolean; runId: string | null }>
    getRecordingStateSnapshot: () => Promise<OverlayRecordingStateSnapshot | null>
    refreshRecordingState: () => void
    navigate: (id: number, url: string) => void
    reload: (id: number) => void
    goBack: (id: number) => void
    goForward: (id: number) => void
  }
  recordingAPI: {
    start: () => Promise<{ ok: boolean; error?: string }>
    stop: () => Promise<RecordingStopResult>
    getState: () => Promise<OverlayRecordingStateSnapshot | null>
    clearState: () => Promise<{ ok: boolean; error?: string }>
    deleteActionAt: (index: number) => Promise<{ ok: boolean; error?: string }>
    previewExecuteJSAt: (index: number) => Promise<{ ok: boolean; error?: string; action?: unknown; result?: unknown }>
    setMode: (payload: {
      extractMode?: boolean
      extractType?: 'text' | 'html' | 'attribute'
      aiExtractMode?: boolean
      aiFormFillMode?: boolean
    }) => Promise<{ ok: boolean; error?: string; modeState?: {
      extractMode: boolean
      extractType: 'text' | 'html' | 'attribute'
      aiExtractMode: boolean
      aiFormFillMode: boolean
      currentActionText: string
      currentActionTimestamp: number
    } }>
  }
  agentAPI: {
    readPage: () => Promise<{
      url: string;
      title: string;
      content: string;
      elements: Array<{
        id: number;
        frameId?: number;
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
      viewport: { width: number; height: number };
      scroll: { x: number; y: number };
      frames: Array<{
        id: number;
        parentId?: number;
        url: string;
        name?: string;
        origin?: string;
        depth: number;
        rect?: { x: number; y: number; width: number; height: number } | null;
        viewport: { width: number; height: number };
        scroll: { x: number; y: number };
        readable: boolean;
      }>;
      pageRevision: number;
      activeModal?: { name: string; bbox: { x: number; y: number; width: number; height: number } } | null;
    } | null>
    executeTool: (toolCall: ToolCallInput) => Promise<{
      success: boolean;
      error?: {
        type:
          | 'validation'
          | 'execution'
          | 'policy'
          | 'budget'
          | 'timeout'
          | 'unknown'
          | 'not_found'
          | 'not_visible'
          | 'blocked'
          | 'stale_id'
          | 'navigation';
        message: string;
        context?: Record<string, unknown>;
      };
      extracted_content?: string;
      attachments?: string[];
      metadata?: Record<string, unknown>;
    }>
    ensureBackendBridge: (token?: string | null) => Promise<boolean>
  }
  authAPI: {
    check: () => Promise<{
      state: 'authenticated' | 'need_login' | 'error'
      user?: { id: string; username: string }
      reason?: string
    }>
    login: (username: string, password: string) => Promise<{
      success: boolean
      error?: string
      user?: { id: string; username: string }
    }>
    register: (username: string, password: string) => Promise<{
      success: boolean
      error?: string
      user?: { id: string; username: string }
    }>
    getToken: () => Promise<string | null>
    logout: () => void
    onStateChanged: (
      callback: (event: any, data: {
        state: 'authenticated' | 'need_login' | 'error' | 'welcome'
        user?: { id: string; username: string }
        reason?: string
      }) => void
    ) => () => void
  }
  backendAPI?: {
    getConfig: () => Promise<{
      baseUrl: string
      managed: boolean
      pid: number | null
    }>
  }
}
}

export {}
