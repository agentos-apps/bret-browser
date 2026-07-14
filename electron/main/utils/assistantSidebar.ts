export function isAssistantSidebarAvailable(url: string | undefined | null) {
  if (typeof url !== 'string' || !url) return false
  const lower = url.toLowerCase()
  if (lower.startsWith('bret://')) return false
  return !/\/(?:new-tab|bret-(?:settings|history|downloads|agent|error))\.html(?:$|[?#])/.test(lower)
}
