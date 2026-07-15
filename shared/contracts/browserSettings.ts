export type SearchEngineKey = 'google' | 'bing' | 'baidu'

export type BrowserLanguage = 'system' | 'en' | 'zh-CN'

export type BrowserTheme = 'system' | 'light' | 'dark'

export type BookmarksBarMode = 'always' | 'internal-only'

export type NewTabShortcut = {
  id: string
  name: string
  url: string
  favicon?: string
}

export type BrowserSettings = {
  searchEngine: SearchEngineKey
  homePage: string
  documentConverterToolId: string | null
  askBeforeDownload: boolean
  sendDoNotTrack: boolean
  blockThirdPartyCookies: boolean
  language: BrowserLanguage
  theme: BrowserTheme
  bookmarksBarMode: BookmarksBarMode
  newTabShortcuts: NewTabShortcut[]
}
