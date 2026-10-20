import type { AgentCopy, AgentModel, AgentModelSource } from './data'

/**
 * 非 app 来源在菜单中的展示顺序。
 *
 * 保持 Bret 既有的「本地 → 远端系统 → 远端自定义」顺序，app 分组始终排在最后。
 */
const NON_APP_SOURCE_ORDER: readonly Exclude<AgentModelSource, 'app'>[] = ['local', 'platform', 'custom']

const KNOWN_SOURCES: readonly AgentModelSource[] = ['local', 'platform', 'custom', 'app']

/** 模型选择菜单中的一个分组。 */
export interface ModelGroup {
  /** 分组的稳定标识，可直接用作 React key。 */
  key: string
  source: AgentModelSource
  /** 组内模型，保持传入时的相对顺序。 */
  models: AgentModel[]
  /** 仅 app 分组：所属 app 的 bundleId（已去除首尾空白）。 */
  appBundleId?: string
  /** 仅 app 分组：所属 app 的可读名称（已去除首尾空白）。 */
  appName?: string
  /** 仅 app 分组：展示名，优先 appName，缺失时退回 appBundleId，都没有则为空串。 */
  appLabel: string
}

function firstNonBlank(...values: Array<string | undefined | null>): string | undefined {
  for (const value of values) {
    const trimmed = typeof value === 'string' ? value.trim() : ''
    if (trimmed) return trimmed
  }
  return undefined
}

/**
 * 解析模型来源：优先使用 SDK 返回的 source；缺失或无法识别时，
 * 由 isRemote / isCustom 推导（与旧版分组规则一致）。
 */
export function resolveModelSource(model: AgentModel): AgentModelSource {
  if (model.source && KNOWN_SOURCES.includes(model.source)) return model.source
  if (!model.isRemote) return 'local'
  return model.isCustom ? 'custom' : 'platform'
}

/** 比较两个可空字符串，缺失的排在后面。 */
function compareNullableLast(a: string | undefined, b: string | undefined): number {
  if (a === undefined && b === undefined) return 0
  if (a === undefined) return 1
  if (b === undefined) return -1
  if (a < b) return -1
  return a > b ? 1 : 0
}

function compareAppGroups(a: ModelGroup, b: ModelGroup): number {
  const byLabel = compareNullableLast(a.appLabel ? a.appLabel.toLowerCase() : undefined, b.appLabel ? b.appLabel.toLowerCase() : undefined)
  if (byLabel !== 0) return byLabel
  return compareNullableLast(a.appBundleId, b.appBundleId)
}

/**
 * 按模型来源分组。
 *
 * 非 app 来源每种最多一个分组；app 模型按 appBundleId（缺失时按 appName）拆成多个分组，
 * 并按展示名排序（不区分大小写，缺失的排在最后）。组内保持传入顺序，空分组不会出现在结果中。
 */
export function groupModelsBySource(models: readonly AgentModel[]): ModelGroup[] {
  const bySource = new Map<AgentModelSource, AgentModel[]>()
  const appBuckets = new Map<string, { appBundleId?: string; appName?: string; models: AgentModel[] }>()

  for (const model of models) {
    const source = resolveModelSource(model)
    if (source !== 'app') {
      const bucket = bySource.get(source)
      if (bucket) bucket.push(model)
      else bySource.set(source, [model])
      continue
    }
    const appBundleId = firstNonBlank(model.appBundleId)
    const appName = firstNonBlank(model.appName)
    const bucketKey = appBundleId ?? appName ?? ''
    let bucket = appBuckets.get(bucketKey)
    if (!bucket) {
      bucket = { models: [] }
      appBuckets.set(bucketKey, bucket)
    }
    bucket.appBundleId ??= appBundleId
    bucket.appName ??= appName
    bucket.models.push(model)
  }

  const groups: ModelGroup[] = []
  for (const source of NON_APP_SOURCE_ORDER) {
    const items = bySource.get(source)
    if (items?.length) groups.push({ key: source, source, models: [...items], appLabel: '' })
  }

  const appGroups: ModelGroup[] = []
  for (const [bucketKey, bucket] of appBuckets) {
    appGroups.push({
      key: `app:${bucketKey}`,
      source: 'app',
      models: [...bucket.models],
      appBundleId: bucket.appBundleId,
      appName: bucket.appName,
      appLabel: firstNonBlank(bucket.appName, bucket.appBundleId) ?? '',
    })
  }
  appGroups.sort(compareAppGroups)
  groups.push(...appGroups)
  return groups
}

/**
 * 分组标题是否以全大写样式展示。
 *
 * 本地 / 远端分组的标题是固定文案，沿用大写小标题样式；app 分组的标题包含用户可见的
 * app 名称，必须保持其原始大小写，不能被 CSS `text-transform: uppercase` 改写。
 */
export function isModelGroupTitleUppercase(group: Pick<ModelGroup, 'source'>): boolean {
  return group.source !== 'app'
}

/** 分组标题：app 分组显示 `App · {appName}`，没有任何标识时退回通用的「应用」。 */
export function modelGroupTitle(group: ModelGroup, copy: Pick<AgentCopy, 'localModels' | 'remoteSystemModels' | 'remoteCustomModels' | 'appModels' | 'appModelGroup'>): string {
  switch (group.source) {
    case 'local':
      return copy.localModels
    case 'platform':
      return copy.remoteSystemModels
    case 'custom':
      return copy.remoteCustomModels
    case 'app':
      // 用函数形式替换，避免 appName 中的 `$&` 等被当作替换模式
      return group.appLabel ? copy.appModelGroup.replace('{appName}', () => group.appLabel) : copy.appModels
  }
}
