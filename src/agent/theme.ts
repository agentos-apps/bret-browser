export type AgentTheme = 'light' | 'dark'
export type ThemePreference = AgentTheme | 'system' | undefined

export function getResolvedTheme(
  settingsTheme: ThemePreference,
  storedTheme: string | null,
  systemDark: boolean,
): AgentTheme {
  if (settingsTheme === 'light' || settingsTheme === 'dark') return settingsTheme
  const systemTheme = systemDark ? 'dark' : 'light'
  if (settingsTheme === 'system') return systemTheme
  if (storedTheme === 'light' || storedTheme === 'dark') return storedTheme
  return systemTheme
}

export function resolveLanguage(language?: string) {
  if (language === 'en' || language === 'zh-CN') return language
  return navigator.language.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
}
