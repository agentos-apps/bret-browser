import { app, BrowserWindow, DownloadItem, WebContentsView, nativeTheme, shell, session } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import tls from 'node:tls'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { ViewLayoutManager } from './ViewLayoutManager'
import { bindStandardEditShortcuts } from '../shortcuts/editShortcuts'
import { bindBrowserShortcuts, type BrowserShortcutActionContext } from '../shortcuts/browserShortcuts'
import { DEFAULT_BROWSER_SETTINGS, INTERNAL_PAGE_FILE_MAP } from './tab-manager/constants'
import { TabContextMenuService } from './tab-manager/TabContextMenuService'
import { NavigationErrorRenderer } from './tab-manager/NavigationErrorRenderer'
import { HistoryDatabase } from './HistoryDatabase'
import { DownloadDatabase } from './DownloadDatabase'
import { PRELOAD_PATH } from '../constants'
import { isAssistantSidebarAvailable } from '../utils/assistantSidebar'
import { sanitizeAgentPageUrl } from '../../../shared/agentPageContext'
import {
  isBookmarksBarMode,
  isBrowserLanguage,
  isBrowserTheme,
  isSearchEngineKey,
  loadSettingsFromDisk,
  parseBooleanParam,
  saveSettingsToDisk,
} from './tab-manager/browserSettings'
import {
  loadBookmarksFromDisk,
  saveBookmarksToDisk,
} from './tab-manager/persistence'
import type {
  BookmarkFolder,
  BookmarkItem,
  BookmarkLink,
  DownloadQueryOptions,
  DownloadQueryResult,
  DownloadUiRecord,
  DownloadUiState,
  BrowserSettings,
  ConsoleMessageEntry,
  DownloadRecord,
  HistoryRecord,
  HistoryQueryOptions,
  HistoryQueryResult,
  InternalPageName,
  NetworkRequestEntry,
  SiteSecurityInfo,
  Tab,
  TabLoadingState,
  TabSecurityLevel,
} from './tab-manager/types'
import {
  BUILTIN_AGENTOS_SHORTCUT_URL,
  normalizeNewTabShortcuts,
} from '../../../shared/contracts/browserSettings'
import {
  INTERNAL_PAGE_AGENT_ICON_FILE_NAME,
  INTERNAL_PAGE_VECTOR_ICON_URLS,
  getInternalPageIconKey,
} from '../../../shared/internalPageIcons'
import { logMainError } from '../utils/logger'

export type { ConsoleMessageEntry, NetworkRequestEntry, Tab } from './tab-manager/types'

type FindInPageState = {
  rect: { x: number; y: number; width: number; height: number } | null
  query: string
  matches: number
  activeMatchOrdinal: number
}

type CertificateErrorState = {
  origin: string
  url: string
  error: string
  fingerprint: string
  token: string
}

type CertificateException = Omit<CertificateErrorState, 'url' | 'token'>

export class TabManager {
  private tabs: Map<number, Tab> = new Map()
  private activeTabId: number | null = null
  private sidebarOpenByTabId: Map<number, boolean> = new Map()
  private activeTabChangedHandler: ((tab: Tab, sidebarOpen: boolean) => void) | null = null
  private window: BrowserWindow
  private layoutManager: ViewLayoutManager
  private publicPath: string
  private nextTabId = 1
  private newTabUrl: string
  private broadcastToUI?: (channel: string, payload?: any) => void
  private consoleLogs: Map<number, ConsoleMessageEntry[]> = new Map()
  private networkLogs: Map<number, NetworkRequestEntry[]> = new Map()
  private webContentsIdToTabId: Map<number, number> = new Map()
  private downloadRecords: DownloadRecord[] = []
  private dismissedDownloadRecordIds: Set<string> = new Set()
  private bookmarkItems: BookmarkItem[] = []
  private nextDownloadRecordId = 1
  private nextBookmarkRecordId = 1
  private networkHooked = false
  private downloadsHooked = false
  private contextMenuService: TabContextMenuService
  private navigationErrorRenderer: NavigationErrorRenderer
  private settingsStoragePath: string
  private historyStoragePath: string
  private bookmarksStoragePath: string
  private downloadsLegacyStoragePath: string
  private faviconCacheDir: string
  private historyDatabase: HistoryDatabase
  private downloadDatabase: DownloadDatabase
  private browserSettings: BrowserSettings
  private readonly maxLogEntries = 200
  private readonly historySyncLimit = 200
  private readonly defaultBookmarkFavicon = '/logo_pure.png'
  private pendingBookmarkFaviconUpdates: Map<number, string> = new Map()
  private browserShortcutActions: BrowserShortcutActionContext | null = null
  private onBrowserSettingsUpdated?: (settings: BrowserSettings) => void
  private findInPageStateByTabId: Map<number, FindInPageState> = new Map()
  private findInPageVisible = false
  private htmlFullscreenTabId: number | null = null
  private pendingCertificateErrorsByTabId: Map<number, CertificateErrorState> = new Map()
  private certificateExceptionsByTabId: Map<number, CertificateException> = new Map()
  private pendingChromeRestoreTimer: ReturnType<typeof setTimeout> | null = null
  private readonly handleNativeThemeUpdated = () => {
    if (this.browserSettings.theme !== 'system') return
    this.broadcastSettingsUpdate()
  }
  private readonly setChromeTransitionCover?: (cover: { visible: boolean; height: number; color: string } | null) => void

  private isViewDestroyed(view: WebContentsView) {
    return view.webContents.isDestroyed()
  }

  constructor(
    window: BrowserWindow,
    layoutManager: ViewLayoutManager,
    publicPath: string,
    broadcastToUI?: (channel: string, payload?: any) => void,
    onBrowserSettingsUpdated?: (settings: BrowserSettings) => void,
    setChromeTransitionCover?: (cover: { visible: boolean; height: number; color: string } | null) => void,
  ) {
    this.window = window
    this.layoutManager = layoutManager
    this.publicPath = publicPath
    this.newTabUrl = this.resolvePublicFileUrl('new-tab.html')
    this.broadcastToUI = broadcastToUI
    this.onBrowserSettingsUpdated = onBrowserSettingsUpdated
    this.setChromeTransitionCover = setChromeTransitionCover
    this.contextMenuService = new TabContextMenuService(this.window, (url) => {
      this.createTab(url)
    })
    this.navigationErrorRenderer = new NavigationErrorRenderer((fileName) => this.resolveAssetFilePath(fileName))
    
    const userDataPath = app.getPath('userData')
    this.settingsStoragePath = path.join(userDataPath, 'browser-settings.json')
    this.historyStoragePath = path.join(userDataPath, 'browser-history.json')
    this.bookmarksStoragePath = path.join(userDataPath, 'browser-bookmarks.json')
    this.downloadsLegacyStoragePath = path.join(userDataPath, 'browser-downloads.json')
    this.faviconCacheDir = path.join(userDataPath, 'favicon-cache')
    this.historyDatabase = new HistoryDatabase(path.join(userDataPath, 'browser-history.db'), this.historyStoragePath)
    this.downloadDatabase = new DownloadDatabase(path.join(userDataPath, 'browser-downloads.db'), this.downloadsLegacyStoragePath)
    fs.mkdirSync(this.faviconCacheDir, { recursive: true })
    
    const loadedSettings = loadSettingsFromDisk(this.settingsStoragePath)
    this.browserSettings = {
      ...loadedSettings,
      newTabShortcuts: normalizeNewTabShortcuts(loadedSettings.newTabShortcuts, DEFAULT_BROWSER_SETTINGS.newTabShortcuts),
    }
    if (JSON.stringify(loadedSettings.newTabShortcuts) !== JSON.stringify(this.browserSettings.newTabShortcuts)) {
      saveSettingsToDisk(this.settingsStoragePath, this.browserSettings)
    }
    this.bookmarkItems = loadBookmarksFromDisk(this.bookmarksStoragePath)
    this.downloadRecords = this.downloadDatabase.listAll()
    
    this.nextBookmarkRecordId = this.deriveNextBookmarkId(this.bookmarkItems)
    this.nextDownloadRecordId = this.deriveNextId(this.downloadRecords, 'download')
    this.applyNativeThemeSource()
    this.applyWindowBackgroundColor()
    nativeTheme.on('updated', this.handleNativeThemeUpdated)
    
    this.ensureDownloadTracking()
    this.sendToUI('browser:downloads:state-update', this.getDownloadUiState())
    this.sendToUI('browser:history:update', this.getHistoryRecords())
    this.sendToUI('browser:bookmarks:update', this.getBookmarks())
    this.sendToUI('browser:settings:update', this.getBrowserSettings())
    void this.migratePersistedBookmarkFavicons()
    void this.migratePersistedNewTabFavicons()
  }

  private deriveNextId(records: Array<{ id: string }>, prefix: string): number {
    if (!records.length) return 1
    const ids = records.map(r => {
      const parts = r.id.split(`${prefix}-`)
      return parts.length > 1 ? parseInt(parts[1], 10) : 0
    }).filter(id => !isNaN(id))
    return ids.length ? Math.max(...ids) + 1 : 1
  }

  private deriveNextBookmarkId(items: BookmarkItem[]): number {
    const ids: number[] = []
    const collect = (nodes: BookmarkItem[]) => {
      nodes.forEach((node) => {
        const parts = node.id.split('bookmark-')
        const value = parts.length > 1 ? parseInt(parts[1], 10) : 0
        if (!Number.isNaN(value)) ids.push(value)
        if (node.type === 'folder') collect(node.children)
      })
    }
    collect(items)
    return ids.length ? Math.max(...ids) + 1 : 1
  }

  private isWindowDestroyed() {
    return typeof this.window.isDestroyed === 'function' && this.window.isDestroyed()
  }

  private canMutateWindowContentView() {
    return !this.isWindowDestroyed() && !!this.window.contentView
  }

  private sendToUI(channel: string, payload?: any) {
    if (this.broadcastToUI) {
      this.broadcastToUI(channel, payload)
    } else {
      if (this.isWindowDestroyed()) return
      this.window.webContents.send(channel, payload)
    }
  }

  private getResolvedBackgroundColor() {
    return this.getResolvedBrowserTheme() === 'dark' ? '#1a1a1a' : '#f8fafc'
  }

  private getSecurityLevelForUrl(url: string): TabSecurityLevel {
    const normalized = String(url || '').trim()
    if (!normalized) return 'unknown'
    if (this.isBretInternalUrl(normalized) || this.isNewTabPageUrl(normalized)) return 'internal'

    try {
      const parsed = new URL(normalized)
      if (parsed.protocol === 'https:') return 'secure'
      if (parsed.protocol === 'http:') return 'insecure'
      return 'internal'
    } catch {
      return 'unknown'
    }
  }

  private getDefaultSecurityInfo(url: string): SiteSecurityInfo {
    const normalized = String(url || '').trim()
    if (!normalized) {
      return {
        state: 'unknown',
        summary: 'Security information is unavailable for this page.',
      }
    }

    if (this.isBretInternalUrl(normalized) || this.isNewTabPageUrl(normalized)) {
      return {
        state: 'internal',
        summary: 'This is a local Bret page and does not use a network connection.',
      }
    }

    try {
      const parsed = new URL(normalized)
      if (parsed.protocol === 'https:') {
        return {
          state: 'neutral',
          summary: 'This page uses HTTPS. Detailed certificate information is not available yet.',
        }
      }
      if (parsed.protocol === 'http:') {
        return {
          state: 'insecure',
          summary: 'Your connection to this site is not secure.',
        }
      }
      if (parsed.protocol === 'file:') {
        return {
          state: 'internal',
          summary: 'This file is loaded from your device and does not use TLS.',
        }
      }
      return {
        state: 'internal',
        summary: `This page uses the ${parsed.protocol.replace(':', '')} protocol and does not expose TLS details.`,
      }
    } catch {
      return {
        state: 'unknown',
        summary: 'Security information is unavailable for this page.',
      }
    }
  }

  private resetTabSecurityInfo(tab: Tab) {
    const exception = this.getCertificateExceptionForUrl(tab.id, tab.url)
    const nextInfo: SiteSecurityInfo = exception
      ? {
          state: 'insecure',
          summary: 'You chose to continue to this site despite its invalid certificate.',
          certificateNetworkError: exception.error,
          mixedContent: 'unknown',
          issues: [{
            title: 'Certificate warning bypassed',
            summary: exception.error,
            severity: 'insecure',
          }],
        }
      : this.getDefaultSecurityInfo(tab.url)
    const changed = JSON.stringify(tab.securityInfo || null) !== JSON.stringify(nextInfo)
    tab.securityInfo = nextInfo
    if (exception) {
      tab.securityLevel = 'insecure'
    }
    if (changed) {
      this.sendToUI('tab:updated', {
        id: tab.id,
        change: {
          securityInfo: nextInfo,
          ...(exception ? { securityLevel: 'insecure' as const } : {}),
        },
      })
    }
  }

  private attachCertificateErrorHandling(tab: Tab) {
    tab.view.webContents.on('certificate-error', (event, url, error, certificate, callback, isMainFrame) => {
      const origin = this.resolveHttpOrigin(url)
      const fingerprint = this.resolveCertificateFingerprint(certificate)
      const exception = this.certificateExceptionsByTabId.get(tab.id)

      if (origin && fingerprint && exception?.origin === origin && exception.fingerprint === fingerprint) {
        event.preventDefault()
        callback(true)
        this.resetTabSecurityInfo(tab)
        return
      }

      if (!isMainFrame || !origin || !fingerprint || !this.isOverridableCertificateError(error)) {
        callback(false)
        return
      }

      this.pendingCertificateErrorsByTabId.set(tab.id, {
        origin,
        url,
        error,
        fingerprint,
        token: randomUUID(),
      })
      callback(false)
    })
  }

  private resolveHttpOrigin(url: string) {
    try {
      const parsed = new URL(url)
      return parsed.protocol === 'https:' ? parsed.origin : ''
    } catch {
      return ''
    }
  }

  private resolveCertificateFingerprint(certificate: Electron.Certificate) {
    const fingerprint = certificate?.fingerprint?.trim()
    if (fingerprint) return fingerprint
    const data = certificate?.data?.trim()
    return data ? createHash('sha256').update(data).digest('hex') : ''
  }

  private isOverridableCertificateError(error: string) {
    const normalized = error.replace(/^net::/i, '').toUpperCase()
    return new Set([
      'ERR_CERT_COMMON_NAME_INVALID',
      'ERR_CERT_DATE_INVALID',
      'ERR_CERT_AUTHORITY_INVALID',
      'ERR_CERT_CONTAINS_ERRORS',
      'ERR_CERT_NO_REVOCATION_MECHANISM',
      'ERR_CERT_UNABLE_TO_CHECK_REVOCATION',
      'ERR_CERT_INVALID',
      'ERR_CERT_WEAK_SIGNATURE_ALGORITHM',
      'ERR_CERT_NON_UNIQUE_NAME',
      'ERR_CERT_WEAK_KEY',
      'ERR_CERT_NAME_CONSTRAINT_VIOLATION',
    ]).has(normalized)
  }

  private getCertificateExceptionForUrl(tabId: number, url: string) {
    const exception = this.certificateExceptionsByTabId.get(tabId)
    if (!exception || exception.origin !== this.resolveHttpOrigin(url)) return undefined
    return exception
  }

  private getPendingCertificateErrorForUrl(tabId: number, url: string) {
    const pending = this.pendingCertificateErrorsByTabId.get(tabId)
    if (!pending || pending.origin !== this.resolveHttpOrigin(url)) return undefined
    return pending
  }

  private buildCertificateProceedUrl(tabId: number, token: string) {
    const params = new URLSearchParams({ token })
    return `bret://certificate-error/proceed?${params.toString()}#tab-${tabId}`
  }

  private isCertificateProceedUrl(url: string) {
    try {
      const parsed = new URL(url)
      return parsed.protocol === 'bret:' && parsed.hostname === 'certificate-error' && parsed.pathname === '/proceed'
    } catch {
      return false
    }
  }

  private proceedThroughCertificateError(tab: Tab, actionUrl: string) {
    const pending = this.pendingCertificateErrorsByTabId.get(tab.id)
    if (!pending) return

    let token = ''
    try {
      token = new URL(actionUrl).searchParams.get('token') || ''
    } catch {
      return
    }
    if (!token || token !== pending.token) return

    this.certificateExceptionsByTabId.set(tab.id, {
      origin: pending.origin,
      error: pending.error,
      fingerprint: pending.fingerprint,
    })
    this.pendingCertificateErrorsByTabId.delete(tab.id)
    this.resetTabSecurityInfo(tab)
    tab.view.webContents.loadURL(pending.url)
  }

  private attachSecurityStateTracking(tab: Tab) {
    const debuggerClient = tab.view.webContents.debugger as typeof tab.view.webContents.debugger & {
      attach: (version: string) => void
      isAttached: () => boolean
      sendCommand: (method: string, params?: Record<string, unknown>) => Promise<any>
      on: (event: 'message' | 'detach', listener: (...args: any[]) => void) => void
    }

    try {
      if (!debuggerClient.isAttached()) {
        debuggerClient.attach('1.3')
      }
    } catch {
      this.resetTabSecurityInfo(tab)
      return
    }

    debuggerClient.sendCommand('Security.enable').catch(() => {})

    debuggerClient.on('message', (_event, method: string, params: Record<string, unknown>) => {
      if (method !== 'Security.visibleSecurityStateChanged') return
      const nextInfo = this.normalizeVisibleSecurityState(params)
      tab.securityInfo = nextInfo
      const nextLevel = this.getSecurityLevelForSecurityInfo(tab.url, nextInfo)
      tab.securityLevel = nextLevel
      this.sendToUI('tab:updated', {
        id: tab.id,
        change: {
          securityInfo: nextInfo,
          securityLevel: nextLevel,
        },
      })
    })

    debuggerClient.on('detach', () => {
      this.resetTabSecurityInfo(tab)
    })
  }

  private getSecurityLevelForSecurityInfo(url: string, securityInfo?: SiteSecurityInfo): TabSecurityLevel {
    if (!securityInfo) return this.getSecurityLevelForUrl(url)
    if (securityInfo.state === 'secure') return 'secure'
    if (securityInfo.state === 'insecure') return 'insecure'
    if (securityInfo.state === 'internal') return 'internal'
    return this.getSecurityLevelForUrl(url)
  }

  private normalizeVisibleSecurityState(payload: Record<string, unknown>): SiteSecurityInfo {
    const visibleSecurityState = payload?.visibleSecurityState
    if (!visibleSecurityState || typeof visibleSecurityState !== 'object') {
      return { state: 'unknown', summary: 'Security information is unavailable for this page.' }
    }

    const stateRecord = visibleSecurityState as Record<string, unknown>
    const rawState = typeof stateRecord.securityState === 'string' ? stateRecord.securityState : 'unknown'
    const explanations = Array.isArray(stateRecord.explanations) ? stateRecord.explanations : []
    const certificateState = stateRecord.certificateSecurityState && typeof stateRecord.certificateSecurityState === 'object'
      ? stateRecord.certificateSecurityState as Record<string, unknown>
      : null

    const issues = explanations.flatMap((item) => {
      if (!item || typeof item !== 'object') return []
      const record = item as Record<string, unknown>
      const title = typeof record.summary === 'string' && record.summary.trim()
        ? record.summary.trim()
        : typeof record.description === 'string' && record.description.trim()
          ? record.description.trim()
          : 'Security detail'
      const explanationState = typeof record.securityState === 'string' ? record.securityState : rawState
      return [{
        title,
        summary: typeof record.description === 'string' ? record.description : undefined,
        description: typeof record.recommendations === 'string' ? record.recommendations : undefined,
        severity: this.mapExplanationSeverity(explanationState),
      }]
    })

    const protocol = typeof certificateState?.protocol === 'string' ? certificateState.protocol : undefined
    const cipher = typeof certificateState?.cipher === 'string' ? certificateState.cipher : undefined
    const mixedContent = this.resolveMixedContent(certificateState, explanations)
    const certificateNetworkError = typeof certificateState?.certificateNetworkError === 'string'
      ? certificateState.certificateNetworkError
      : undefined

    return {
      state: this.mapVisibleSecurityState(rawState),
      summary: this.buildSecuritySummary(rawState, mixedContent, certificateNetworkError),
      issuer: typeof certificateState?.issuer === 'string' ? certificateState.issuer : undefined,
      subjectName: typeof certificateState?.subjectName === 'string' ? certificateState.subjectName : undefined,
      validFrom: typeof certificateState?.validFrom === 'number' ? certificateState.validFrom : undefined,
      validTo: typeof certificateState?.validTo === 'number' ? certificateState.validTo : undefined,
      protocol,
      cipher,
      certificateNetworkError,
      mixedContent,
      issues,
    }
  }

  private mapVisibleSecurityState(value: string): SiteSecurityInfo['state'] {
    if (value === 'secure') return 'secure'
    if (value === 'neutral') return 'neutral'
    if (value === 'insecure' || value === 'insecure-broken') return 'insecure'
    if (value === 'info') return 'neutral'
    return 'unknown'
  }

  private mapExplanationSeverity(value: string): NonNullable<SiteSecurityInfo['issues']>[number]['severity'] {
    if (value === 'secure') return 'secure'
    if (value === 'neutral' || value === 'info') return 'info'
    if (value === 'warning') return 'warning'
    return 'insecure'
  }

  private resolveMixedContent(
    certificateState: Record<string, unknown> | null,
    explanations: unknown[],
  ): SiteSecurityInfo['mixedContent'] {
    const mixedContentType = typeof certificateState?.mixedContentType === 'string'
      ? certificateState.mixedContentType
      : explanations.find((item) => typeof item === 'object' && item && typeof (item as Record<string, unknown>).mixedContentType === 'string')
        ? String((explanations.find((item) => typeof item === 'object' && item && typeof (item as Record<string, unknown>).mixedContentType === 'string') as Record<string, unknown>).mixedContentType)
        : ''

    if (mixedContentType === 'blockable') return 'ran'
    if (mixedContentType === 'optionally-blockable') return 'displayed'
    if (mixedContentType === 'none' || !mixedContentType) return 'none'
    return 'unknown'
  }

  private buildSecuritySummary(
    rawState: string,
    mixedContent: SiteSecurityInfo['mixedContent'],
    certificateNetworkError?: string,
  ) {
    if (certificateNetworkError) {
      return 'The certificate for this site has a validation problem.'
    }
    if (mixedContent === 'ran') {
      return 'Parts of this page were loaded insecurely, so the connection is not fully secure.'
    }
    if (mixedContent === 'displayed') {
      return 'This page displays some content over an insecure connection.'
    }
    if (rawState === 'secure') {
      return 'Your connection to this site is secure.'
    }
    if (rawState === 'neutral' || rawState === 'info') {
      return 'This site has limited or incomplete security information.'
    }
    if (rawState === 'insecure' || rawState === 'insecure-broken') {
      return 'Your connection to this site is not secure.'
    }
    return 'Security information is unavailable for this page.'
  }

  private async refreshTabSecurityInfo(tab: Tab) {
    const urlSnapshot = tab.url
    const fallbackInfo = this.getDefaultSecurityInfo(urlSnapshot)

    if (fallbackInfo.state === 'internal' || fallbackInfo.state === 'insecure' || fallbackInfo.state === 'unknown') {
      tab.securityInfo = fallbackInfo
      tab.securityLevel = this.getSecurityLevelForSecurityInfo(tab.url, fallbackInfo)
      this.sendToUI('tab:updated', {
        id: tab.id,
        change: {
          securityInfo: tab.securityInfo,
          securityLevel: tab.securityLevel,
        },
      })
      return
    }

    const tlsInfo = await this.fetchTlsSecurityInfo(urlSnapshot)
    if (!tlsInfo) return
    if (tab.url !== urlSnapshot) return

    tab.securityInfo = tlsInfo
    tab.securityLevel = this.getSecurityLevelForSecurityInfo(tab.url, tlsInfo)
    this.sendToUI('tab:updated', {
      id: tab.id,
      change: {
        securityInfo: tab.securityInfo,
        securityLevel: tab.securityLevel,
      },
    })
  }

  private fetchTlsSecurityInfo(targetUrl: string): Promise<SiteSecurityInfo | null> {
    let parsed: URL
    try {
      parsed = new URL(targetUrl)
    } catch {
      return Promise.resolve(null)
    }

    if (parsed.protocol !== 'https:') {
      return Promise.resolve(this.getDefaultSecurityInfo(targetUrl))
    }

    const hostname = parsed.hostname
    const port = parsed.port ? Number(parsed.port) : 443
    if (!hostname || !Number.isFinite(port) || port <= 0) {
      return Promise.resolve(null)
    }

    return new Promise((resolve) => {
      const socket = tls.connect({
        host: hostname,
        port,
        servername: hostname,
        rejectUnauthorized: false,
      })

      const finalize = (info: SiteSecurityInfo | null) => {
        if (!socket.destroyed) {
          socket.destroy()
        }
        resolve(info)
      }

      socket.setTimeout(5000, () => {
        finalize({
          state: 'unknown',
          summary: 'Security information could not be loaded from the site certificate.',
        })
      })

      socket.once('secureConnect', () => {
        const peer = socket.getPeerCertificate(true) as Record<string, any>
        const issuer = peer?.issuer
        const subject = peer?.subject
        const cipherInfo = socket.getCipher()

        const toTimestamp = (value: unknown) => {
          if (typeof value !== 'string' || !value.trim()) return undefined
          const time = Date.parse(value)
          return Number.isFinite(time) ? time : undefined
        }

        const certificateError = socket.authorizationError
          ? String(socket.authorizationError)
          : undefined
        finalize({
          state: certificateError ? 'insecure' : 'secure',
          summary: certificateError
            ? 'The certificate for this site has a validation problem.'
            : 'Your connection to this site is secure.',
          issuer: issuer?.O || issuer?.CN || undefined,
          subjectName: subject?.CN || undefined,
          validFrom: toTimestamp(peer?.valid_from),
          validTo: toTimestamp(peer?.valid_to),
          protocol: socket.getProtocol() || undefined,
          cipher: typeof cipherInfo?.standardName === 'string'
            ? cipherInfo.standardName
            : typeof cipherInfo?.name === 'string'
              ? cipherInfo.name
              : undefined,
          certificateNetworkError: certificateError,
          mixedContent: 'none',
          issues: certificateError
            ? [{
              title: 'Certificate warning',
              summary: certificateError,
              severity: 'insecure',
            }]
            : [],
        })
      })

      socket.once('error', (error) => {
        const errorMessage = error instanceof Error ? error.message : String(error)
        finalize({
          state: 'insecure',
          summary: 'The certificate for this site has a validation problem.',
          certificateNetworkError: errorMessage,
          mixedContent: 'unknown',
          issues: [{
            title: 'Certificate warning',
            summary: errorMessage,
            severity: 'insecure',
          }],
        })
      })
    })
  }

  private applyWindowBackgroundColor() {
    if (this.isWindowDestroyed()) return
    if (typeof (this.window as unknown as { setBackgroundColor?: (color: string) => void }).setBackgroundColor === 'function') {
      ;(this.window as unknown as { setBackgroundColor: (color: string) => void }).setBackgroundColor(this.getResolvedBackgroundColor())
    }
  }

  private setWindowBackgroundColor(color: string) {
    if (this.isWindowDestroyed()) return
    if (typeof (this.window as unknown as { setBackgroundColor?: (color: string) => void }).setBackgroundColor === 'function') {
      ;(this.window as unknown as { setBackgroundColor: (color: string) => void }).setBackgroundColor(color)
    }
  }

  private applyNativeThemeSource() {
    nativeTheme.themeSource = this.browserSettings.theme
  }

  setBrowserShortcutActions(actions: BrowserShortcutActionContext) {
    this.browserShortcutActions = actions
  }

  private applyViewBackgroundColor(view: WebContentsView) {
    const backgroundColor = this.getResolvedBackgroundColor()
    if (typeof (view as unknown as { setBackgroundColor?: (color: string) => void }).setBackgroundColor === 'function') {
      ;(view as unknown as { setBackgroundColor: (color: string) => void }).setBackgroundColor(backgroundColor)
      return
    }
    if (typeof (view.webContents as unknown as { setBackgroundColor?: (color: string) => void }).setBackgroundColor === 'function') {
      ;(view.webContents as unknown as { setBackgroundColor: (color: string) => void }).setBackgroundColor(backgroundColor)
    }
  }

  private disposeTabView(view: WebContentsView) {
    const webContents = view.webContents as typeof view.webContents & {
      setAudioMuted?: (muted: boolean) => void
      stop?: () => void
      close?: (opts?: { waitForBeforeUnload?: boolean }) => void
      destroy?: () => void
    }

    if (webContents.isDestroyed()) return

    webContents.setAudioMuted?.(true)
    webContents.stop?.()

    if (typeof webContents.close === 'function') {
      webContents.close({ waitForBeforeUnload: false })
      return
    }

    webContents.destroy?.()
  }

  private getFindInPageState(tabId: number): FindInPageState {
    const existing = this.findInPageStateByTabId.get(tabId)
    if (existing) return existing
    const nextState: FindInPageState = {
      rect: null,
      query: '',
      matches: 0,
      activeMatchOrdinal: 0,
    }
    this.findInPageStateByTabId.set(tabId, nextState)
    return nextState
  }

  private updateFindInPageState(tabId: number, patch: Partial<FindInPageState>) {
    const nextState: FindInPageState = {
      ...this.getFindInPageState(tabId),
      ...patch,
    }
    this.findInPageStateByTabId.set(tabId, nextState)
    return nextState
  }

  private emitFindInPageState(channel: 'overlay:find:show' | 'overlay:find:update') {
    const activeState = typeof this.activeTabId === 'number'
      ? this.getFindInPageState(this.activeTabId)
      : { rect: { x: 0, y: 0, width: 420, height: 48 }, query: '', matches: 0, activeMatchOrdinal: 0 }
    this.sendToUI(channel, activeState)
  }

  private syncFindInPageOverlay() {
    if (!this.findInPageVisible) return
    this.emitFindInPageState('overlay:find:show')
  }

  private clearPendingChromeRestoreTimer() {
    if (this.pendingChromeRestoreTimer === null) return
    clearTimeout(this.pendingChromeRestoreTimer)
    this.pendingChromeRestoreTimer = null
    this.setChromeTransitionCover?.(null)
    this.applyWindowBackgroundColor()
  }

  private syncChromeVisibility() {
    const previousChromeHidden = this.layoutManager.getMetrics().chromeHidden
    const shouldHideChrome = this.activeTabId !== null && this.activeTabId === this.htmlFullscreenTabId
    this.clearPendingChromeRestoreTimer()
    this.layoutManager.updateMetrics({ chromeHidden: shouldHideChrome })
    if (shouldHideChrome) {
      // When HTML video enters fullscreen, Electron/macOS may briefly expose the
      // BrowserWindow background during the return transition. Keep it black so
      // the user never sees a white flash.
      this.setWindowBackgroundColor('#000000')
    }
    if (previousChromeHidden && !shouldHideChrome) {
      const { headerHeight } = this.layoutManager.getMetrics()
      this.setChromeTransitionCover?.({
        visible: true,
        height: headerHeight,
        color: '#000000',
      })
      // Let shell views repaint first so the window background never flashes through
      // while the page view is moving back below the header.
      this.pendingChromeRestoreTimer = setTimeout(() => {
        this.pendingChromeRestoreTimer = null
        this.refreshLayout()
        this.setChromeTransitionCover?.(null)
        this.applyWindowBackgroundColor()
      }, 0)
      return
    }
    if (shouldHideChrome) {
      this.setChromeTransitionCover?.(null)
    }
    this.refreshLayout()
  }

  setTabHtmlFullscreenByWebContentsId(webContentsId: number, fullscreen: boolean) {
    const tabId = this.webContentsIdToTabId.get(webContentsId)
    if (typeof tabId !== 'number') return
    this.htmlFullscreenTabId = fullscreen ? tabId : (this.htmlFullscreenTabId === tabId ? null : this.htmlFullscreenTabId)
    if (this.activeTabId === tabId || !fullscreen) {
      this.syncChromeVisibility()
    }
  }

  createTab(
    url?: string,
    options?: {
      view?: WebContentsView
      activate?: boolean
      skipInitialLoad?: boolean
    },
  ) {
    const resolvedTarget = this.resolveTargetUrl(url || this.configuredHomePageUrl())
    if (!options?.view && this.isAgentPageUrl(resolvedTarget.displayUrl)) {
      const existingAgentTab = this.findAgentPageTab()
      if (existingAgentTab) {
        if (this.hasAgentLaunchPrompt(resolvedTarget.displayUrl)) {
          this.loadURL(existingAgentTab.id, resolvedTarget.displayUrl, { skipAgentSingletonReuse: true })
        }
        if (options?.activate !== false) this.setActiveTab(existingAgentTab.id)
        return existingAgentTab
      }
    }
    
    const view = options?.view ?? new WebContentsView({
      webPreferences: {
        preload: PRELOAD_PATH,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        // Agent responses arrive over IPC while browser tools activate other
        // tabs. Keep this singleton renderer alive so stream events and the
        // terminal state are not suspended while its view is detached.
        backgroundThrottling: !this.isAgentPageUrl(resolvedTarget.displayUrl),
      }
    })
    bindStandardEditShortcuts(view.webContents)
    if (this.browserShortcutActions) {
      bindBrowserShortcuts(view.webContents, this.browserShortcutActions)
    }
    this.applyViewBackgroundColor(view)

    // Handle new windows
    view.webContents.setWindowOpenHandler((details) => {
      const { url } = details
      if (this.isAgentPageUrl(url)) {
        const existingAgentTab = this.findAgentPageTab()
        if (existingAgentTab) {
          if (this.hasAgentLaunchPrompt(url)) {
            this.loadURL(existingAgentTab.id, url, { skipAgentSingletonReuse: true })
          }
          if (details.disposition !== 'background-tab') this.setActiveTab(existingAgentTab.id)
          return { action: 'deny' }
        }
      }
      if (this.isSupportedNavigationUrl(url)) {
        return {
          action: 'allow',
          // A browser tab is independent from the tab that opened it. Electron
          // otherwise closes child WebContents when their opener is closed.
          outlivesOpener: true,
          createWindow: (windowOptions) => {
            const childView = new WebContentsView({
              ...windowOptions,
              webPreferences: {
                ...(windowOptions.webPreferences || {}),
                preload: PRELOAD_PATH,
                nodeIntegration: false,
                contextIsolation: true,
                sandbox: true,
              },
            })
            const childTab = this.createTab(url, {
              view: childView,
              activate: details.disposition !== 'background-tab',
              skipInitialLoad: true,
            })
            return childTab.view.webContents
          },
        }
      } else {
        // External protocols (mailto, tel, etc.)
        void shell.openExternal(url).catch(() => {})
      }
      return { action: 'deny' }
    })

    const id = this.nextTabId++
    const initialTitle = this.getInternalPageTitle(resolvedTarget.displayUrl) || '新标签页'
    const tab: Tab = {
      id,
      view,
      title: initialTitle,
      url: resolvedTarget.displayUrl,
      hoveredLinkUrl: '',
      favicon: this.getInternalPageFavicon(resolvedTarget.displayUrl),
      loadingState: 'loading',
      securityLevel: this.getSecurityLevelForUrl(resolvedTarget.displayUrl),
      securityInfo: this.getDefaultSecurityInfo(resolvedTarget.displayUrl),
    }

    this.tabs.set(id, tab)
    this.sidebarOpenByTabId.set(id, false)
    this.consoleLogs.set(id, [])
    this.networkLogs.set(id, [])
    this.webContentsIdToTabId.set(view.webContents.id, id)
    this.findInPageStateByTabId.set(id, {
      rect: null,
      query: '',
      matches: 0,
      activeMatchOrdinal: 0,
    })
    this.ensureNetworkLogging()

    this.attachCertificateErrorHandling(tab)

    // 在页面内跳转 bret:// 时转到内部页面
    view.webContents.on('will-navigate', (event, navigationUrl) => {
      if (this.isCertificateProceedUrl(navigationUrl)) {
        event.preventDefault()
        this.proceedThroughCertificateError(tab, navigationUrl)
        return
      }
      if (!this.isBretInternalUrl(navigationUrl)) return
      event.preventDefault()
      this.loadURL(id, navigationUrl)
    })

    // Load URL
    this.attachSecurityStateTracking(tab)
    if (!options?.skipInitialLoad) {
      view.webContents.loadURL(resolvedTarget.loadUrl)
    }

    view.webContents.on('did-start-loading', () => {
      this.updateTabHoveredLink(tab, '')
      this.resetTabSecurityInfo(tab)
      this.updateTabLoadingState(tab, 'loading')
    })

    view.webContents.on('did-stop-loading', () => {
      if (tab.loadingState !== 'failed') {
        this.updateTabLoadingState(tab, 'idle')
      }
      this.syncNavigationState(tab)
    })
    
    // Listen for title updates
    view.webContents.on('page-title-updated', (_, title) => {
      const nextTitle = this.getInternalPageTitle(tab.url) || title
      tab.title = nextTitle
      this.sendToUI('tab:updated', { id, change: { title: nextTitle } })
      this.updateHistoryTitle(tab.url, nextTitle, tab.favicon)
    })

    // Listen for URL updates (navigation)
    view.webContents.on('did-navigate', (_, newUrl) => {
      const displayUrl = this.toDisplayUrl(newUrl)
      tab.url = displayUrl
      tab.securityLevel = this.getSecurityLevelForUrl(displayUrl)
      this.resetTabSecurityInfo(tab)
      this.updateTabHoveredLink(tab, '')
      this.sendToUI('tab:updated', { id, change: { url: displayUrl, securityLevel: tab.securityLevel, securityInfo: tab.securityInfo } })
      this.notifyActiveTabChanged(tab)
      this.recordHistoryEntry(displayUrl, tab.title, tab.favicon)
      this.syncNavigationState(tab)
    })
    
    view.webContents.on('did-navigate-in-page', (_, newUrl) => {
      const displayUrl = this.toDisplayUrl(newUrl)
      tab.url = displayUrl
      tab.securityLevel = this.getSecurityLevelForUrl(displayUrl)
      this.resetTabSecurityInfo(tab)
      this.updateTabHoveredLink(tab, '')
      this.sendToUI('tab:updated', { id, change: { url: displayUrl, securityLevel: tab.securityLevel, securityInfo: tab.securityInfo } })
      this.notifyActiveTabChanged(tab)
      this.recordHistoryEntry(displayUrl, tab.title, tab.favicon)
      this.syncNavigationState(tab)
    })

    view.webContents.on('update-target-url', (_event, targetUrl) => {
      this.updateTabHoveredLink(tab, this.toDisplayUrl(targetUrl || ''))
    })

    view.webContents.on('did-finish-load', () => {
      this.updateFindInPageState(id, { matches: 0, activeMatchOrdinal: 0 })
      this.syncDownloadsToTab(tab)
      this.syncHistoryToTab(tab)
      this.syncSettingsToTab(tab)
      void this.resolveTabFavicon(tab)
      void this.refreshTabSecurityInfo(tab)
      if (this.activeTabId === id) {
        this.syncFindInPageOverlay()
      }
      if (this.isNewTabPageUrl(tab.url)) {
        this.sendToUI('tab:new-tab:did-finish-load', { id })
      }
    })

    view.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame) return
      if (errorCode === -3) return
      if (!this.isHttpLikeUrl(validatedURL)) return

      const displayUrl = this.toDisplayUrl(validatedURL)
      const pendingCertificateError = this.getPendingCertificateErrorForUrl(id, validatedURL)
      tab.url = displayUrl
      tab.title = this.getNavigationErrorTitle('network')
      tab.securityLevel = this.getSecurityLevelForUrl(displayUrl)
      this.resetTabSecurityInfo(tab)
      tab.loadingState = 'failed'
      this.sendToUI('tab:updated', {
        id,
        change: { url: displayUrl, title: tab.title, securityLevel: tab.securityLevel, securityInfo: tab.securityInfo, loadingState: tab.loadingState },
      })
      this.recordHistoryEntry(displayUrl, tab.title, tab.favicon)

      void this.navigationErrorRenderer.render(tab, {
        kind: 'network',
        url: validatedURL,
        errorCode,
        errorDescription,
        certificateProceedUrl: pendingCertificateError
          ? this.buildCertificateProceedUrl(id, pendingCertificateError.token)
          : undefined,
      }, {
        language: this.getResolvedBrowserLanguage(),
        theme: this.getResolvedBrowserTheme(),
      })
    })

    // Context Menu
    view.webContents.on('context-menu', (_event, params) => {
      this.contextMenuService.show(tab, params)
    })

    // Listen for favicons
    view.webContents.on('page-favicon-updated', (_, favicons) => {
      // favicons 是一个数组，通常取第一个（最高分辨率的）
      if (favicons && favicons.length > 0) {
        const normalizedFavicon = this.normalizeFaviconUrl(favicons[0], tab.url)
        if (!normalizedFavicon) return
        void this.updateTabFavicon(tab, normalizedFavicon)
        this.refreshPendingBookmarkFavicon(id, normalizedFavicon)
        this.refreshBookmarkFavicon(tab.url, normalizedFavicon)
        this.refreshNewTabShortcutFavicon(tab.url, normalizedFavicon)
      }
    })

    view.webContents.on('found-in-page', (_event, result: any) => {
      const matches = typeof result?.matches === 'number' ? result.matches : 0
      const activeMatchOrdinal = typeof result?.activeMatchOrdinal === 'number'
        ? result.activeMatchOrdinal
        : 0
      this.updateFindInPageState(id, { matches, activeMatchOrdinal })
      if (this.findInPageVisible && this.activeTabId === id) {
        this.emitFindInPageState('overlay:find:update')
      }
    })

    view.webContents.on('enter-html-full-screen', () => {
      this.htmlFullscreenTabId = id
      if (this.activeTabId === id) {
        this.syncChromeVisibility()
      }
    })

    view.webContents.on('leave-html-full-screen', () => {
      if (this.htmlFullscreenTabId !== id) return
      this.htmlFullscreenTabId = null
      if (this.activeTabId === id) {
        this.syncChromeVisibility()
      }
    })

    view.webContents.on('destroyed', () => {
      this.handleDestroyedTab(id)
    })

    // Console messages
    view.webContents.on('console-message', (event: any) => {
      const payload = event && typeof event === 'object' ? event : {}
      const resolvedMessage = payload?.message ?? ''
      if (!resolvedMessage) return
      const rawLevel = payload?.level ?? 1
      const resolvedLevel = this.normalizeConsoleLevel(rawLevel)
      const entry: ConsoleMessageEntry = {
        level: resolvedLevel,
        message: String(resolvedMessage),
        lineNumber: payload?.lineNumber ?? undefined,
        sourceId: payload?.sourceId ?? undefined,
        timestamp: Date.now(),
      }
      this.pushConsoleLog(id, entry)
      if (resolvedLevel === 'error' && this.isAgentPageUrl(tab.url)) {
        logMainError('TabManager', 'Bret Agent 页面控制台错误', String(resolvedMessage), {
          url: tab.url,
          lineNumber: entry.lineNumber,
          sourceId: entry.sourceId,
        })
      }
    })

    // 通知 Renderer 创建了新标签页
    this.sendToUI('tab:created', {
      id,
      title: tab.title,
      url: tab.url,
      hoveredLinkUrl: tab.hoveredLinkUrl,
      favicon: tab.favicon,
      loadingState: tab.loadingState,
      securityLevel: tab.securityLevel,
      securityInfo: tab.securityInfo,
      canGoBack: false,
      canGoForward: false,
    })
    
    // 始终激活新创建的标签页
    if (options?.activate !== false) {
      this.setActiveTab(id)
    }
    
    return tab
  }

  setActiveTab(id: number) {
    if (!this.tabs.has(id)) return

    const previousTabId = this.activeTabId
    const newTab = this.tabs.get(id)!
    if (this.isViewDestroyed(newTab.view)) {
      this.handleDestroyedTab(id)
      return
    }
    this.updateTabHoveredLink(newTab, '')

    // 1. Add the new page view first so the window background never leaks through during tab switches.
    if (this.canMutateWindowContentView()) {
      this.window.contentView.addChildView(newTab.view, 0)
    }
    
    // 2. Size the new view before detaching the previous one.
    this.layoutManager.applyToPageView(newTab.view)

    // 3. Remove previous view from window (if any)
    if (previousTabId !== null && previousTabId !== id) {
      const prevTab = this.tabs.get(previousTabId)
      if (prevTab && this.canMutateWindowContentView()) {
        this.window.contentView.removeChildView(prevTab.view)
      }
    }

    this.activeTabId = id
    this.sendToUI('tab:active', { id })
    this.notifyActiveTabChanged(newTab)
    this.syncChromeVisibility()
    this.syncFindInPageOverlay()
  }

  setActiveTabChangedHandler(handler: ((tab: Tab, sidebarOpen: boolean) => void) | null) {
    this.activeTabChangedHandler = handler
  }

  private notifyActiveTabChanged(tab: Tab) {
    if (this.activeTabId !== tab.id) return
    this.activeTabChangedHandler?.(tab, this.getSidebarOpenForTab(tab.id))
  }

  setSidebarOpenForTab(id: number, open: boolean) {
    if (!this.tabs.has(id)) return
    this.sidebarOpenByTabId.set(id, open)
    if (this.activeTabId === id) {
      const tab = this.tabs.get(id)
      if (tab) this.notifyActiveTabChanged(tab)
    }
  }

  getSidebarOpenForTab(id: number | null = this.activeTabId) {
    if (id === null) return false
    return this.sidebarOpenByTabId.get(id) === true
  }

  getActiveTab(): Tab | undefined {
    if (this.activeTabId === null) return undefined
    return this.tabs.get(this.activeTabId)
  }

  getActiveTabId(): number | null {
    return this.activeTabId
  }

  getTabForWebContentsId(webContentsId: number | undefined) {
    return this.getTabByWebContentsId(webContentsId)
  }

  getTab(id: number): Tab | undefined {
    return this.tabs.get(id)
  }

  findTabByAgentPageUrl(pageUrl: string): Tab | undefined {
    const target = sanitizeAgentPageUrl(pageUrl)
    if (!target) return undefined
    for (const tab of this.tabs.values()) {
      if (this.isViewDestroyed(tab.view)) continue
      if (!isAssistantSidebarAvailable(tab.url)) continue
      const current = sanitizeAgentPageUrl(tab.url)
      if (current === target) return tab
    }
    return undefined
  }

  openOrActivateAssistantPageTab(pageUrl: string): Tab {
    const sanitized = sanitizeAgentPageUrl(pageUrl)
    const url = sanitized || String(pageUrl || '').trim()
    const existing = this.findTabByAgentPageUrl(url)
    if (existing) {
      this.setActiveTab(existing.id)
      return existing
    }
    return this.createTab(url)
  }

  openAssistantPageTabForSession(pageUrl: string, boundTabId?: number | null): Tab {
    const sanitized = sanitizeAgentPageUrl(pageUrl)
    const url = sanitized || String(pageUrl || '').trim()
    if (typeof boundTabId === 'number') {
      const existing = this.tabs.get(boundTabId)
      if (existing && !this.isViewDestroyed(existing.view) && isAssistantSidebarAvailable(existing.url)) {
        this.setActiveTab(boundTabId)
        return existing
      }
    }
    return this.createTab(url)
  }

  listTabs(): Array<{ id: number; title: string; url: string; hoveredLinkUrl?: string; favicon?: string; loadingState: TabLoadingState; securityLevel: TabSecurityLevel; securityInfo?: SiteSecurityInfo; active: boolean; canGoBack: boolean; canGoForward: boolean }> {
    return Array.from(this.tabs.values()).map((tab) => ({
      id: tab.id,
      title: tab.title,
      url: tab.url,
      hoveredLinkUrl: tab.hoveredLinkUrl,
      favicon: tab.favicon,
      loadingState: tab.loadingState,
      securityLevel: tab.securityLevel,
      securityInfo: tab.securityInfo,
      active: tab.id === this.activeTabId,
      canGoBack: !tab.view.webContents.isDestroyed() && tab.view.webContents.navigationHistory.canGoBack(),
      canGoForward: !tab.view.webContents.isDestroyed() && tab.view.webContents.navigationHistory.canGoForward(),
    }))
  }

  // Navigation Methods
  loadURL(id: number, url: string, options?: { skipAgentSingletonReuse?: boolean }) {
    const tab = this.tabs.get(id)
    if (!tab) return

    const resolved = this.resolveTargetUrl(url)
    if (!options?.skipAgentSingletonReuse && this.isAgentPageUrl(resolved.displayUrl)) {
      const existingAgentTab = this.findAgentPageTab(id)
      if (existingAgentTab) {
        if (this.hasAgentLaunchPrompt(resolved.displayUrl)) {
          this.loadURL(existingAgentTab.id, resolved.displayUrl, { skipAgentSingletonReuse: true })
        }
        this.setActiveTab(existingAgentTab.id)
        return
      }
    }
    tab.url = resolved.displayUrl
    tab.favicon = this.getInternalPageFavicon(resolved.displayUrl)
    tab.securityLevel = this.getSecurityLevelForUrl(resolved.displayUrl)
    tab.securityInfo = this.getDefaultSecurityInfo(resolved.displayUrl)
    tab.loadingState = 'loading'
    const internalTitle = this.getInternalPageTitle(resolved.displayUrl)
    if (internalTitle) {
      tab.title = internalTitle
      this.sendToUI('tab:updated', {
        id,
        change: {
          url: resolved.displayUrl,
          title: internalTitle,
          favicon: tab.favicon,
          securityLevel: tab.securityLevel,
          securityInfo: tab.securityInfo,
          loadingState: tab.loadingState,
        },
      })
    } else {
      this.sendToUI('tab:updated', {
        id,
        change: { url: resolved.displayUrl, favicon: tab.favicon, securityLevel: tab.securityLevel, securityInfo: tab.securityInfo, loadingState: tab.loadingState },
      })
    }
    this.notifyActiveTabChanged(tab)
    tab.view.webContents.loadURL(resolved.loadUrl)
  }

  closeTab(id: number) {
    if (!this.tabs.has(id)) return

    const tabToClose = this.tabs.get(id)!
    
    // 1. Remove view from window if it's currently showing
    // (Actually, we might just want to remove it regardless, but specifically if it's active)
    if (this.activeTabId === id) {
      if (this.canMutateWindowContentView()) {
        this.window.contentView.removeChildView(tabToClose.view)
      }
      this.activeTabId = null
    }

    this.disposeTabView(tabToClose.view)

    this.tabs.delete(id)
    this.sidebarOpenByTabId.delete(id)
    this.consoleLogs.delete(id)
    this.networkLogs.delete(id)
    this.webContentsIdToTabId.delete(tabToClose.view.webContents.id)
    this.findInPageStateByTabId.delete(id)
    this.pendingCertificateErrorsByTabId.delete(id)
    this.certificateExceptionsByTabId.delete(id)
    if (this.htmlFullscreenTabId === id) {
      this.htmlFullscreenTabId = null
      this.layoutManager.updateMetrics({ chromeHidden: false })
    }

    if (this.tabs.size === 0) {
      this.clearPendingChromeRestoreTimer()
      this.findInPageVisible = false
      this.sendToUI('overlay:find:hide')
      this.sendToUI('tab:destroyed', { id })
      this.window.close()
      return
    }
    
    // 3. Determine new active tab if we closed the active one
    if (this.activeTabId === null && this.tabs.size > 0) {
      // Logic: Switch to the right neighbor, or left if it was the last one.
      // Since Map preserves insertion order usually, we can iterate.
      // Better: find the tab that was "after" or "before" the closed one.
      // For MVP, just pick the last one in the list or the one with the highest ID? 
      // Let's pick the last available one for simplicity or similar behavior to Chrome.
      const remainingIds = Array.from(this.tabs.keys())
      const lastId = remainingIds[remainingIds.length - 1]
      this.setActiveTab(lastId)
    }

    // 4. Notify Renderer
    this.sendToUI('tab:destroyed', { id })
  }

  private handleDestroyedTab(id: number) {
    const destroyedTab = this.tabs.get(id)
    if (!destroyedTab) return

    if (this.activeTabId === id) {
      if (this.canMutateWindowContentView()) {
        try {
          this.window.contentView.removeChildView(destroyedTab.view)
        } catch {
          // Ignore detach failures for already-destroyed child views.
        }
      }
      this.activeTabId = null
    }

    this.tabs.delete(id)
    this.sidebarOpenByTabId.delete(id)
    this.consoleLogs.delete(id)
    this.networkLogs.delete(id)
    this.webContentsIdToTabId.delete(destroyedTab.view.webContents.id)
    this.findInPageStateByTabId.delete(id)
    this.pendingCertificateErrorsByTabId.delete(id)
    this.certificateExceptionsByTabId.delete(id)
    if (this.htmlFullscreenTabId === id) {
      this.htmlFullscreenTabId = null
      this.layoutManager.updateMetrics({ chromeHidden: false })
    }

    if (this.tabs.size === 0) {
      this.clearPendingChromeRestoreTimer()
      this.findInPageVisible = false
      this.sendToUI('overlay:find:hide')
      this.sendToUI('tab:destroyed', { id })
      return
    }

    if (this.activeTabId === null) {
      const remainingIds = Array.from(this.tabs.keys())
      const nextId = remainingIds[remainingIds.length - 1]
      this.setActiveTab(nextId)
    }

    this.sendToUI('tab:destroyed', { id })
  }

  /**
   * 关闭所有标签页
   * 用于退出浏览器模式时清理资源
   */
  closeAllTabs() {
    this.clearPendingChromeRestoreTimer()
    nativeTheme.off('updated', this.handleNativeThemeUpdated)
    // 复制标签页 IDs 以避免在迭代中修改 Map
    const tabIds = Array.from(this.tabs.keys())
    
    // 从窗口中移除所有标签页视图
    for (const id of tabIds) {
      const tab = this.tabs.get(id)
      if (tab && this.canMutateWindowContentView()) {
        this.window.contentView.removeChildView(tab.view)
      }
      if (tab) {
        this.disposeTabView(tab.view)
      }
    }
    
    // 清空所有数据结构
    this.tabs.clear()
    this.sidebarOpenByTabId.clear()
    this.consoleLogs.clear()
    this.networkLogs.clear()
    this.webContentsIdToTabId.clear()
    this.findInPageStateByTabId.clear()
    this.pendingCertificateErrorsByTabId.clear()
    this.certificateExceptionsByTabId.clear()
    this.activeTabId = null
    this.findInPageVisible = false
    this.htmlFullscreenTabId = null
    this.layoutManager.updateMetrics({ chromeHidden: false })
  }

  reload(id: number) {
    this.tabs.get(id)?.view.webContents.reload()
  }

  stopLoading(id: number) {
    const tab = this.tabs.get(id)
    if (!tab || tab.view.webContents.isDestroyed()) return
    tab.view.webContents.stop()
  }

  reloadIgnoringCache(id: number) {
    this.tabs.get(id)?.view.webContents.reloadIgnoringCache()
  }

  goBack(id: number) {
    this.tabs.get(id)?.view.webContents.navigationHistory.goBack()
  }

  goForward(id: number) {
    this.tabs.get(id)?.view.webContents.navigationHistory.goForward()
  }

  showFindInPage(rect?: { x?: number; y?: number; width?: number; height?: number }) {
    const activeTab = this.getActiveTab()
    if (!activeTab) return
    this.findInPageVisible = true
    if (rect) {
      this.updateFindInPageState(activeTab.id, {
        rect: {
          x: typeof rect.x === 'number' ? rect.x : 0,
          y: typeof rect.y === 'number' ? rect.y : 0,
          width: typeof rect.width === 'number' ? rect.width : 420,
          height: typeof rect.height === 'number' ? rect.height : 48,
        },
      })
    } else {
      this.sendToUI('find:request-open')
      return
    }
    this.emitFindInPageState('overlay:find:show')
  }

  hideFindInPage() {
    const activeTab = this.getActiveTab()
    if (activeTab && !activeTab.view.webContents.isDestroyed()) {
      activeTab.view.webContents.stopFindInPage('clearSelection')
      activeTab.view.webContents.focus()
      this.updateFindInPageState(activeTab.id, { matches: 0, activeMatchOrdinal: 0 })
    }
    this.findInPageVisible = false
    this.sendToUI('overlay:find:hide')
  }

  updateFindInPageQuery(query: string) {
    const activeTab = this.getActiveTab()
    if (!activeTab) return

    this.updateFindInPageState(activeTab.id, {
      query,
      matches: 0,
      activeMatchOrdinal: 0,
    })

    if (!query.trim()) {
      activeTab.view.webContents.stopFindInPage('clearSelection')
      if (this.findInPageVisible) {
        this.emitFindInPageState('overlay:find:update')
      }
      return
    }

    activeTab.view.webContents.findInPage(query, {
      findNext: false,
      forward: true,
      matchCase: false,
    })
  }

  findInPage(forward: boolean) {
    const activeTab = this.getActiveTab()
    if (!activeTab) return
    const state = this.getFindInPageState(activeTab.id)
    if (!state.query.trim()) return
    activeTab.view.webContents.findInPage(state.query, {
      findNext: true,
      forward,
      matchCase: false,
    })
  }

  // Called when layout metrics change (window resize, sidebar toggle)
  refreshLayout() {
    const activeTab = this.getActiveTab()
    if (activeTab) {
      this.layoutManager.applyToPageView(activeTab.view)
    }
  }

  handleWindowResize() {
    this.layoutManager.refreshWindowSize()
    this.refreshLayout()
  }

  resizeWindow(width: number, height: number) {
    if (!Number.isFinite(width) || !Number.isFinite(height)) return
    const safeWidth = Math.max(320, Math.round(width))
    const safeHeight = Math.max(240, Math.round(height))
    this.window.setContentSize(safeWidth, safeHeight)
  }

  getConsoleMessages(tabId?: number, limit = 50): ConsoleMessageEntry[] {
    const targetId = tabId ?? this.activeTabId ?? -1
    const list = this.consoleLogs.get(targetId) ?? []
    return list.slice(-Math.max(1, limit))
  }

  getNetworkRequests(tabId?: number, limit = 50): NetworkRequestEntry[] {
    const targetId = tabId ?? this.activeTabId ?? -1
    const list = this.networkLogs.get(targetId) ?? []
    return list.slice(-Math.max(1, limit))
  }

  getDownloadRecords(limit = 50): DownloadRecord[] {
    const safeLimit = Math.max(1, limit)
    return this.downloadDatabase.listRecent(safeLimit).map((record) => this.enrichDownloadRecord(record))
  }

  queryDownloadRecords(options: DownloadQueryOptions): DownloadQueryResult {
    const bucket = options?.bucket
    if (bucket !== 'today' && bucket !== 'week' && bucket !== 'month' && bucket !== 'older') {
      return { bucket: 'today', records: [], total: 0, hasMore: false }
    }
    const result = this.downloadDatabase.query(options)
    return {
      ...result,
      records: result.records.map((record) => this.enrichDownloadRecord(record)),
    }
  }

  removeDownloadRecord(id: string) {
    const changed = this.downloadDatabase.remove(id)
    if (!changed) return false
    this.dismissedDownloadRecordIds.add(id)
    this.downloadRecords = this.downloadRecords.filter((item) => item.id !== id)
    this.broadcastDownloadsUpdate()
    return true
  }

  clearDownloadRecords() {
    this.downloadRecords.forEach((item) => this.dismissedDownloadRecordIds.add(item.id))
    this.downloadDatabase.clear()
    this.downloadRecords = []
    this.broadcastDownloadsUpdate()
  }

  private toDownloadUiRecord(record: DownloadRecord): DownloadUiRecord {
    const enriched = this.enrichDownloadRecord(record)
    return {
      ...enriched,
      progress: enriched.totalBytes > 0 ? Math.max(0, Math.min(1, enriched.receivedBytes / enriched.totalBytes)) : null,
    }
  }

  private enrichDownloadRecord(record: DownloadRecord): DownloadRecord {
    const savePath = typeof record.savePath === 'string' && record.savePath ? record.savePath : undefined
    const fileExists = Boolean(savePath && fs.existsSync(savePath))
    const folderPath = savePath ? path.dirname(savePath) : undefined
    const folderExists = Boolean(folderPath && fs.existsSync(folderPath))
    return {
      ...record,
      savePath,
      fileExists,
      folderExists,
    }
  }

  getDownloadUiState(): DownloadUiState {
    const activeRecords = this.downloadRecords.filter((item) => item.state === 'in_progress' || item.state === 'paused')
    const latest = this.downloadRecords[0] ? this.toDownloadUiRecord(this.downloadRecords[0]) : null
    const aggregateTotalBytes = activeRecords.reduce((sum, item) => sum + Math.max(0, item.totalBytes), 0)
    const aggregateReceivedBytes = activeRecords.reduce((sum, item) => sum + Math.max(0, item.receivedBytes), 0)

    return {
      activeCount: activeRecords.length,
      progress: aggregateTotalBytes > 0 ? Math.max(0, Math.min(1, aggregateReceivedBytes / aggregateTotalBytes)) : null,
      latest,
      recent: this.downloadRecords.slice(0, 5).map((item) => this.toDownloadUiRecord(item)),
    }
  }

  openDownload(id: string) {
    const record = this.downloadRecords.find((item) => item.id === id)
    const enriched = record ? this.enrichDownloadRecord(record) : null
    if (!enriched?.savePath || !enriched.fileExists) return false
    void shell.openPath(enriched.savePath)
    return true
  }

  showDownloadInFolder(id: string) {
    const record = this.downloadRecords.find((item) => item.id === id)
    const enriched = record ? this.enrichDownloadRecord(record) : null
    if (!enriched?.savePath) return false
    const folderPath = path.dirname(enriched.savePath)
    if (!fs.existsSync(folderPath)) return false
    void shell.openPath(folderPath)
    return true
  }

  getBrowserSettings(): BrowserSettings {
    return {
      ...this.browserSettings,
      newTabShortcuts: this.browserSettings.newTabShortcuts.map((item) => ({ ...item })),
    }
  }

  updateBrowserSettings(patch: Partial<BrowserSettings>) {
    const previousResolvedLanguage = this.getResolvedBrowserLanguage()
    const next: BrowserSettings = { ...this.browserSettings }

    if (typeof patch.searchEngine === 'string' && isSearchEngineKey(patch.searchEngine)) {
      next.searchEngine = patch.searchEngine
    }
    if (typeof patch.homePage === 'string') {
      const trimmed = patch.homePage.trim()
      next.homePage = trimmed || DEFAULT_BROWSER_SETTINGS.homePage
    }
    if (patch.documentConverterToolId === null) {
      next.documentConverterToolId = null
    } else if (typeof patch.documentConverterToolId === 'string') {
      next.documentConverterToolId = patch.documentConverterToolId.trim() || null
    }
    if (typeof patch.askBeforeDownload === 'boolean') {
      next.askBeforeDownload = patch.askBeforeDownload
    }
    if (typeof patch.sendDoNotTrack === 'boolean') {
      next.sendDoNotTrack = patch.sendDoNotTrack
    }
    if (typeof patch.blockThirdPartyCookies === 'boolean') {
      next.blockThirdPartyCookies = patch.blockThirdPartyCookies
    }
    if (typeof patch.language === 'string' && isBrowserLanguage(patch.language)) {
      next.language = patch.language
    }
    if (typeof patch.theme === 'string' && isBrowserTheme(patch.theme)) {
      next.theme = patch.theme
    }
    if (typeof patch.bookmarksBarMode === 'string' && isBookmarksBarMode(patch.bookmarksBarMode)) {
      next.bookmarksBarMode = patch.bookmarksBarMode
    }
    if (Array.isArray(patch.newTabShortcuts)) {
      next.newTabShortcuts = normalizeNewTabShortcuts(patch.newTabShortcuts, DEFAULT_BROWSER_SETTINGS.newTabShortcuts)
    }

    this.browserSettings = next
    this.applyNativeThemeSource()
    saveSettingsToDisk(this.settingsStoragePath, this.browserSettings)
    if (previousResolvedLanguage !== this.getResolvedBrowserLanguage()) {
      this.refreshInternalTabTitles()
    }
    this.onBrowserSettingsUpdated?.(this.getBrowserSettings())
    this.broadcastSettingsUpdate()
    if (Array.isArray(patch.newTabShortcuts)) {
      void this.migratePersistedNewTabFavicons()
    }
    return this.getBrowserSettings()
  }

  getHistoryRecords(): HistoryRecord[] {
    return this.historyDatabase.listRecent(this.historySyncLimit)
  }

  queryHistoryRecords(options: HistoryQueryOptions): HistoryQueryResult {
    const bucket = options?.bucket
    if (bucket !== 'today' && bucket !== 'week' && bucket !== 'month' && bucket !== 'older') {
      return { bucket: 'today', records: [], total: 0, hasMore: false }
    }
    return this.historyDatabase.query(options)
  }

  removeHistoryRecord(id: string) {
    const changed = this.historyDatabase.remove(id)
    if (changed) {
      this.broadcastHistoryUpdate()
    }
    return changed
  }

  clearHistoryRecords() {
    this.historyDatabase.clear()
    this.broadcastHistoryUpdate()
  }

  getBookmarks(): BookmarkItem[] {
    return JSON.parse(JSON.stringify(this.bookmarkItems))
  }

  addBookmark(input: { title: string; url: string; favicon?: string; folderId?: string | null; sourceTabId?: number | null }): BookmarkLink {
    const now = Date.now()
    const item: BookmarkLink = {
      id: `bookmark-${this.nextBookmarkRecordId++}`,
      type: 'bookmark',
      title: input.title || input.url,
      url: input.url,
      favicon: input.favicon,
      createdAt: now,
      updatedAt: now,
    }
    this.insertBookmarkItem(item, input.folderId ?? null)
    if (typeof input.sourceTabId === 'number' && Number.isFinite(input.sourceTabId)) {
      this.pendingBookmarkFaviconUpdates.set(input.sourceTabId, item.id)
    }
    this.persistBookmarks()
    if (item.favicon) {
      void this.cacheBookmarkFaviconForItem(item.id, item.favicon)
    }
    return item
  }

  addBookmarkFolder(input: { title: string; folderId?: string | null }): BookmarkFolder {
    const now = Date.now()
    const item: BookmarkFolder = {
      id: `bookmark-${this.nextBookmarkRecordId++}`,
      type: 'folder',
      title: input.title || '新文件夹',
      createdAt: now,
      updatedAt: now,
      children: [],
    }
    this.insertBookmarkItem(item, input.folderId ?? null)
    this.persistBookmarks()
    return item
  }

  updateBookmark(id: string, patch: { title?: string; url?: string; favicon?: string }) {
    const updated = this.updateBookmarkItem(this.bookmarkItems, id, patch)
    if (updated) {
      this.persistBookmarks()
      if (updated.type === 'bookmark' && patch.favicon) {
        void this.cacheBookmarkFaviconForItem(updated.id, patch.favicon)
      }
    }
    return updated
  }

  moveBookmark(id: string, target: { folderId?: string | null; index?: number | null }) {
    if (!id) return null
    const extracted = this.extractBookmarkItem(this.bookmarkItems, id)
    if (!extracted) return null

    const folderId = target.folderId ?? null
    const targetIndex = typeof target.index === 'number' ? target.index : null

    if (folderId && extracted.item.type === 'folder') {
      const destination = this.findBookmarkById(extracted.item.children, folderId)
      if (destination) {
        this.insertBookmarkItem(extracted.item, extracted.parentId, extracted.index)
        return null
      }
    }

    const inserted = this.insertBookmarkItem(extracted.item, folderId, targetIndex)
    if (!inserted) {
      this.insertBookmarkItem(extracted.item, extracted.parentId, extracted.index)
      return null
    }

    this.persistBookmarks()
    return extracted.item
  }

  deleteBookmark(id: string) {
    const removed = this.removeBookmarkItem(this.bookmarkItems, id)
    if (removed) {
      this.persistBookmarks()
    }
    return removed
  }

  toggleBookmark(input: { title: string; url: string; favicon?: string; sourceTabId?: number | null }) {
    const existing = this.findBookmarkByUrl(this.bookmarkItems, input.url)
    if (existing) {
      this.deleteBookmark(existing.id)
      if (typeof input.sourceTabId === 'number' && Number.isFinite(input.sourceTabId)) {
        this.pendingBookmarkFaviconUpdates.delete(input.sourceTabId)
      }
      return { bookmarked: false as const, item: null }
    }
    const item = this.addBookmark(input)
    return { bookmarked: true as const, item }
  }

  isBookmarked(url: string) {
    return Boolean(this.findBookmarkByUrl(this.bookmarkItems, url))
  }

  private insertBookmarkItem(item: BookmarkItem, folderId: string | null, index?: number | null) {
    const insertIntoList = (list: BookmarkItem[]) => {
      if (typeof index === 'number' && Number.isFinite(index)) {
        const normalizedIndex = Math.max(0, Math.min(index, list.length))
        list.splice(normalizedIndex, 0, item)
      } else {
        list.push(item)
      }
    }

    if (!folderId) {
      insertIntoList(this.bookmarkItems)
      return true
    }
    const target = this.findBookmarkById(this.bookmarkItems, folderId)
    if (target?.type === 'folder') {
      insertIntoList(target.children)
      target.updatedAt = Date.now()
      return true
    }
    return false
  }

  private updateBookmarkItem(items: BookmarkItem[], id: string, patch: { title?: string; url?: string; favicon?: string }): BookmarkItem | null {
    for (const item of items) {
      if (item.id === id) {
        item.title = patch.title ?? item.title
        item.updatedAt = Date.now()
        if (item.type === 'bookmark') {
          item.url = patch.url ?? item.url
          item.favicon = patch.favicon ?? item.favicon
        }
        return item
      }
      if (item.type === 'folder') {
        const nested = this.updateBookmarkItem(item.children, id, patch)
        if (nested) {
          item.updatedAt = Date.now()
          return nested
        }
      }
    }
    return null
  }

  private removeBookmarkItem(items: BookmarkItem[], id: string): boolean {
    const index = items.findIndex((item) => item.id === id)
    if (index >= 0) {
      items.splice(index, 1)
      return true
    }
    return items.some((item) => item.type === 'folder' && this.removeBookmarkItem(item.children, id))
  }

  private extractBookmarkItem(
    items: BookmarkItem[],
    id: string,
    parentId: string | null = null,
  ): { item: BookmarkItem; index: number; parentId: string | null } | null {
    const index = items.findIndex((item) => item.id === id)
    if (index >= 0) {
      const [item] = items.splice(index, 1)
      return { item, index, parentId }
    }

    for (const item of items) {
      if (item.type !== 'folder') continue
      const nested = this.extractBookmarkItem(item.children, id, item.id)
      if (nested) {
        item.updatedAt = Date.now()
        return nested
      }
    }

    return null
  }

  private findBookmarkById(items: BookmarkItem[], id: string): BookmarkItem | null {
    for (const item of items) {
      if (item.id === id) return item
      if (item.type === 'folder') {
        const nested = this.findBookmarkById(item.children, id)
        if (nested) return nested
      }
    }
    return null
  }

  private findBookmarkByUrl(items: BookmarkItem[], url: string): BookmarkLink | null {
    for (const item of items) {
      if (item.type === 'bookmark' && item.url === url) return item
      if (item.type === 'folder') {
        const nested = this.findBookmarkByUrl(item.children, url)
        if (nested) return nested
      }
    }
    return null
  }

  private refreshBookmarkFavicon(url: string, favicon: string) {
    const normalizedUrl = String(url || '').trim()
    const normalizedFavicon = String(favicon || '').trim()
    if (!normalizedUrl || !normalizedFavicon) return

    void this.cacheBookmarkFaviconByUrl(normalizedUrl, normalizedFavicon)
  }

  private normalizeShortcutUrl(url: string) {
    const normalized = String(url || '').trim()
    if (!normalized) return null
    if (/^bret:\/\//i.test(normalized)) return normalized.toLowerCase()
    try {
      const parsed = new URL(normalized)
      if (!/^https?:$/i.test(parsed.protocol)) return normalized
      const host = parsed.hostname.replace(/^www\./i, '').toLowerCase()
      const pathname = (parsed.pathname || '/').replace(/\/+$/, '') || '/'
      return `${parsed.protocol.toLowerCase()}//${host}${pathname}`
    } catch {
      return normalized
    }
  }

  private refreshNewTabShortcutFavicon(url: string, favicon: string) {
    const normalizedUrl = this.normalizeShortcutUrl(url)
    const normalizedFavicon = String(favicon || '').trim()
    if (!normalizedUrl || !normalizedFavicon) return
    if (normalizedUrl === this.normalizeShortcutUrl(BUILTIN_AGENTOS_SHORTCUT_URL)) return

    void this.cacheNewTabShortcutFavicon(normalizedUrl, normalizedFavicon)
  }

  private async cacheNewTabShortcutFavicon(normalizedUrl: string, favicon: string) {
    if (normalizedUrl === this.normalizeShortcutUrl(BUILTIN_AGENTOS_SHORTCUT_URL)) return
    const cachedFavicon = await this.cacheFaviconToLocalUrl(favicon)
    if (!cachedFavicon) return

    let changed = false
    const nextShortcuts = this.browserSettings.newTabShortcuts.map((item) => {
      if (this.normalizeShortcutUrl(item.url) !== normalizedUrl) return item
      if (item.favicon === cachedFavicon) return item
      changed = true
      return { ...item, favicon: cachedFavicon }
    })

    if (!changed) return

    this.browserSettings = {
      ...this.browserSettings,
      newTabShortcuts: nextShortcuts,
    }
    saveSettingsToDisk(this.settingsStoragePath, this.browserSettings)
    this.onBrowserSettingsUpdated?.(this.getBrowserSettings())
    this.broadcastSettingsUpdate()
  }

  private refreshPendingBookmarkFavicon(tabId: number, favicon: string) {
    const bookmarkId = this.pendingBookmarkFaviconUpdates.get(tabId)
    const normalizedFavicon = String(favicon || '').trim()
    if (!bookmarkId || !normalizedFavicon) return
    void this.cacheBookmarkFaviconForItem(bookmarkId, normalizedFavicon)
    this.pendingBookmarkFaviconUpdates.delete(tabId)
  }

  private normalizeFaviconUrl(rawFavicon: string, pageUrl: string) {
    const raw = String(rawFavicon || '').trim()
    const base = String(pageUrl || '').trim()
    if (!raw) return ''
    if (/^data:/i.test(raw) || /^blob:/i.test(raw)) return raw
    try {
      return new URL(raw, base).toString()
    } catch {
      return raw
    }
  }

  private async cacheBookmarkFaviconByUrl(url: string, favicon: string) {
    const cachedFavicon = await this.cacheFaviconToLocalUrl(favicon)
    if (!cachedFavicon) return
    const updated = this.updateBookmarkFaviconByUrl(this.bookmarkItems, url, cachedFavicon)
    if (updated) {
      this.persistBookmarks()
    }
  }

  private async cacheBookmarkFaviconForItem(bookmarkId: string, favicon: string) {
    const cachedFavicon = await this.cacheFaviconToLocalUrl(favicon)
    if (!cachedFavicon) return
    const updated = this.updateBookmarkItem(this.bookmarkItems, bookmarkId, { favicon: cachedFavicon })
    if (updated) {
      this.persistBookmarks()
    }
  }

  private async cacheFaviconToLocalUrl(favicon: string) {
    const normalizedFavicon = String(favicon || '').trim()
    if (!normalizedFavicon) return ''
    if (normalizedFavicon.startsWith('file://')) {
      try {
        const filePath = fileURLToPath(normalizedFavicon)
        const buffer = fs.readFileSync(filePath)
        const mimeType = this.inferImageMimeType(filePath) || 'image/png'
        return this.toDataUrl(buffer, mimeType)
      } catch {
        return normalizedFavicon
      }
    }
    if (normalizedFavicon.startsWith('/')) return normalizedFavicon

    try {
      if (normalizedFavicon.startsWith('data:image/')) {
        const match = normalizedFavicon.match(/^data:([^;,]+)?(?:;charset=[^;,]+)?;base64,(.+)$/i)
        if (!match) return normalizedFavicon
        const mimeType = match[1] || 'image/png'
        const buffer = Buffer.from(match[2], 'base64')
        return this.writeFaviconCache(buffer, mimeType)
      }

      const response = await fetch(normalizedFavicon)
      if (!response.ok) return normalizedFavicon
      const arrayBuffer = await response.arrayBuffer()
      const buffer = Buffer.from(arrayBuffer)
      const mimeType = response.headers.get('content-type') || this.inferImageMimeType(normalizedFavicon) || 'image/png'
      return this.writeFaviconCache(buffer, mimeType)
    } catch {
      return normalizedFavicon
    }
  }

  private writeFaviconCache(buffer: Buffer, mimeType: string) {
    const extension = this.getImageExtension(mimeType)
    const digest = createHash('sha256').update(buffer).digest('hex')
    const filePath = path.join(this.faviconCacheDir, `${digest}${extension}`)
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, buffer)
    }
    return this.toDataUrl(buffer, mimeType)
  }

  private toDataUrl(buffer: Buffer, mimeType: string) {
    return `data:${mimeType};base64,${buffer.toString('base64')}`
  }

  private getImageExtension(mimeType: string) {
    const normalized = String(mimeType || '').toLowerCase()
    if (normalized.includes('png')) return '.png'
    if (normalized.includes('jpeg') || normalized.includes('jpg')) return '.jpg'
    if (normalized.includes('webp')) return '.webp'
    if (normalized.includes('gif')) return '.gif'
    if (normalized.includes('svg')) return '.svg'
    if (normalized.includes('x-icon') || normalized.includes('ico') || normalized.includes('icon')) return '.ico'
    return '.img'
  }

  private inferImageMimeType(url: string) {
    const lowered = String(url || '').toLowerCase()
    if (lowered.endsWith('.png')) return 'image/png'
    if (lowered.endsWith('.jpg') || lowered.endsWith('.jpeg')) return 'image/jpeg'
    if (lowered.endsWith('.webp')) return 'image/webp'
    if (lowered.endsWith('.gif')) return 'image/gif'
    if (lowered.endsWith('.svg')) return 'image/svg+xml'
    if (lowered.endsWith('.ico')) return 'image/x-icon'
    return null
  }

  private async migratePersistedBookmarkFavicons() {
    const bookmarkEntries = this.collectBookmarkLinks(this.bookmarkItems)
    let changed = false

    for (const bookmark of bookmarkEntries) {
      const favicon = String(bookmark.favicon || '').trim()
      if (!favicon || favicon.startsWith('file://') || favicon.startsWith('/')) continue
      const cached = await this.cacheFaviconToLocalUrl(favicon)
      if (!cached || cached === favicon) continue
      bookmark.favicon = cached
      bookmark.updatedAt = Date.now()
      changed = true
    }

    if (changed) {
      this.persistBookmarks()
    }
  }

  private collectBookmarkLinks(items: BookmarkItem[]): BookmarkLink[] {
    const links: BookmarkLink[] = []
    for (const item of items) {
      if (item.type === 'bookmark') {
        links.push(item)
        continue
      }
      links.push(...this.collectBookmarkLinks(item.children))
    }
    return links
  }

  private async migratePersistedNewTabFavicons() {
    let changed = false
    const nextShortcuts: BrowserSettings['newTabShortcuts'] = []

    for (const shortcut of this.browserSettings.newTabShortcuts) {
      const favicon = String(shortcut.favicon || '').trim()
      if (!favicon || favicon.startsWith('file://') || favicon.startsWith('/')) {
        nextShortcuts.push(shortcut)
        continue
      }
      const cached = await this.cacheFaviconToLocalUrl(favicon)
      if (!cached || cached === favicon) {
        nextShortcuts.push(shortcut)
        continue
      }
      nextShortcuts.push({ ...shortcut, favicon: cached })
      changed = true
    }

    if (!changed) return

    this.browserSettings = {
      ...this.browserSettings,
      newTabShortcuts: nextShortcuts,
    }
    saveSettingsToDisk(this.settingsStoragePath, this.browserSettings)
    this.onBrowserSettingsUpdated?.(this.getBrowserSettings())
    this.broadcastSettingsUpdate()
  }

  private toComparableBookmarkUrl(url: string) {
    try {
      const parsed = new URL(url)
      if (!/^https?:$/i.test(parsed.protocol)) return null
      const host = parsed.hostname.replace(/^www\./i, '').toLowerCase()
      const pathname = (parsed.pathname || '/').replace(/\/+$/, '') || '/'
      return `${host}${pathname}`
    } catch {
      return null
    }
  }

  private async resolveTabFavicon(tab: Tab) {
    if (!this.isHttpLikeUrl(tab.url)) return
    if (tab.view.webContents.isDestroyed()) return

    try {
      const favicon = await tab.view.webContents.executeJavaScript(`
        (() => {
          const links = Array.from(document.querySelectorAll('link[rel~="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]'))
            .map((link) => link.getAttribute('href'))
            .filter(Boolean)
          const candidate = links[0]
          if (candidate) {
            return new URL(candidate, window.location.href).toString()
          }
          return new URL('/favicon.ico', window.location.origin).toString()
        })()
      `, true)

      const normalizedFavicon = this.normalizeFaviconUrl(String(favicon || '').trim(), tab.url)
      if (!normalizedFavicon) return
      await this.updateTabFavicon(tab, normalizedFavicon)
      this.refreshPendingBookmarkFavicon(tab.id, normalizedFavicon)
      this.refreshBookmarkFavicon(tab.url, normalizedFavicon)
      this.refreshNewTabShortcutFavicon(tab.url, normalizedFavicon)
    } catch {
      // Ignore pages that block script execution or haven't finished exposing the DOM yet.
    }
  }

  private async updateTabFavicon(tab: Tab, favicon: string) {
    const nextFavicon = await this.cacheFaviconToLocalUrl(favicon) || favicon
    if (tab.favicon === nextFavicon) return
    tab.favicon = nextFavicon
    this.sendToUI('tab:updated', { id: tab.id, change: { favicon: nextFavicon } })
    this.updateHistoryFavicon(tab.url, nextFavicon)
  }

  private updateTabLoadingState(tab: Tab, loadingState: TabLoadingState) {
    if (tab.loadingState === loadingState) return
    tab.loadingState = loadingState
    this.sendToUI('tab:updated', { id: tab.id, change: { loadingState } })
  }

  private updateTabHoveredLink(tab: Tab, hoveredLinkUrl: string) {
    const nextHoveredLinkUrl = hoveredLinkUrl.trim()
    if ((tab.hoveredLinkUrl || '') === nextHoveredLinkUrl) return
    tab.hoveredLinkUrl = nextHoveredLinkUrl
    this.sendToUI('tab:updated', { id: tab.id, change: { hoveredLinkUrl: nextHoveredLinkUrl } })
  }

  private syncNavigationState(tab: Tab) {
    if (tab.view.webContents.isDestroyed()) return
    const canGoBack = tab.view.webContents.navigationHistory.canGoBack()
    const canGoForward = tab.view.webContents.navigationHistory.canGoForward()
    this.sendToUI('tab:updated', { id: tab.id, change: { canGoBack, canGoForward } })
  }

  private updateHistoryFavicon(url: string, favicon: string) {
    if (!url || !favicon || !this.shouldTrackHistory(url)) return
    if (!this.historyDatabase.updateByUrl(url, { favicon })) return
    this.broadcastHistoryUpdate()
  }

  private updateBookmarkFaviconByUrl(items: BookmarkItem[], url: string, favicon: string): boolean {
    const comparableUrl = this.toComparableBookmarkUrl(url)
    let changed = false
    for (const item of items) {
      if (item.type === 'bookmark') {
        const sameExactUrl = item.url === url
        const sameComparableUrl = comparableUrl !== null && this.toComparableBookmarkUrl(item.url) === comparableUrl
        if (!sameExactUrl && !sameComparableUrl) continue
        if (item.favicon === favicon) continue
        if (item.favicon && item.favicon !== this.defaultBookmarkFavicon) continue
        item.favicon = favicon
        item.updatedAt = Date.now()
        changed = true
        continue
      }

      if (this.updateBookmarkFaviconByUrl(item.children, url, favicon)) {
        item.updatedAt = Date.now()
        changed = true
      }
    }
    return changed
  }

  private persistBookmarks() {
    saveBookmarksToDisk(this.bookmarksStoragePath, this.bookmarkItems)
    this.sendToUI('browser:bookmarks:update', this.getBookmarks())
  }

  private resolvePublicFileUrl(fileName: string) {
    const filePath = this.resolveAssetFilePath(fileName)
    return pathToFileURL(filePath).toString()
  }

  private getInternalPageFavicon(url: string) {
    const key = getInternalPageIconKey(url)
    if (!key) return undefined
    if (key === 'agent') {
      return this.resolvePublicFileUrl(INTERNAL_PAGE_AGENT_ICON_FILE_NAME)
    }
    return INTERNAL_PAGE_VECTOR_ICON_URLS[key]
  }

  private resolveAssetFilePath(fileName: string) {
    const candidates: string[] = []
    const appRoot = process.env.APP_ROOT
    if (appRoot) {
      candidates.push(path.join(appRoot, 'public', fileName))
    }
    candidates.push(path.join(this.publicPath, fileName))
    if (appRoot) {
      candidates.push(path.join(appRoot, 'dist', fileName))
    }

    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return candidate
      }
    }

    return candidates[0]
  }

  private isSupportedNavigationUrl(url: string) {
    const lower = url.toLowerCase()
    return (
      lower === 'about:blank' ||
      lower.startsWith('http:') ||
      lower.startsWith('https:') ||
      lower.startsWith('file:') ||
      lower.startsWith('data:') ||
      lower.startsWith('bret://')
    )
  }

  private isBretInternalUrl(url: string) {
    return url.toLowerCase().startsWith('bret://')
  }

  private isDownloadsPageUrl(url: string) {
    return url.toLowerCase().startsWith('bret://downloads')
  }

  private isHistoryPageUrl(url: string) {
    return url.toLowerCase().startsWith('bret://history')
  }

  private isSettingsPageUrl(url: string) {
    return url.toLowerCase().startsWith('bret://settings')
  }

  private isAgentPageUrl(url: string) {
    return url.toLowerCase().startsWith('bret://agent')
  }

  private findAgentPageTab(excludeTabId?: number) {
    return Array.from(this.tabs.values()).find((tab) => (
      tab.id !== excludeTabId &&
      this.isAgentPageUrl(tab.url) &&
      !this.isViewDestroyed(tab.view)
    ))
  }

  private hasAgentLaunchPrompt(url: string) {
    try {
      return new URL(url).searchParams.has('prompt')
    } catch {
      return false
    }
  }

  private isErrorPageUrl(url: string) {
    return url.toLowerCase().endsWith('/bret-error.html')
  }

  private isNewTabPageUrl(url: string) {
    return url.toLowerCase().endsWith('/new-tab.html') || url.toLowerCase().startsWith('bret://newtab')
  }

  private isHttpLikeUrl(url: string) {
    if (!url) return false
    const lower = url.toLowerCase()
    return lower.startsWith('http://') || lower.startsWith('https://')
  }

  private getResolvedBrowserLanguage(): 'en' | 'zh-CN' {
    if (this.browserSettings.language === 'en' || this.browserSettings.language === 'zh-CN') {
      return this.browserSettings.language
    }
    return app.getLocale().toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
  }

  private getResolvedBrowserTheme(): 'light' | 'dark' {
    if (this.browserSettings.theme === 'light' || this.browserSettings.theme === 'dark') {
      return this.browserSettings.theme
    }
    return nativeTheme.shouldUseDarkColors ? 'dark' : 'light'
  }

  private getNavigationErrorTitle(kind: 'http' | 'network') {
    const language = this.getResolvedBrowserLanguage()
    if (kind === 'http') {
      return language === 'en' ? 'This page is not working' : '该网页无法正常运作'
    }
    return language === 'en' ? "This site can't be reached" : '无法访问此网站'
  }

  private getInternalPageTitle(url: string) {
    const lower = url.toLowerCase()
    const language = this.getResolvedBrowserLanguage()
    if (lower.startsWith('bret://downloads')) return language === 'en' ? 'Downloads' : '下载管理'
    if (lower.startsWith('bret://settings')) return language === 'en' ? 'Settings' : '设置'
    if (lower.startsWith('bret://history')) return language === 'en' ? 'History' : '历史记录'
    if (this.isAgentPageUrl(lower)) return language === 'en' ? 'Bret Agent' : 'Bret 助手'
    if (this.isNewTabPageUrl(lower)) return language === 'en' ? 'New Tab' : '新标签页'
    return null
  }

  private refreshInternalTabTitles() {
    for (const [id, tab] of this.tabs.entries()) {
      const internalTitle = this.getInternalPageTitle(tab.url)
      if (!internalTitle || internalTitle === tab.title) continue
      tab.title = internalTitle
      this.sendToUI('tab:updated', { id, change: { title: internalTitle } })
      this.updateHistoryTitle(tab.url, internalTitle, tab.favicon)
    }
  }

  private configuredHomePageUrl() {
    const homePage = this.browserSettings.homePage.trim()
    return homePage || DEFAULT_BROWSER_SETTINGS.homePage
  }

  private isBuiltinNewTabUrl(url: string) {
    try {
      const parsed = new URL(url.trim())
      return parsed.protocol === 'bret:' && parsed.hostname.toLowerCase() === 'newtab'
    } catch {
      return false
    }
  }

  private resolveTargetUrl(inputUrl: string): { loadUrl: string; displayUrl: string } {
    if (inputUrl.toLowerCase() === 'about:blank') {
      return { loadUrl: inputUrl, displayUrl: inputUrl }
    }

    if (this.isBuiltinNewTabUrl(inputUrl)) {
      return { loadUrl: this.newTabUrl, displayUrl: this.newTabUrl }
    }

    const internal = this.resolveInternalPageUrl(inputUrl)
    if (internal) {
      return internal
    }

    if (!/^(https?:\/\/|file:\/\/|data:|bret:\/\/)/i.test(inputUrl)) {
      const normalized = `https://${inputUrl}`
      return { loadUrl: normalized, displayUrl: normalized }
    }

    return { loadUrl: inputUrl, displayUrl: inputUrl }
  }

  private resolveInternalPageUrl(url: string): { loadUrl: string; displayUrl: string } | null {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return null
    }

    if (parsed.protocol.toLowerCase() !== 'bret:') {
      return null
    }

    const page = parsed.hostname.toLowerCase() as InternalPageName
    const fileName = INTERNAL_PAGE_FILE_MAP[page]
    if (!fileName) {
      return null
    }

    const params = new URLSearchParams(parsed.searchParams)
    if (page === 'downloads') {
      this.applyDownloadsAction(params)
    }
    if (page === 'history') {
      this.applyHistoryAction(params)
    }
    if (page === 'settings') {
      this.applySettingsAction(params)
    }

    const normalizedSearch = params.toString()
    const search = normalizedSearch ? `?${normalizedSearch}` : ''
    const displayUrl = `bret://${page}${search}${parsed.hash || ''}`
    const devServerUrl = process.env.VITE_DEV_SERVER_URL?.trim()
    const loadUrl = (page === 'agent' || page === 'settings') && devServerUrl
      ? new URL(`${fileName}${search}${parsed.hash || ''}`, devServerUrl.endsWith('/') ? devServerUrl : `${devServerUrl}/`).toString()
      : `${this.resolvePublicFileUrl(fileName)}${search}${parsed.hash || ''}`
    return { loadUrl, displayUrl }
  }

  private applyDownloadsAction(params: URLSearchParams) {
    const action = params.get('action')
    if (!action) return

    if (action === 'clear') {
      this.clearDownloadRecords()
    }

    if (action === 'remove') {
      const recordId = params.get('id')
      if (recordId) {
        this.removeDownloadRecord(recordId)
      }
    }

    params.delete('action')
    params.delete('id')
  }

  private applyHistoryAction(params: URLSearchParams) {
    const action = params.get('action')
    if (!action) return

    if (action === 'clear') {
      this.historyDatabase.clear()
    }

    if (action === 'remove') {
      const recordId = params.get('id')
      if (recordId) {
        this.historyDatabase.remove(recordId)
      }
    }

    params.delete('action')
    params.delete('id')
    this.broadcastHistoryUpdate()
  }

  private applySettingsAction(params: URLSearchParams) {
    const action = params.get('action')
    if (!action) return

    if (action === 'reset') {
      this.updateBrowserSettings({ ...DEFAULT_BROWSER_SETTINGS })
    }

    if (action === 'set') {
      const next: Partial<BrowserSettings> = {}
      const searchEngine = params.get('searchEngine')
      if (isSearchEngineKey(searchEngine)) {
        next.searchEngine = searchEngine
      }

      const homePage = params.get('homePage')
      if (typeof homePage === 'string') {
        next.homePage = homePage
      }

      if (params.has('documentConverterToolId')) {
        const documentConverterToolId = params.get('documentConverterToolId')
        next.documentConverterToolId = documentConverterToolId?.trim() || null
      }

      next.askBeforeDownload = parseBooleanParam(params.get('askBeforeDownload'), this.browserSettings.askBeforeDownload)
      next.sendDoNotTrack = parseBooleanParam(params.get('sendDoNotTrack'), this.browserSettings.sendDoNotTrack)
      next.blockThirdPartyCookies = parseBooleanParam(
        params.get('blockThirdPartyCookies'),
        this.browserSettings.blockThirdPartyCookies,
      )
      const language = params.get('language')
      if (isBrowserLanguage(language)) {
        next.language = language
      }
      const theme = params.get('theme')
      if (isBrowserTheme(theme)) {
        next.theme = theme
      }
      const bookmarksBarMode = params.get('bookmarksBarMode')
      if (isBookmarksBarMode(bookmarksBarMode)) {
        next.bookmarksBarMode = bookmarksBarMode
      }

      this.updateBrowserSettings(next)
    }

    params.delete('action')
    params.delete('searchEngine')
    params.delete('homePage')
    params.delete('documentConverterToolId')
    params.delete('askBeforeDownload')
    params.delete('sendDoNotTrack')
    params.delete('blockThirdPartyCookies')
    params.delete('language')
    params.delete('theme')
    params.delete('bookmarksBarMode')
  }

  private recordHistoryEntry(url: string, title?: string, favicon?: string) {
    if (!this.shouldTrackHistory(url)) return
    const normalizedUrl = String(url)
    this.historyDatabase.upsertVisit({
      url: normalizedUrl,
      title: title || normalizedUrl,
      favicon,
    })
    this.broadcastHistoryUpdate()
  }

  private updateHistoryTitle(url: string, title: string, favicon?: string) {
    if (!title || !this.shouldTrackHistory(url)) return
    if (!this.historyDatabase.updateByUrl(url, { title, favicon })) return
    this.broadcastHistoryUpdate()
  }

  private shouldTrackHistory(url: string) {
    if (!url) return false
    const lower = url.toLowerCase()
    if (lower.startsWith('bret://')) return false
    if (lower === 'about:blank') return false
    if (lower.startsWith('devtools://')) return false
    if (lower.startsWith('chrome://')) return false
    if (lower.endsWith('/new-tab.html')) return false
    return true
  }

  private toDisplayUrl(rawUrl: string) {
    const internalDevServerUrl = this.fromInternalDevServerUrl(rawUrl)
    if (internalDevServerUrl) return internalDevServerUrl
    const internalUrl = this.fromInternalFileUrl(rawUrl)
    return internalUrl ?? rawUrl
  }

  private fromInternalDevServerUrl(rawUrl: string): string | null {
    const devServerUrl = process.env.VITE_DEV_SERVER_URL?.trim()
    if (!devServerUrl) return null

    let parsed: URL
    let devBase: URL
    try {
      parsed = new URL(rawUrl)
      devBase = new URL(devServerUrl.endsWith('/') ? devServerUrl : `${devServerUrl}/`)
    } catch {
      return null
    }

    if (parsed.origin !== devBase.origin) return null
    for (const [page, fileName] of Object.entries(INTERNAL_PAGE_FILE_MAP)) {
      const internalPageUrl = new URL(fileName, devBase)
      if (parsed.pathname === internalPageUrl.pathname) {
        return `bret://${page}${parsed.search}${parsed.hash}`
      }
    }
    return null
  }

  private fromInternalFileUrl(rawUrl: string): string | null {
    let parsed: URL
    try {
      parsed = new URL(rawUrl)
    } catch {
      return null
    }

    if (parsed.protocol !== 'file:') return null

    let filePath = ''
    try {
      filePath = path.resolve(fileURLToPath(parsed))
    } catch {
      return null
    }

    for (const [page, fileName] of Object.entries(INTERNAL_PAGE_FILE_MAP)) {
      const internalPath = path.resolve(this.resolveAssetFilePath(fileName))
      if (filePath === internalPath) {
        return `bret://${page}${parsed.search}${parsed.hash}`
      }
    }
    return null
  }

  private getTabByWebContentsId(webContentsId: number | undefined) {
    if (typeof webContentsId !== 'number') return undefined
    const tabId = this.webContentsIdToTabId.get(webContentsId)
    if (!tabId) return undefined
    return this.tabs.get(tabId)
  }

  private ensureDownloadTracking() {
    if (this.downloadsHooked) return
    this.downloadsHooked = true

    session.defaultSession.on('will-download', (_event, item) => {
      this.contextMenuService.prepareWillDownload(item, this.browserSettings.askBeforeDownload)
      this.trackDownloadItem(item)
    })
  }

  private trackDownloadItem(item: DownloadItem) {
    const record: DownloadRecord = {
      id: `download-${this.nextDownloadRecordId++}`,
      url: item.getURL(),
      filename: item.getFilename(),
      savePath: item.getSavePath() || undefined,
      state: item.isPaused() ? 'paused' : 'in_progress',
      receivedBytes: item.getReceivedBytes(),
      totalBytes: item.getTotalBytes(),
      startedAt: Date.now(),
    }

    this.dismissedDownloadRecordIds.delete(record.id)
    this.downloadRecords.unshift(record)
    this.downloadDatabase.upsert(record)
    this.broadcastDownloadsUpdate()

    item.on('updated', (_, state) => {
      if (this.dismissedDownloadRecordIds.has(record.id)) return
      record.receivedBytes = item.getReceivedBytes()
      record.totalBytes = item.getTotalBytes()
      record.state = state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'in_progress'
      this.downloadDatabase.upsert(record)
      this.broadcastDownloadsUpdate()
    })

    item.once('done', (_, state) => {
      if (this.dismissedDownloadRecordIds.has(record.id)) return
      record.receivedBytes = item.getReceivedBytes()
      record.totalBytes = item.getTotalBytes()
      record.savePath = item.getSavePath() || record.savePath
      record.completedAt = Date.now()
      if (state === 'completed') record.state = 'completed'
      if (state === 'cancelled') record.state = 'cancelled'
      if (state === 'interrupted') record.state = 'interrupted'
      this.downloadDatabase.upsert(record)
      this.broadcastDownloadsUpdate()
    })
  }

  private broadcastDownloadsUpdate() {
    this.sendToUI('browser:downloads:state-update', this.getDownloadUiState())
    for (const tab of this.tabs.values()) {
      this.syncDownloadsToTab(tab)
    }
  }

  private syncDownloadsToTab(tab: Tab) {
    if (!this.isDownloadsPageUrl(tab.url)) return

    const script = `
      window.dispatchEvent(new CustomEvent('bret:downloads:update'));
    `

    tab.view.webContents.executeJavaScript(script, true).catch(() => {
      // 忽略页面尚未就绪导致的注入失败
    })
  }

  private broadcastHistoryUpdate() {
    this.sendToUI('browser:history:update', this.getHistoryRecords())
    for (const tab of this.tabs.values()) {
      this.syncHistoryToTab(tab)
    }
  }

  private syncHistoryToTab(tab: Tab) {
    if (!this.isHistoryPageUrl(tab.url)) return

    const script = `
      window.dispatchEvent(new CustomEvent('bret:history:update'));
    `

    tab.view.webContents.executeJavaScript(script, true).catch(() => {
      // 忽略页面尚未就绪导致的注入失败
    })
  }

  private broadcastSettingsUpdate() {
    this.applyWindowBackgroundColor()
    this.sendToUI('browser:settings:update', this.browserSettings)
    for (const tab of this.tabs.values()) {
      this.applyViewBackgroundColor(tab.view)
      this.syncSettingsToTab(tab)
    }
  }

  private syncSettingsToTab(tab: Tab) {
    if (
      !this.isSettingsPageUrl(tab.url) &&
      !this.isNewTabPageUrl(tab.url) &&
      !this.isDownloadsPageUrl(tab.url) &&
      !this.isHistoryPageUrl(tab.url) &&
      !this.isAgentPageUrl(tab.url) &&
      !this.isErrorPageUrl(tab.url)
    ) return

    const payload = JSON.stringify({
      ...this.browserSettings,
      resolvedTheme: this.getResolvedBrowserTheme(),
    }).replace(/</g, '\\u003c')
    const script = `
      window.__BRET_SETTINGS__ = ${payload};
      window.dispatchEvent(new CustomEvent('bret:settings:update', { detail: window.__BRET_SETTINGS__ }));
    `

    tab.view.webContents.executeJavaScript(script, true).catch(() => {
      // 忽略页面尚未就绪导致的注入失败
    })
  }

  private ensureNetworkLogging() {
    if (this.networkHooked) return
    this.networkHooked = true
    const webRequest = session.defaultSession.webRequest
    webRequest.onCompleted((details) => {
      this.pushNetworkLog(details.webContentsId, {
        url: details.url,
        method: details.method,
        statusCode: details.statusCode,
        resourceType: details.resourceType,
        fromCache: details.fromCache,
        timestamp: Date.now(),
      })

      if (
        details.resourceType === 'mainFrame' &&
        this.isHttpLikeUrl(details.url) &&
        this.navigationErrorRenderer.shouldRenderHttpStatusError(details.statusCode)
      ) {
        const tab = this.getTabByWebContentsId(details.webContentsId)
        if (!tab) return
        if (tab.view.webContents.isDestroyed()) return
        if (tab.view.webContents.getURL() !== details.url) return

        const statusText = this.navigationErrorRenderer.extractHttpStatusText(
          details.statusCode,
          typeof (details as { statusLine?: unknown }).statusLine === 'string'
            ? (details as { statusLine?: string }).statusLine
            : undefined,
        )

        tab.title = `HTTP ${details.statusCode}`
        tab.loadingState = 'failed'
        const displayUrl = this.toDisplayUrl(details.url)
        tab.url = displayUrl
        this.sendToUI('tab:updated', { id: tab.id, change: { title: tab.title, url: displayUrl, loadingState: 'failed' } })

        void this.navigationErrorRenderer.render(tab, {
          kind: 'http',
          url: details.url,
          statusCode: details.statusCode,
          statusText,
        }, {
          language: this.getResolvedBrowserLanguage(),
          theme: this.getResolvedBrowserTheme(),
        })
      }
    })
    webRequest.onErrorOccurred((details) => {
      this.pushNetworkLog(details.webContentsId, {
        url: details.url,
        method: details.method,
        error: details.error,
        resourceType: details.resourceType,
        fromCache: details.fromCache,
        timestamp: Date.now(),
      })
    })
  }

  private pushConsoleLog(tabId: number, entry: ConsoleMessageEntry) {
    const list = this.consoleLogs.get(tabId)
    if (!list) return
    list.push(entry)
    if (list.length > this.maxLogEntries) {
      list.splice(0, list.length - this.maxLogEntries)
    }
  }

  private pushNetworkLog(webContentsId: number | undefined, entry: NetworkRequestEntry) {
    if (typeof webContentsId !== 'number') return
    const tabId = this.webContentsIdToTabId.get(webContentsId)
    if (!tabId) return
    const list = this.networkLogs.get(tabId)
    if (!list) return
    list.push(entry)
    if (list.length > this.maxLogEntries) {
      list.splice(0, list.length - this.maxLogEntries)
    }
  }

  private normalizeConsoleLevel(level: number | string): ConsoleMessageEntry['level'] {
    if (typeof level === 'string') {
      const lower = level.toLowerCase()
      if (lower === 'warning') return 'warning'
      if (lower === 'error') return 'error'
      if (lower === 'debug') return 'debug'
      return 'info'
    }
    if (level === 0) return 'debug'
    if (level === 2) return 'warning'
    if (level === 3) return 'error'
    return 'info'
  }
}
