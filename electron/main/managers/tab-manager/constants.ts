import type { BrowserSettings, InternalPageName } from './types'
import { BUILTIN_AGENTOS_SHORTCUT } from '../../../../shared/contracts/browserSettings'

export const INTERNAL_PAGE_FILE_MAP: Record<InternalPageName, string> = {
  downloads: 'bret-downloads.html',
  settings: 'bret-settings.html',
  history: 'bret-history.html',
  agent: 'bret-agent.html',
}

export const DEFAULT_BROWSER_SETTINGS: BrowserSettings = {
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
    {
      id: 'bret',
      name: 'Bret',
      url: 'bret://agent',
    },
  ],
}
