/// <reference types="vite/client" />

import type { ToolCallInput } from './type/ai-chat';
import type { BookmarkItem, Tab } from './components/Browser/types';
import type { AppMenuPayload, BookmarkOverlayPayload, DownloadsOverlayPayload, FindInPageOverlayPayload, OmniboxEditMenuPayload, SiteInfoOverlayPayload } from './components/Browser/omniboxTypes';
import type { BrowserSettings } from '../shared/contracts/browserSettings';
import type { DocumentConverterToolOption } from '../shared/contracts/documentConverterTool';
import type { AgentSidebarResumeIntent } from '../shared/agentPageContext';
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

type AgentHistoryMessage = {
  sessionId: string
  originalTaskId: string
  taskId: string
  parentTaskId?: string
  role: string
  to: string
  type: string
  content: unknown
  reasoningContent?: string
  completions?: {
    model?: string
    usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number; contextUsageRatio?: number }
  }
  createTime: string
}

type AgentHistorySummary = {
  originalTaskId: string
  sessionId: string
  userMessage: AgentHistoryMessage | null
  finalMessage: AgentHistoryMessage | null
  status: string
  error: string | null
  createdAt: string | null
  completedAt: string | null
  durationMs: number | null
  usage: { promptTokens: number; completionTokens: number; totalTokens: number; contextUsageRatio?: number } | null
  processMessageCount: number
}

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
    onAgentSidebarResume: (listener: (payload: AgentSidebarResumeIntent) => void) => () => void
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
    listDocumentConverterTools: () => Promise<DocumentConverterToolOption[]>
  }
  __BRET_SETTINGS__?: BrowserSettings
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
    openUrlInNewTab: (url: string, options?: { openSidebar?: boolean }) => void
    createSession: (options?: { surface?: 'sidebar' | 'fullpage' }) => Promise<{
      id: string
      title: string
      surface: 'sidebar' | 'fullpage'
      siteKey?: string
      lastPageUrl?: string
      favicon?: string
      contextUpdatedAt?: number
      createdAt: number
      updatedAt: number
    } | null>
    listSessions: () => Promise<Array<{
      id: string
      title: string
      surface: 'sidebar' | 'fullpage'
      siteKey?: string
      lastPageUrl?: string
      favicon?: string
      contextUpdatedAt?: number
      createdAt: number
      updatedAt: number
    }>>
    getSession: (sessionId: string) => Promise<{
      id: string
      title: string
      surface: 'sidebar' | 'fullpage'
      siteKey?: string
      lastPageUrl?: string
      favicon?: string
      contextUpdatedAt?: number
      createdAt: number
      updatedAt: number
    } | null>
    resolveActiveSiteSession: () => Promise<{
      id: string
      title: string
      surface: 'sidebar' | 'fullpage'
      siteKey?: string
      lastPageUrl?: string
      favicon?: string
      contextUpdatedAt?: number
      createdAt: number
      updatedAt: number
    } | null>
    resolveSessionForTab: (tabId: number) => Promise<{
      id: string
      title: string
      surface: 'sidebar' | 'fullpage'
      siteKey?: string
      lastPageUrl?: string
      favicon?: string
      boundTabId?: number
      contextUpdatedAt?: number
      createdAt: number
      updatedAt: number
    } | null>
    bindSessionToActiveSite: (sessionId: string) => Promise<{
      id: string
      title: string
      surface: 'sidebar' | 'fullpage'
      siteKey?: string
      lastPageUrl?: string
      favicon?: string
      contextUpdatedAt?: number
      createdAt: number
      updatedAt: number
    } | null>
    bindSessionTab: (payload: { sessionId: string; tabId: number }) => Promise<{
      id: string
      title: string
      surface: 'sidebar' | 'fullpage'
      siteKey?: string
      lastPageUrl?: string
      favicon?: string
      boundTabId?: number
      contextUpdatedAt?: number
      createdAt: number
      updatedAt: number
    } | null>
    getHistorySummary: (payload: {
      sessionId: string
      page?: number
      pageSize?: number
    }) => Promise<AgentHistorySummary[]>
    getHistoryProcess: (payload: {
      sessionId: string
      originalTaskId: string
      page?: number
      pageSize?: number
    }) => Promise<AgentHistoryMessage[]>
    listModels: () => Promise<Array<{
      id: string
      name: string
      alias: string
      description?: string
      isRemote?: boolean
      isCustom?: boolean
      source?: 'local' | 'platform' | 'custom' | 'app'
      appBundleId?: string
      appName?: string
      billingType?: 'free' | 'in plan' | 'pay as you go' | 'benefit card'
      cardName?: string
      planNameZh?: string
      planNameEn?: string
      contextWindowSize?: number
      isVisionLanguage: boolean
      supportsTextInference: boolean
    }>>
    renameSession: (payload: {
      sessionId: string
      title: string
    }) => Promise<{
      id: string
      title: string
      surface: 'sidebar' | 'fullpage'
      siteKey?: string
      lastPageUrl?: string
      favicon?: string
      contextUpdatedAt?: number
      createdAt: number
      updatedAt: number
    } | null>
    deleteSession: (sessionId: string) => Promise<boolean>
    resumeSessionInSidebar: (payload: {
      sessionId: string
      message: string
      modelId?: string
      attachments?: AgentSidebarResumeIntent['attachments']
    }) => Promise<{ ok: boolean; intentId?: string; tabId?: number; error?: string }>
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
    }) => Promise<{ runId: string; sessionId: string }>
    stopRun: (runId?: string) => Promise<{ ok: boolean; stopped: boolean; runId: string | null }>
    getRunSnapshot: (runId: string) => Promise<{
      runId: string
      sessionId: string
      status: 'running' | 'done' | 'error' | 'aborted'
      assistantText: string
      reasoningText: string
      error?: string
      finishedAt?: number
    } | null>
    onStreamEvent: (listener: (payload: {
      runId: string
      chunk: {
        type: 'message' | 'reasoning' | 'agent_result' | 'tool_call' | 'task_status' | 'done' | 'error' | 'usage'
        content?: string
        mode?: 'append' | 'replace'
        error?: string
        sessionId?: string
        taskId?: string
        parentTaskId?: string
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
    onTakeScreenshotPrompt: (listener: (payload: { requestId: string; dataUrl: string }) => void) => () => void
    takeScreenshotPromptRespond: (payload: {
      requestId: string
      result: { choice: 'skip' | 'copy' | 'save' | 'cancel'; detail?: string; savedPath?: string }
    }) => Promise<{ ok: boolean }>
    takeScreenshotCopyToClipboard: (dataUrl: string) => Promise<{ ok: boolean; error?: string }>
    takeScreenshotSaveAsFile: (dataUrl: string) => Promise<{ canceled: boolean; path?: string; error?: string }>
  }
}
}

export {}
