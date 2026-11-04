import React, { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { BUILTIN_AGENTOS_SHORTCUT } from '../../shared/contracts/browserSettings'
import type { BrowserLanguage, BrowserSettings, BrowserTheme } from '../../shared/contracts/browserSettings'

const DEFAULT_SETTINGS: BrowserSettings = {
  searchEngine: 'google',
  homePage: 'bret://newtab',
  documentConverterToolId: null,
  askBeforeDownload: false,
  sendDoNotTrack: true,
  blockThirdPartyCookies: false,
  language: 'system',
  theme: 'system',
  bookmarksBarMode: 'always',
  newTabShortcuts: [
    { ...BUILTIN_AGENTOS_SHORTCUT },
    { id: 'bret', name: 'Bret', url: 'bret://agent' },
  ],
}

const TRANSLATIONS = {
  en: {
    'appMenu.newTab': 'New Tab',
    'appMenu.history': 'History',
    'appMenu.downloads': 'Downloads',
    'appMenu.settings': 'Settings',
    'appMenu.reconnectAgentOS': 'Reconnect AgentOS',
    'userMenu.scriptRecording': 'Script Recording',
    'userMenu.scriptRecordingLoading': 'Recording...',
    'userMenu.tools': 'Tools',
    'userMenu.downloads': 'Downloads',
    'userMenu.history': 'History',
    'userMenu.settings': 'Settings',
    'userMenu.workspace': 'Bret Workspace',
    'userMenu.logout': 'Sign Out',
    'bookmark.add': 'Add to bookmarks bar',
    'bookmark.remove': 'Remove bookmark',
    'header.websiteIcon': 'Website icon',
    'header.newTab': 'New Tab',
    'header.closeTab': 'Close Tab',
    'header.back': 'Back',
    'header.forward': 'Forward',
    'header.reload': 'Reload',
    'header.home': 'Home',
    'header.downloads': 'Downloads',
    'header.downloadsIdle': 'Open downloads',
    'header.downloadsInProgress': '{count} download in progress',
    'header.downloadsInProgress_other': '{count} downloads in progress',
    'header.downloadsFinished': 'Download finished: {filename}',
    'header.assistant': 'Browser Assistant',
    'header.assistantConnected': 'AgentOS connected',
    'header.assistantReconnecting': 'Reconnecting to AgentOS...',
    'header.assistantDisconnected': 'AgentOS disconnected',
    'downloadsBubble.title': 'Downloads',
    'downloadsBubble.openDownloads': 'Open downloads page',
    'downloadsBubble.allDownloads': 'All downloads',
    'downloadsBubble.empty': 'No recent downloads yet',
    'downloadsBubble.showInFolder': 'Show in folder',
    'downloadsBubble.openFile': 'Open file',
    'downloadsBubble.remove': 'Remove from list',
    'downloadsBubble.downloading': 'Downloading…',
    'downloadsBubble.paused': 'Paused',
    'downloadsBubble.completed': 'Completed',
    'downloadsBubble.cancelled': 'Cancelled',
    'downloadsBubble.interrupted': 'Interrupted',
    'downloadsBubble.unknownSize': 'Unknown size',
    'bookmarkBar.emptyHint': 'Right-click here to add a page or a folder',
    'bookmarksMenu.emptyFolder': 'Folder is empty',
    'bookmarksMenu.addPage': 'Add Page',
    'bookmarksMenu.addCurrentPage': 'Add current page',
    'bookmarksMenu.addFolder': 'Add Folder',
    'bookmarksMenu.openAll': 'Open All Bookmarks',
    'bookmarksMenu.addCurrentPageToFolder': 'Add Current Page to This Folder',
    'bookmarksMenu.addFolderToFolder': 'Add Folder Here',
    'bookmarksMenu.renameFolder': 'Rename Folder',
    'bookmarksMenu.deleteFolder': 'Delete Folder',
    'bookmarksMenu.open': 'Open',
    'bookmarksMenu.openInNewTab': 'Open in new tab',
    'bookmarksMenu.edit': 'Edit',
    'bookmarksMenu.rename': 'Rename',
    'bookmarksMenu.delete': 'Delete',
    'bookmarksMenu.editDialog': 'Edit bookmark',
    'bookmarksMenu.addDialog': 'Add',
    'bookmarksMenu.renameDialog': 'Rename',
    'bookmarksMenu.addFolderDialog': 'Add folder',
    'bookmarksMenu.nameField': 'Name',
    'bookmarksMenu.urlField': 'Address',
    'bookmarksMenu.cancel': 'Cancel',
    'bookmarksMenu.confirm': 'Confirm',
    'bookmarksMenu.newFolder': 'New folder',
    'bookmarksMenu.deleteConfirmFolder': 'Delete "{title}" folder?',
    'bookmarksMenu.deleteConfirmBookmark': 'Delete "{title}" bookmark?',
    'omniboxMenu.copy': 'Copy',
    'omniboxMenu.paste': 'Paste',
    'omnibox.directAccess': 'Direct access',
    'omnibox.searchLabel': 'Search "{query}"',
    'omnibox.searchMeta': 'Search with {engine}',
    'omnibox.domainCompletion': 'Complete domain',
    'omnibox.secureConnection': 'Secure connection',
    'siteInfo.titleSecure': 'Connection is secure',
    'siteInfo.titleInsecure': 'Connection is not secure',
    'siteInfo.titleNeutral': 'Site information',
    'siteInfo.titleInternal': 'Local page',
    'siteInfo.summaryUnavailable': 'Security information is unavailable for this page.',
    'siteInfo.labelSite': 'Site',
    'siteInfo.labelIssuedTo': 'Issued to',
    'siteInfo.labelIssuedBy': 'Issued by',
    'siteInfo.labelValidFrom': 'Valid from',
    'siteInfo.labelValidTo': 'Valid to',
    'siteInfo.labelProtocol': 'Protocol',
    'siteInfo.labelCipher': 'Cipher',
    'siteInfo.labelMixedContent': 'Insecure content',
    'siteInfo.mixedNone': 'None',
    'siteInfo.mixedDisplayed': 'Displayed',
    'siteInfo.mixedRan': 'Executed',
    'siteInfo.mixedUnknown': 'Unknown',
    'siteInfo.labelIssues': 'Warnings',
    'omnibox.placeholder': 'Search or enter address',
  },
  'zh-CN': {
    'appMenu.newTab': '新建标签页',
    'appMenu.history': '历史记录',
    'appMenu.downloads': '下载',
    'appMenu.settings': '设置',
    'appMenu.reconnectAgentOS': '重新连接 AgentOS',
    'userMenu.scriptRecording': '脚本录入',
    'userMenu.scriptRecordingLoading': '脚本录入中...',
    'userMenu.tools': '工具管理',
    'userMenu.downloads': '下载管理',
    'userMenu.history': '历史记录',
    'userMenu.settings': '偏好设置',
    'userMenu.workspace': 'Bret 工作区',
    'userMenu.logout': '退出登录',
    'bookmark.add': '收藏到收藏栏',
    'bookmark.remove': '取消收藏',
    'header.websiteIcon': '网站图标',
    'header.newTab': '新标签页',
    'header.closeTab': '关闭标签页',
    'header.back': '后退',
    'header.forward': '前进',
    'header.reload': '刷新',
    'header.home': '主页',
    'header.downloads': '下载',
    'header.downloadsIdle': '打开下载',
    'header.downloadsInProgress': '{count} 个下载进行中',
    'header.downloadsInProgress_other': '{count} 个下载进行中',
    'header.downloadsFinished': '下载完成：{filename}',
    'header.assistant': '浏览器助手',
    'header.assistantConnected': 'AgentOS 已连接',
    'header.assistantReconnecting': 'AgentOS 重连中...',
    'header.assistantDisconnected': 'AgentOS 已断开',
    'downloadsBubble.title': '下载',
    'downloadsBubble.openDownloads': '打开下载页面',
    'downloadsBubble.allDownloads': '所有下载',
    'downloadsBubble.empty': '暂无最近下载',
    'downloadsBubble.showInFolder': '在文件夹中显示',
    'downloadsBubble.openFile': '打开文件',
    'downloadsBubble.remove': '从列表移除',
    'downloadsBubble.downloading': '下载中…',
    'downloadsBubble.paused': '已暂停',
    'downloadsBubble.completed': '已完成',
    'downloadsBubble.cancelled': '已取消',
    'downloadsBubble.interrupted': '已中断',
    'downloadsBubble.unknownSize': '大小未知',
    'bookmarkBar.emptyHint': '右键此处可添加页面或文件夹',
    'bookmarksMenu.emptyFolder': '文件夹为空',
    'bookmarksMenu.addPage': '添加页面',
    'bookmarksMenu.addCurrentPage': '添加当前页面',
    'bookmarksMenu.addFolder': '添加文件夹',
    'bookmarksMenu.openAll': '打开全部书签',
    'bookmarksMenu.addCurrentPageToFolder': '添加当前页面到此文件夹',
    'bookmarksMenu.addFolderToFolder': '在此文件夹中添加文件夹',
    'bookmarksMenu.renameFolder': '重命名文件夹',
    'bookmarksMenu.deleteFolder': '删除文件夹',
    'bookmarksMenu.open': '打开',
    'bookmarksMenu.openInNewTab': '在新标签页打开',
    'bookmarksMenu.edit': '编辑',
    'bookmarksMenu.rename': '重命名',
    'bookmarksMenu.delete': '删除',
    'bookmarksMenu.editDialog': '编辑书签',
    'bookmarksMenu.addDialog': '添加',
    'bookmarksMenu.renameDialog': '重命名',
    'bookmarksMenu.addFolderDialog': '添加文件夹',
    'bookmarksMenu.nameField': '名称',
    'bookmarksMenu.urlField': '链接地址',
    'bookmarksMenu.cancel': '取消',
    'bookmarksMenu.confirm': '确定',
    'bookmarksMenu.newFolder': '新文件夹',
    'bookmarksMenu.deleteConfirmFolder': '删除“{title}”文件夹？',
    'bookmarksMenu.deleteConfirmBookmark': '删除“{title}”书签？',
    'omniboxMenu.copy': '复制',
    'omniboxMenu.paste': '粘贴',
    'omnibox.directAccess': '直接访问',
    'omnibox.searchLabel': '搜索“{query}”',
    'omnibox.searchMeta': '{engine} 搜索',
    'omnibox.domainCompletion': '补全域名',
    'omnibox.secureConnection': '安全连接',
    'siteInfo.titleSecure': '连接安全',
    'siteInfo.titleInsecure': '连接不安全',
    'siteInfo.titleNeutral': '站点信息',
    'siteInfo.titleInternal': '本地页面',
    'siteInfo.summaryUnavailable': '当前页面没有可用的安全信息。',
    'siteInfo.labelSite': '站点',
    'siteInfo.labelIssuedTo': '颁发给',
    'siteInfo.labelIssuedBy': '颁发者',
    'siteInfo.labelValidFrom': '生效时间',
    'siteInfo.labelValidTo': '到期时间',
    'siteInfo.labelProtocol': '协议',
    'siteInfo.labelCipher': '加密套件',
    'siteInfo.labelMixedContent': '不安全内容',
    'siteInfo.mixedNone': '无',
    'siteInfo.mixedDisplayed': '已显示',
    'siteInfo.mixedRan': '已执行',
    'siteInfo.mixedUnknown': '未知',
    'siteInfo.labelIssues': '警告',
    'omnibox.placeholder': '搜索或输入网址',
  },
} as const

type TranslationKey = keyof typeof TRANSLATIONS.en

type BrowserPreferencesContextValue = {
  settings: BrowserSettings
  language: Exclude<BrowserLanguage, 'system'>
  theme: Exclude<BrowserTheme, 'system'>
  t: (key: TranslationKey, params?: Record<string, string | number>) => string
}

const BrowserPreferencesContext = createContext<BrowserPreferencesContextValue | null>(null)

function resolveLanguage(language: BrowserLanguage): 'en' | 'zh-CN' {
  if (language === 'en' || language === 'zh-CN') return language
  return navigator.language.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
}

function resolveTheme(theme: BrowserTheme): 'light' | 'dark' {
  if (theme === 'light' || theme === 'dark') return theme
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function applyDocumentPreferences(language: 'en' | 'zh-CN', theme: 'light' | 'dark') {
  document.documentElement.lang = language
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
  try {
    window.localStorage.setItem('bret-resolved-theme', theme)
  } catch {
    // ignore storage failures
  }
}

function formatMessage(template: string, params?: Record<string, string | number>) {
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (_match, key) => String(params[key] ?? ''))
}

export function BrowserPreferencesProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<BrowserSettings>(DEFAULT_SETTINGS)
  const [systemThemeTick, setSystemThemeTick] = useState(0)

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const handleChange = () => setSystemThemeTick((value) => value + 1)
    media.addEventListener('change', handleChange)
    return () => media.removeEventListener('change', handleChange)
  }, [])

  useEffect(() => {
    const removeSettingsUpdate = window.shellEventAPI?.onSettingsUpdate((nextSettings) => {
      setSettings({ ...DEFAULT_SETTINGS, ...nextSettings })
    })
    window.shellEventAPI?.requestSettingsSync()
    return () => {
      removeSettingsUpdate?.()
    }
  }, [])

  const language = useMemo(() => resolveLanguage(settings.language), [settings.language])
  const theme = useMemo(() => resolveTheme(settings.theme), [settings.theme, systemThemeTick])

  useEffect(() => {
    applyDocumentPreferences(language, theme)
  }, [language, theme])

  const value = useMemo<BrowserPreferencesContextValue>(() => ({
    settings,
    language,
    theme,
    t: (key, params) => formatMessage(TRANSLATIONS[language][key], params),
  }), [language, settings, theme])

  return (
    <BrowserPreferencesContext.Provider value={value}>
      {children}
    </BrowserPreferencesContext.Provider>
  )
}

export function useBrowserPreferences() {
  const context = useContext(BrowserPreferencesContext)
  if (!context) {
    throw new Error('useBrowserPreferences must be used within BrowserPreferencesProvider')
  }
  return context
}

export function useI18n() {
  const { t, language } = useBrowserPreferences()
  return { t, language }
}
