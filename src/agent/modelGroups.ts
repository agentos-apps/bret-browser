import type { AgentCopy, AgentModel, AgentModelBillingType, AgentModelSource } from './data'

/**
 * Display order of the groups in the model menu.
 *
 * Bret keeps its own order: local, remote system, remote custom, then app. Benefit card models stay in the
 * platform group and app models in the app group; see `groupModelsBySource` for the order inside them.
 */
const SOURCE_DISPLAY_ORDER: readonly AgentModelSource[] = ['local', 'platform', 'custom', 'app']

/** The billing types the model menu marks; a benefit card model is shown with its card instead. */
const MARKED_BILLING_TYPES: readonly AgentModelBillingType[] = ['free', 'in plan', 'pay as you go']

/** One group of the model menu: all the models of one source. */
export interface ModelGroup {
  /** Stable key of the group (its source), usable as a React key. */
  key: AgentModelSource
  /** The source of all the models in this group. */
  source: AgentModelSource
  /** The models of the group; see `groupModelsBySource` for their order. */
  models: AgentModel[]
}

/** Returns the first value that is not blank, trimmed, or undefined when there is none. */
function firstNonBlank(...values: Array<string | undefined | null>): string | undefined {
  for (const value of values) {
    const trimmed = typeof value === 'string' ? value.trim() : ''
    if (trimmed) return trimmed
  }
  return undefined
}

/**
 * Resolves the model source: the source reported by the SDK wins; when it is missing or unknown,
 * it is derived from `isRemote` / `isCustom` (the legacy grouping rule).
 */
export function resolveModelSource(model: AgentModel): AgentModelSource {
  if (model.source && SOURCE_DISPLAY_ORDER.includes(model.source)) return model.source
  if (!model.isRemote) return 'local'
  return model.isCustom ? 'custom' : 'platform'
}

/** Whether a benefit card serves the model, told by its billing type; such a model keeps the platform source. */
export function isBenefitCardModel(model: AgentModel): boolean {
  return resolveModelSource(model) === 'platform' && model.billingType === 'benefit card'
}

/**
 * The name the model menu shows for a model: the alias, falling back to the original name and then to the id.
 * Empty when all of them are blank.
 */
export function modelDisplayName(model: AgentModel): string {
  return firstNonBlank(model.alias, model.name, model.id) ?? ''
}

/**
 * The readable name of the app that registered the model: the app name, falling back to the bundle id.
 * Undefined when the model is not an app model or neither is known.
 */
export function modelAppLabel(model: AgentModel): string | undefined {
  return resolveModelSource(model) === 'app' ? firstNonBlank(model.appName, model.appBundleId) : undefined
}

/**
 * The name of the benefit card that serves the model, which identifies the card.
 * Undefined when the model is not a benefit card model or the server sent no name.
 */
export function modelBenefitCardLabel(model: AgentModel): string | undefined {
  return isBenefitCardModel(model) ? firstNonBlank(model.cardName) : undefined
}

/**
 * The billing type the model menu marks next to a model, or undefined when it shows nothing.
 *
 * Only system (platform) models that are not benefit card models are marked, each with its own billing type;
 * a model whose billing type is unknown is not marked.
 */
export function markedBillingType(model: AgentModel): AgentModelBillingType | undefined {
  if (resolveModelSource(model) !== 'platform' || isBenefitCardModel(model)) return undefined
  return model.billingType && MARKED_BILLING_TYPES.includes(model.billingType) ? model.billingType : undefined
}

/**
 * Position of a general system model's billing type in the default order: free, in plan, pay as you go, then
 * the models whose billing type is unknown. Benefit card models are ordered separately, after all of these.
 */
function billingRank(type: AgentModelBillingType | undefined): number {
  switch (type) {
    case 'free':
      return 0
    case 'in plan':
      return 1
    case 'pay as you go':
      return 2
    default:
      return 3
  }
}

/** Sorts models by `billingRank`; models of one rank keep their relative order (the sort is stable). */
function sortByBillingType(models: readonly AgentModel[]): AgentModel[] {
  return models
    .map((model, index) => ({ model, index }))
    .sort((a, b) => billingRank(a.model.billingType) - billingRank(b.model.billingType) || a.index - b.index)
    .map((entry) => entry.model)
}

/** Compares two nullable strings; a missing one goes last. */
function compareNullableLast(a: string | undefined, b: string | undefined): number {
  if (a === undefined && b === undefined) return 0
  if (a === undefined) return 1
  if (b === undefined) return -1
  if (a < b) return -1
  return a > b ? 1 : 0
}

/** The models of one benefit card or app, collected by `clusterByIdentity`. */
interface IdentityBucket {
  id?: string
  name?: string
  models: AgentModel[]
}

/**
 * Compares two apps (or two benefit cards): by name (case-insensitive), then by id;
 * the ones that lack a value go last.
 */
function compareIdentity(a: IdentityBucket, b: IdentityBucket): number {
  const labelA = firstNonBlank(a.name, a.id)
  const labelB = firstNonBlank(b.name, b.id)
  const byLabel = compareNullableLast(labelA?.toLowerCase(), labelB?.toLowerCase())
  if (byLabel !== 0) return byLabel
  return compareNullableLast(a.id, b.id)
}

/**
 * Puts the models of one benefit card (or app) next to each other.
 *
 * Models are told apart by `idOf` (falling back to `nameOf`); models without either share one cluster.
 * The clusters are sorted by name, then id, with the unnamed ones last, and the models inside a cluster
 * keep their relative order.
 */
function clusterByIdentity(
  models: readonly AgentModel[],
  idOf: (model: AgentModel) => string | undefined,
  nameOf: (model: AgentModel) => string | undefined,
): AgentModel[] {
  const buckets = new Map<string, IdentityBucket>()
  for (const model of models) {
    const id = idOf(model)
    const name = nameOf(model)
    const key = id ?? name ?? ''
    let bucket = buckets.get(key)
    if (!bucket) {
      bucket = { models: [] }
      buckets.set(key, bucket)
    }
    bucket.id ??= id
    bucket.name ??= name
    bucket.models.push(model)
  }
  return [...buckets.values()].sort(compareIdentity).flatMap((bucket) => bucket.models)
}

/**
 * Groups models by source; the groups follow the display order (local, platform, custom, app) and empty
 * groups are left out.
 *
 * Inside a group the models keep the relative order of the input, except that:
 * - the platform group lists the general system models first, by billing type (free, in plan, pay as you go,
 *   then the ones whose billing type is unknown; models of one type keep their relative order), then the
 *   benefit card models, with the models of one card next to each other and the cards sorted by card name
 *   (the only identifier of a card);
 * - the app group keeps the models of one app next to each other, with the apps sorted by name
 *   (falling back to the bundle id).
 */
export function groupModelsBySource(models: readonly AgentModel[]): ModelGroup[] {
  const bySource = new Map<AgentModelSource, AgentModel[]>()
  for (const model of models) {
    const source = resolveModelSource(model)
    const members = bySource.get(source)
    if (members) members.push(model)
    else bySource.set(source, [model])
  }

  const groups: ModelGroup[] = []
  for (const source of SOURCE_DISPLAY_ORDER) {
    const members = bySource.get(source)
    if (!members?.length) continue
    let ordered: AgentModel[]
    if (source === 'platform') {
      ordered = [
        ...sortByBillingType(members.filter((model) => !isBenefitCardModel(model))),
        ...clusterByIdentity(
          members.filter(isBenefitCardModel),
          // The card name is the only identifier of a card.
          (model) => firstNonBlank(model.cardName),
          (model) => firstNonBlank(model.cardName),
        ),
      ]
    } else if (source === 'app') {
      ordered = clusterByIdentity(
        members,
        (model) => firstNonBlank(model.appBundleId),
        (model) => firstNonBlank(model.appName),
      )
    } else {
      ordered = [...members]
    }
    groups.push({ key: source, source, models: ordered })
  }
  return groups
}

type ModelGroupCopy = Pick<AgentCopy, 'localModels' | 'remoteSystemModels' | 'remoteCustomModels' | 'appModels'>

/** The fixed title of a group: one title per source. */
export function modelGroupTitle(group: Pick<ModelGroup, 'source'>, copy: ModelGroupCopy): string {
  switch (group.source) {
    case 'local':
      return copy.localModels
    case 'platform':
      return copy.remoteSystemModels
    case 'custom':
      return copy.remoteCustomModels
    case 'app':
      return copy.appModels
  }
}
