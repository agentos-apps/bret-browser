import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react'
import type {
  BookmarksBarMode,
  BrowserLanguage,
  BrowserSettings,
  BrowserTheme,
  SearchEngineKey,
} from '../../shared/contracts/browserSettings'
import { BUILTIN_AGENTOS_SHORTCUT } from '../../shared/contracts/browserSettings'
import type { DocumentConverterToolOption } from '../../shared/contracts/documentConverterTool'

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

const COPY = {
  'zh-CN': {
    pageTitle: '浏览器设置',
    reload: '刷新',
    reset: '恢复默认',
    generalSectionTitle: '通用设置',
    searchEngineTitle: '搜索引擎',
    searchEngineDesc: '在地址栏中搜索时使用的引擎。',
    homePageTitle: '主页地址',
    homePageDesc: '打开新标签页或点击主页按钮时跳转的地址。',
    homePagePlaceholder: '例如：https://www.google.com',
    appearanceSectionTitle: '外观',
    languageTitle: '语言',
    languageDesc: '设置内置页面与浏览器界面的显示语言。',
    themeTitle: '主题',
    themeDesc: '在浅色、深色和系统主题之间切换。',
    bookmarksBarTitle: '收藏栏',
    bookmarksBarDesc: '控制打开页面时收藏栏的显示方式。',
    bookmarksBarAlways: '打开页面时保留收藏栏',
    bookmarksBarInternalOnly: '打开页面时隐藏收藏栏',
    toolsSectionTitle: '工具',
    documentConverterTitle: '文档转换',
    documentConverterDesc: '选择用于将文档转换为 Markdown 的 MarkItDown 工具。',
    documentConverterNone: '不启用',
    documentConverterUnavailableSelection: '已选择的工具（当前不可用）',
    toolAvailable: '可用',
    toolUnavailable: '不可用',
    toolChecking: '正在检查…',
    refreshTools: '刷新工具列表',
    privacySectionTitle: '隐私与下载',
    askBeforeDownloadTitle: '下载位置',
    askBeforeDownloadDesc: '每次下载前询问文件保存位置。',
    askBeforeDownloadLabel: '下载前询问保存位置',
    sendDoNotTrackTitle: 'Do Not Track',
    sendDoNotTrackDesc: '向网站发送不希望被跟踪的请求。',
    sendDoNotTrackLabel: '发送 “Do Not Track” 请求',
    blockThirdPartyCookiesTitle: '第三方 Cookie',
    blockThirdPartyCookiesDesc: '限制其他站点写入跨站 Cookie。',
    blockThirdPartyCookiesLabel: '阻止第三方 Cookie',
    statusSaveFailed: '保存失败：{message}',
    languageSystem: '跟随系统',
    languageEnglish: 'English',
    languageChinese: '中文',
    themeSystem: '跟随系统',
    themeLight: '浅色',
    themeDark: '深色',
    actionFailed: '操作失败：{message}',
  },
  en: {
    pageTitle: 'Browser Settings',
    reload: 'Reload',
    reset: 'Reset',
    generalSectionTitle: 'General',
    searchEngineTitle: 'Search Engine',
    searchEngineDesc: 'Choose the engine used for address bar searches.',
    homePageTitle: 'Homepage',
    homePageDesc: 'Open this address when you open a new tab or click the home button.',
    homePagePlaceholder: 'Example: https://www.google.com',
    appearanceSectionTitle: 'Appearance',
    languageTitle: 'Language',
    languageDesc: 'Choose the display language for built-in pages and browser UI.',
    themeTitle: 'Theme',
    themeDesc: 'Switch between light, dark, and system appearance.',
    bookmarksBarTitle: 'Bookmarks Bar',
    bookmarksBarDesc: 'Control when the bookmarks bar stays visible while browsing.',
    bookmarksBarAlways: 'Keep bookmarks bar visible on pages',
    bookmarksBarInternalOnly: 'Hide bookmarks bar on web pages',
    toolsSectionTitle: 'Tools',
    documentConverterTitle: 'Document Converter',
    documentConverterDesc: 'Choose the MarkItDown tool used to convert documents to Markdown.',
    documentConverterNone: 'Disabled',
    documentConverterUnavailableSelection: 'Selected tool (currently unavailable)',
    toolAvailable: 'Available',
    toolUnavailable: 'Unavailable',
    toolChecking: 'Checking…',
    refreshTools: 'Refresh tool list',
    privacySectionTitle: 'Privacy & Downloads',
    askBeforeDownloadTitle: 'Download Location',
    askBeforeDownloadDesc: 'Ask where each file should be saved before downloading.',
    askBeforeDownloadLabel: 'Ask where to save files',
    sendDoNotTrackTitle: 'Do Not Track',
    sendDoNotTrackDesc: 'Send websites a request not to track your browsing.',
    sendDoNotTrackLabel: 'Send a “Do Not Track” request',
    blockThirdPartyCookiesTitle: 'Third-party Cookies',
    blockThirdPartyCookiesDesc: 'Limit cross-site cookies written by other websites.',
    blockThirdPartyCookiesLabel: 'Block third-party cookies',
    statusSaveFailed: 'Save failed: {message}',
    languageSystem: 'Follow system',
    languageEnglish: 'English',
    languageChinese: '中文',
    themeSystem: 'Follow system',
    themeLight: 'Light',
    themeDark: 'Dark',
    actionFailed: 'Action failed: {message}',
  },
} as const

type Language = keyof typeof COPY
type CopyKey = keyof typeof COPY.en

function resolveLanguage(language: BrowserLanguage): Language {
  if (language === 'en' || language === 'zh-CN') return language
  return navigator.language.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
}

function resolveTheme(theme: BrowserTheme, systemTheme: 'light' | 'dark') {
  return theme === 'light' || theme === 'dark' ? theme : systemTheme
}

function mergeSettings(incoming?: Partial<BrowserSettings> | null): BrowserSettings {
  return {
    ...DEFAULT_SETTINGS,
    ...incoming,
    newTabShortcuts: incoming?.newTabShortcuts ?? DEFAULT_SETTINGS.newTabShortcuts,
  }
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

type SettingCardProps = {
  title: string
  description: string
  htmlFor?: string
  children: ReactNode
}

function SettingCard({ title, description, htmlFor, children }: SettingCardProps) {
  const heading = htmlFor
    ? <label className="text-[15px] font-semibold text-[var(--text)]" htmlFor={htmlFor}>{title}</label>
    : <div className="text-[15px] font-semibold text-[var(--text)]">{title}</div>

  return (
    <article className="flex min-h-[164px] flex-col justify-between gap-6 bg-[var(--surface)] p-5 sm:p-6">
      <div>
        {heading}
        <p className="mt-1.5 max-w-xl text-[13px] leading-5 text-[var(--text-soft)]">{description}</p>
      </div>
      {children}
    </article>
  )
}

type SettingsSectionProps = {
  title: string
  children: ReactNode
}

function SettingsSection({ title, children }: SettingsSectionProps) {
  return (
    <section className="mb-8">
      <h2 className="mb-3 px-0.5 text-lg font-semibold tracking-[-0.01em] text-[var(--text)]">{title}</h2>
      <div className="settings-grid overflow-hidden rounded-[22px] border border-[var(--line)] bg-[var(--line)] shadow-[var(--shadow-md)]">
        {children}
      </div>
    </section>
  )
}

const controlClassName = 'h-11 w-full rounded-xl border border-[var(--line)] bg-[var(--surface-alt)] px-3.5 text-sm text-[var(--text)] outline-none transition focus:border-[var(--primary)] focus:bg-[var(--surface)] focus:shadow-[var(--shadow-focus)]'

type SelectControlProps = SelectHTMLAttributes<HTMLSelectElement> & {
  wrapperClassName?: string
}

function SelectControl({ children, className = '', wrapperClassName = '', ...props }: SelectControlProps) {
  return (
    <div className={`relative ${wrapperClassName}`}>
      <select className={`${controlClassName} appearance-none pr-11 ${className}`} {...props}>
        {children}
      </select>
      <svg
        className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-soft)]"
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden="true"
      >
        <path d="m6 8 4 4 4-4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  )
}

export default function SettingsApp() {
  const initialSettings = mergeSettings(window.__BRET_SETTINGS__)
  const [settings, setSettings] = useState(initialSettings)
  const [homePageDraft, setHomePageDraft] = useState(initialSettings.homePage)
  const [status, setStatus] = useState('')
  const [saving, setSaving] = useState(false)
  const [documentConverterTools, setDocumentConverterTools] = useState<DocumentConverterToolOption[]>([])
  const [toolsLoading, setToolsLoading] = useState(true)
  const [toolsUnavailable, setToolsUnavailable] = useState(false)
  const [systemTheme, setSystemTheme] = useState<'light' | 'dark'>(() =>
    window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  )

  const language = resolveLanguage(settings.language)
  const copy = COPY[language]
  const t = useCallback((key: CopyKey, params?: Record<string, string>) => {
    const template = copy[key]
    return String(template).replace(/\{(\w+)}/g, (_match, token: string) => params?.[token] ?? '')
  }, [copy])

  const resolvedTheme = useMemo(
    () => resolveTheme(settings.theme, systemTheme),
    [settings.theme, systemTheme],
  )

  useEffect(() => {
    document.documentElement.lang = language
    document.documentElement.dataset.theme = resolvedTheme
    document.documentElement.style.colorScheme = resolvedTheme
    try {
      window.localStorage.setItem('bret-resolved-theme', resolvedTheme)
    } catch {}
  }, [language, resolvedTheme])

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const handleSystemThemeChange = (event: MediaQueryListEvent) => {
      setSystemTheme(event.matches ? 'dark' : 'light')
    }
    media.addEventListener('change', handleSystemThemeChange)
    return () => media.removeEventListener('change', handleSystemThemeChange)
  }, [])

  const refreshDocumentConverterTools = useCallback(async () => {
    setToolsLoading(true)
    setToolsUnavailable(false)
    try {
      const tools = await window.browserAPI?.listDocumentConverterTools()
      const nextTools = Array.isArray(tools) ? tools : []
      setDocumentConverterTools(nextTools)
      setToolsUnavailable(nextTools.length === 0)
    } catch {
      setDocumentConverterTools([])
      setToolsUnavailable(true)
    } finally {
      setToolsLoading(false)
    }
  }, [])

  useEffect(() => {
    void refreshDocumentConverterTools()
  }, [refreshDocumentConverterTools])

  useEffect(() => {
    const handleSettingsUpdate = (event: Event) => {
      const incoming = (event as CustomEvent<BrowserSettings>).detail
      if (!incoming) return
      const next = mergeSettings(incoming)
      setSettings(next)
      setHomePageDraft(next.homePage)
    }
    window.addEventListener('bret:settings:update', handleSettingsUpdate)
    return () => window.removeEventListener('bret:settings:update', handleSettingsUpdate)
  }, [])

  const persist = useCallback(async (patch: Partial<BrowserSettings>) => {
    setStatus('')
    setSettings((current) => ({ ...current, ...patch }))
    setSaving(true)
    try {
      const result = await window.browserAPI?.updateSettings(patch)
      if (result) {
        const next = mergeSettings(result)
        setSettings(next)
        setHomePageDraft(next.homePage)
      }
    } catch (error) {
      setStatus(t('statusSaveFailed', { message: errorMessage(error) }))
    } finally {
      setSaving(false)
    }
  }, [t])

  const saveHomePage = useCallback(() => {
    const next = homePageDraft.trim() || DEFAULT_SETTINGS.homePage
    setHomePageDraft(next)
    if (next !== settings.homePage) void persist({ homePage: next })
  }, [homePageDraft, persist, settings.homePage])

  const resetSettings = useCallback(async () => {
    setStatus('')
    setSaving(true)
    try {
      const result = await window.browserAPI?.updateSettings(DEFAULT_SETTINGS)
      const next = mergeSettings(result ?? DEFAULT_SETTINGS)
      setSettings(next)
      setHomePageDraft(next.homePage)
    } catch (error) {
      setStatus(t('actionFailed', { message: errorMessage(error) }))
    } finally {
      setSaving(false)
    }
  }, [t])

  const selectedDocumentConverter = settings.documentConverterToolId
    ? documentConverterTools.find((tool) => tool.id === settings.documentConverterToolId)
    : null
  const selectedDocumentConverterUnavailable = Boolean(
    settings.documentConverterToolId && !selectedDocumentConverter && !toolsLoading,
  )

  return (
    <main className="mx-auto min-h-full w-full max-w-[1240px] px-4 py-5 sm:px-6 sm:py-7 lg:px-8 lg:py-9">
      <header className="mb-7 flex flex-col gap-5 rounded-[22px] border border-[var(--line)] bg-[var(--surface)] px-5 py-6 shadow-[var(--shadow-md)] sm:flex-row sm:items-center sm:justify-between sm:px-7">
        <div>
          <h1 className="text-[26px] font-semibold tracking-[-0.025em] text-[var(--text)] sm:text-[28px]">{t('pageTitle')}</h1>
          <div className="mt-1 font-mono text-[13px] text-[var(--text-soft)]">bret://settings</div>
        </div>
        <div className="flex gap-2">
          <button
            className="h-10 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 text-[13px] font-medium text-[var(--text)] hover:bg-[var(--surface-alt)] disabled:opacity-50"
            disabled={saving}
            type="button"
            onClick={() => {
              setHomePageDraft(settings.homePage)
              setStatus('')
            }}
          >
            {t('reload')}
          </button>
          <button
            className="h-10 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 text-[13px] font-medium text-[var(--text)] hover:border-[var(--danger)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] disabled:opacity-50"
            disabled={saving}
            type="button"
            onClick={() => void resetSettings()}
          >
            {t('reset')}
          </button>
        </div>
      </header>

      <SettingsSection title={t('generalSectionTitle')}>
        <SettingCard title={t('searchEngineTitle')} description={t('searchEngineDesc')} htmlFor="searchEngine">
          <SelectControl
            id="searchEngine"
            value={settings.searchEngine}
            onChange={(event) => void persist({ searchEngine: event.target.value as SearchEngineKey })}
          >
            <option value="google">Google</option>
            <option value="bing">Bing</option>
            <option value="baidu">百度</option>
          </SelectControl>
        </SettingCard>
        <SettingCard title={t('homePageTitle')} description={t('homePageDesc')} htmlFor="homePage">
          <input
            id="homePage"
            className={controlClassName}
            type="text"
            value={homePageDraft}
            placeholder={t('homePagePlaceholder')}
            onChange={(event) => setHomePageDraft(event.target.value)}
            onBlur={saveHomePage}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur()
              if (event.key === 'Escape') {
                setHomePageDraft(settings.homePage)
                event.currentTarget.blur()
              }
            }}
          />
        </SettingCard>
      </SettingsSection>

      <SettingsSection title={t('appearanceSectionTitle')}>
        <SettingCard title={t('languageTitle')} description={t('languageDesc')} htmlFor="language">
          <SelectControl
            id="language"
            value={settings.language}
            onChange={(event) => void persist({ language: event.target.value as BrowserLanguage })}
          >
            <option value="system">{t('languageSystem')}</option>
            <option value="en">{t('languageEnglish')}</option>
            <option value="zh-CN">{t('languageChinese')}</option>
          </SelectControl>
        </SettingCard>
        <SettingCard title={t('themeTitle')} description={t('themeDesc')} htmlFor="theme">
          <SelectControl
            id="theme"
            value={settings.theme}
            onChange={(event) => void persist({ theme: event.target.value as BrowserTheme })}
          >
            <option value="system">{t('themeSystem')}</option>
            <option value="light">{t('themeLight')}</option>
            <option value="dark">{t('themeDark')}</option>
          </SelectControl>
        </SettingCard>
        <SettingCard title={t('bookmarksBarTitle')} description={t('bookmarksBarDesc')} htmlFor="bookmarksBarMode">
          <SelectControl
            id="bookmarksBarMode"
            value={settings.bookmarksBarMode}
            onChange={(event) => void persist({ bookmarksBarMode: event.target.value as BookmarksBarMode })}
          >
            <option value="always">{t('bookmarksBarAlways')}</option>
            <option value="internal-only">{t('bookmarksBarInternalOnly')}</option>
          </SelectControl>
        </SettingCard>
      </SettingsSection>

      <SettingsSection title={t('toolsSectionTitle')}>
        <SettingCard
          title={t('documentConverterTitle')}
          description={t('documentConverterDesc')}
          htmlFor="documentConverterTool"
        >
          <div>
            <div className="flex items-center gap-2">
              <SelectControl
                id="documentConverterTool"
                wrapperClassName="min-w-0 flex-1"
                value={settings.documentConverterToolId ?? ''}
                disabled={toolsLoading || (documentConverterTools.length === 0 && !settings.documentConverterToolId)}
                onChange={(event) => void persist({ documentConverterToolId: event.target.value || null })}
              >
                <option value="">{t('documentConverterNone')}</option>
                {selectedDocumentConverterUnavailable && (
                  <option value={settings.documentConverterToolId || ''} disabled>
                    {t('documentConverterUnavailableSelection')}
                  </option>
                )}
                {documentConverterTools.map((tool) => (
                  <option key={tool.id} value={tool.id}>{tool.label}</option>
                ))}
              </SelectControl>
              <button
                type="button"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-alt)] disabled:cursor-wait disabled:opacity-50"
                aria-label={t('refreshTools')}
                title={t('refreshTools')}
                disabled={toolsLoading}
                onClick={() => void refreshDocumentConverterTools()}
              >
                <svg className={toolsLoading ? 'h-5 w-5 animate-spin' : 'h-5 w-5'} viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M20 11a8 8 0 1 0-2.34 5.66M20 4v7h-7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </div>
            <div className={`mt-3 flex items-center gap-2 text-[13px] ${
              toolsLoading
                ? 'text-[var(--text-soft)]'
                : toolsUnavailable || selectedDocumentConverterUnavailable
                  ? 'text-[var(--danger)]'
                  : 'text-[var(--accent)]'
            }`}>
              <span className="h-2 w-2 rounded-full bg-current" aria-hidden="true" />
              <span>{
                toolsLoading
                  ? t('toolChecking')
                  : toolsUnavailable || selectedDocumentConverterUnavailable
                    ? t('toolUnavailable')
                    : t('toolAvailable')
              }</span>
            </div>
          </div>
        </SettingCard>
      </SettingsSection>

      <SettingsSection title={t('privacySectionTitle')}>
        <SettingCard title={t('askBeforeDownloadTitle')} description={t('askBeforeDownloadDesc')}>
          <Toggle
            checked={settings.askBeforeDownload}
            label={t('askBeforeDownloadLabel')}
            onChange={(checked) => void persist({ askBeforeDownload: checked })}
          />
        </SettingCard>
        <SettingCard title={t('sendDoNotTrackTitle')} description={t('sendDoNotTrackDesc')}>
          <Toggle
            checked={settings.sendDoNotTrack}
            label={t('sendDoNotTrackLabel')}
            onChange={(checked) => void persist({ sendDoNotTrack: checked })}
          />
        </SettingCard>
        <SettingCard title={t('blockThirdPartyCookiesTitle')} description={t('blockThirdPartyCookiesDesc')}>
          <Toggle
            checked={settings.blockThirdPartyCookies}
            label={t('blockThirdPartyCookiesLabel')}
            onChange={(checked) => void persist({ blockThirdPartyCookies: checked })}
          />
        </SettingCard>
      </SettingsSection>

      <div className="min-h-6 px-1 text-[13px] text-[var(--danger)]" aria-live="polite">{status}</div>
    </main>
  )
}

type ToggleProps = {
  checked: boolean
  label: string
  onChange: (checked: boolean) => void
}

function Toggle({ checked, label, onChange }: ToggleProps) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-[var(--line)] bg-[var(--surface-alt)] px-3.5 py-3 text-sm text-[var(--text)] transition hover:border-[var(--line-strong)]">
      <span>{label}</span>
      <input
        className="peer sr-only"
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="relative h-6 w-11 shrink-0 rounded-full bg-[var(--line-strong)] transition peer-checked:bg-[var(--primary)] peer-focus-visible:shadow-[var(--shadow-focus)] after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:after:translate-x-5" aria-hidden="true" />
    </label>
  )
}
