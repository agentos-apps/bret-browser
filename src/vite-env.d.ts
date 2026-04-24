/// <reference types="vite/client" />

import type { ToolCallInput } from './type/ai-chat';
import type { BookmarkItem, Tab } from './components/Browser/types';
import type { AppMenuPayload, BookmarkOverlayPayload, DownloadsOverlayPayload, FindInPageOverlayPayload, OmniboxEditMenuPayload, SiteInfoOverlayPayload } from './components/Browser/omniboxTypes';
import type { BrowserSettings } from '../shared/contracts/browserSettings';
import type { Message } from './type/ai-chat';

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

type AgentOSConnectionPayload = {
  status: 'connected' | 'reconnecting' | 'disconnected';
  attempt: number;
  error?: string;
};

type ChromeTransitionCoverPayload = {
  visible: boolean;
  height: number;
  color: string;
};

declare global {
interface Window {
  // expose in the `electron/preload/index.ts`
  platformAPI: {
    platform: 'darwin' | 'win32' | 'linux'
  }
  shellEventAPI: {
    onSidebarToggle: (listener: () => void) => () => void
    onSidebarSet: (listener: (payload: { open?: boolean }) => void) => () => void
    requestSidebarState: () => void
    onWindowMetrics: (listener: (payload: { width?: number; height?: number }) => void) => () => void
    requestWindowMetrics: () => void
    onOmniboxShow: (listener: (payload: OmniboxOverlayPayload) => void) => () => void
    onOmniboxUpdate: (listener: (payload: OmniboxOverlayPayload) => void) => () => void
    onOmniboxHide: (listener: () => void) => () => void
    onOmniboxEditMenuShow: (listener: (payload: OmniboxEditMenuPayload) => void) => () => void
    onOmniboxEditMenuHide: (listener: () => void) => () => void
    onBookmarksMenuShow: (listener: (payload: BookmarkOverlayPayload) => void) => () => void
    onBookmarksMenuHide: (listener: () => void) => () => void
    onAppMenuShow: (listener: (payload: AppMenuPayload) => void) => () => void
    onAppMenuHide: (listener: () => void) => () => void
    onSiteInfoShow: (listener: (payload: SiteInfoOverlayPayload) => void) => () => void
    onSiteInfoHide: (listener: () => void) => () => void
    onDownloadsOverlayShow: (listener: (payload: DownloadsOverlayPayload) => void) => () => void
    onDownloadsOverlayHide: (listener: () => void) => () => void
    onAgentOSConnectionStatus: (listener: (payload: AgentOSConnectionPayload) => void) => () => void
    onFindInPageShow: (listener: (payload: FindInPageOverlayPayload) => void) => () => void
    onFindInPageUpdate: (listener: (payload: FindInPageOverlayPayload) => void) => () => void
    onFindInPageHide: (listener: () => void) => () => void
    onChromeCoverSet: (listener: (payload: ChromeTransitionCoverPayload) => void) => () => void
    onFindInPageRequest: (listener: () => void) => () => void
    onTabCreated: (listener: (payload: Tab) => void) => () => void
    onTabUpdated: (listener: (payload: { id: number; change: Partial<Tab> }) => void) => () => void
    onTabActive: (listener: (payload: { id: number }) => void) => () => void
    onTabDestroyed: (listener: (payload: { id: number }) => void) => () => void
    onTabSync: (listener: (payload: { tabs: Tab[]; activeTabId: number | null }) => void) => () => void
    requestTabsSync: () => void
    onNewTabDidFinishLoad: (listener: (payload: { id?: number }) => void) => () => void
    onHistoryUpdate: (listener: (payload: unknown) => void) => () => void
    requestHistorySync: () => void
    onDownloadStateUpdate: (listener: (payload: { activeCount: number; progress: number | null; latest: { id: string; filename: string; url: string; savePath?: string; state: 'in_progress' | 'paused' | 'completed' | 'cancelled' | 'interrupted'; receivedBytes: number; totalBytes: number; startedAt: number; completedAt?: number; progress: number | null } | null; recent: Array<{ id: string; filename: string; url: string; savePath?: string; state: 'in_progress' | 'paused' | 'completed' | 'cancelled' | 'interrupted'; receivedBytes: number; totalBytes: number; startedAt: number; completedAt?: number; progress: number | null }> }) => void) => () => void
    requestDownloadStateSync: () => void
    onBookmarksUpdate: (listener: (payload: BookmarkItem[]) => void) => () => void
    requestBookmarksSync: () => void
    onBookmarkDragState: (listener: (payload: { phase?: 'start' | 'move' | 'end'; dragging: boolean; id: string | null; x?: number | null; y?: number | null }) => void) => () => void
    onSettingsUpdate: (listener: (payload: BrowserSettings) => void) => () => void
    requestSettingsSync: () => void
    onOmniboxRequestClose: (listener: () => void) => () => void
    onOmniboxSelect: (listener: (payload: { url?: string }) => void) => () => void
    onOmniboxEditAction: (listener: (payload: { action?: 'copy' | 'paste' }) => void) => () => void
    onOmniboxFocus: (listener: () => void) => () => void
  }
  browserAPI: {
    updateLayout: (metrics: { sidebarWidth?: number, sidebarOpen?: boolean, headerHeight?: number }) => void
    createTab: (url?: string) => void
    switchTab: (id: number) => void
    closeTab: (id: number) => void
    windowControl: (action: 'minimize' | 'maximize' | 'close' | 'fullscreen') => void
    updateLayout: (metrics: { headerHeight?: number; sidebarWidth?: number; sidebarOpen?: boolean }) => void
    toggleSidebar: () => void
    focusTopView: () => void
    showOmnibox: (payload: OmniboxOverlayPayload) => void
    hideOmnibox: () => void
    showOmniboxEditMenu: (payload: OmniboxEditMenuPayload) => void
    hideOmniboxEditMenu: () => void
    setOverlayInteractive: (interactive: boolean) => void
    setOverlayBounds: (bounds: OverlayRect | null) => void
    requestOmniboxClose: () => void
    selectOmniboxSuggestion: (url: string) => void
    performOmniboxEditAction: (action: 'copy' | 'paste') => void
    focusOmnibox: () => void
    showBookmarksMenu: (payload: BookmarkOverlayPayload) => void
    hideBookmarksMenu: () => void
    showAppMenu: (payload: AppMenuPayload) => void
    hideAppMenu: () => void
    showSiteInfo: (payload: SiteInfoOverlayPayload) => void
    hideSiteInfo: () => void
    showDownloadsOverlay: (payload: DownloadsOverlayPayload) => void
    hideDownloadsOverlay: () => void
    requestAgentOSConnectionStatus: () => void
    reconnectAgentOS: () => Promise<AgentOSConnectionPayload | null>
    showFindInPage: (payload?: { rect?: OverlayRect }) => void
    hideFindInPage: () => void
    updateFindInPageQuery: (query: string) => void
    findInPageNext: () => void
    findInPagePrevious: () => void
    openDownloadFile: (id: string) => Promise<boolean>
    showDownloadInFolder: (id: string) => Promise<boolean>
    removeDownloadRecord: (id: string) => Promise<boolean>
    navigate: (id: number, url: string) => void
    reload: (id: number) => void
    stopLoading: (id: number) => void
    goBack: (id: number) => void
    goForward: (id: number) => void
    addBookmark: (payload: { title: string; url: string; favicon?: string; folderId?: string | null; sourceTabId?: number | null }) => Promise<BookmarkItem | null>
    addBookmarkFolder: (payload?: { title?: string; folderId?: string | null }) => Promise<BookmarkItem | null>
    updateBookmark: (id: string, patch: { title?: string; url?: string; favicon?: string }) => Promise<BookmarkItem | null>
    moveBookmark: (id: string, target: { folderId?: string | null; index?: number | null }) => Promise<BookmarkItem | null>
    deleteBookmark: (id: string) => Promise<boolean>
    toggleBookmark: (payload: { title: string; url: string; favicon?: string; sourceTabId?: number | null }) => Promise<{ bookmarked: boolean; item: BookmarkItem | null }>
    startBookmarkDrag: (id: string, point?: { x: number; y: number }) => void
    updateBookmarkDrag: (id: string, point: { x: number; y: number }) => void
    endBookmarkDrag: (id?: string, point?: { x: number; y: number }) => void
    updateSettings: (patch: Partial<BrowserSettings>) => Promise<BrowserSettings | null>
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
    openUrlInNewTab: (url: string) => void
    createSession: (options?: { surface?: 'sidebar' | 'fullpage' }) => Promise<{
      id: string
      title: string
      surface: 'sidebar' | 'fullpage'
      backendSessionId?: string
      createdAt: number
      updatedAt: number
      messages: Message[]
    } | null>
    listSessions: () => Promise<Array<{
      id: string
      title: string
      surface: 'sidebar' | 'fullpage'
      backendSessionId?: string
      createdAt: number
      updatedAt: number
      messages: Message[]
    }>>
    getSession: (sessionId: string) => Promise<{
      id: string
      title: string
      surface: 'sidebar' | 'fullpage'
      backendSessionId?: string
      createdAt: number
      updatedAt: number
      messages: Message[]
    } | null>
    prepareSession: (payload: {
      sessionId: string
      surface?: 'sidebar' | 'fullpage'
    }) => Promise<{
      session: {
        id: string
        title: string
        surface: 'sidebar' | 'fullpage'
        backendSessionId?: string
        createdAt: number
        updatedAt: number
        messages: Message[]
      }
      rolledOver: boolean
    } | null>
    listModels: () => Promise<Array<{
      id: string
      name: string
      alias: string
      description?: string
      isRemote?: boolean
      isCustom?: boolean
      contextWindowSize?: number
      isVisionLanguage: boolean
      supportsTextInference: boolean
    }>>
    upsertSession: (snapshot: {
      id: string
      title: string
      surface?: 'sidebar' | 'fullpage'
      backendSessionId?: string
      createdAt: number
      updatedAt: number
      messages: Message[]
    }) => Promise<{
      id: string
      title: string
      surface: 'sidebar' | 'fullpage'
      backendSessionId?: string
      createdAt: number
      updatedAt: number
      messages: Message[]
    } | null>
    deleteSession: (sessionId: string) => Promise<boolean>
    startRun: (payload: {
      sessionId: string
      surface?: 'sidebar' | 'fullpage'
      message: string
      modelId?: string
      attachments?: Array<{
        name?: string
        mimeType?: string
        dataUrl: string
      }>
      contexts?: Array<{
        type?: string
        title?: string
        content?: string
        priority?: number
        ephemeral?: boolean
      }>
    }) => Promise<{ runId: string; sessionId: string; backendSessionId: string; sessionRolledOver: boolean }>
    stopRun: (runId?: string) => Promise<{ ok: boolean; stopped: boolean; runId: string | null }>
    onStreamEvent: (listener: (payload: {
      runId: string
      chunk: {
        type: 'message' | 'reasoning' | 'tool_call' | 'done' | 'error' | 'usage' | 'session_rollover'
        content?: string
        mode?: 'append' | 'replace'
        error?: string
        sessionId?: string
        backendSessionId?: string
        usage?: {
          totalTokens?: number
        }
        activity?: {
          id?: string
          text?: string
          status?: string
        }
        tool_call?: {
          id?: string
          tool_name?: string
          status?: string
          message?: string
          instructions?: string
          arguments?: Record<string, unknown>
          result?: string
        }
      }
    }) => void) => () => void
  }
}
}

export {}
