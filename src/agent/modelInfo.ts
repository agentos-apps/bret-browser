import type { AgentCopy, AgentModel } from './data'
import { isBenefitCardModel, markedBillingType, modelAppLabel, modelBenefitCardLabel, modelDisplayName } from './modelGroups'

/** Longest app tag shown next to a model in the model menu, counted in grapheme clusters. */
export const MODEL_TAG_MAX_CHARS = 10

type BillingCopy = Pick<AgentCopy, 'billingFree' | 'billingPlan' | 'billingPayAsYouGo'>

type TooltipCopy = BillingCopy &
  Pick<
    AgentCopy,
    'modelInfoAlias' | 'modelInfoRemark' | 'modelInfoBilling' | 'modelInfoBenefitCard' | 'modelInfoApp' | 'modelInfoSeparator'
  >

/** The mark the model menu shows on the right of a model; at most one mark per model. */
export type ModelTrailingMark =
  | { kind: 'benefitCard' }
  | { kind: 'app'; label: string }
  | { kind: 'billing'; label: string }

/** Splits text into grapheme clusters so emoji and accents stay whole; falls back to code points. */
function splitGraphemes(text: string): string[] {
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (part) => part.segment)
  }
  return Array.from(text)
}

/**
 * Cuts text to `maxChars` characters (grapheme clusters) and ends it with an ellipsis when it is longer.
 */
export function truncateModelTag(text: string, maxChars = MODEL_TAG_MAX_CHARS): string {
  const graphemes = splitGraphemes(text)
  if (graphemes.length <= maxChars) return text
  return `${graphemes.slice(0, maxChars).join('')}…`
}

/** The localized label of the billing type the menu marks for the model, or undefined when it marks none. */
export function modelBillingLabel(model: AgentModel, copy: BillingCopy): string | undefined {
  switch (markedBillingType(model)) {
    case 'free':
      return copy.billingFree
    case 'in plan':
      return copy.billingPlan
    case 'pay as you go':
      return copy.billingPayAsYouGo
    default:
      return undefined
  }
}

/**
 * The mark shown on the right of a model in the model menu. The marks are mutually exclusive, with the
 * priority benefit card, then app, then billing type; undefined when the model has none.
 */
export function modelTrailingMark(model: AgentModel, copy: BillingCopy): ModelTrailingMark | undefined {
  if (isBenefitCardModel(model)) return { kind: 'benefitCard' }
  const appLabel = modelAppLabel(model)
  if (appLabel) return { kind: 'app', label: truncateModelTag(appLabel) }
  const billingLabel = modelBillingLabel(model, copy)
  return billingLabel ? { kind: 'billing', label: billingLabel } : undefined
}

/**
 * The first line of the hover info of a model: its original name.
 *
 * The menu itself shows the alias, so the hover info is where the original name is told. Falls back to the
 * alias and then to the id when the model has no name.
 */
export function modelTooltipTitle(model: AgentModel): string {
  const name = model.name?.trim()
  if (name) return name
  return modelDisplayName(model) || model.id
}

/**
 * The multi-line hover info of a model in the model menu.
 *
 * The first line is `modelTooltipTitle`; it is followed by one `label: value` line each for the alias, the
 * remark, the billing type, the benefit card and the app. A line whose value is unknown is left out, and so is
 * the alias when it only repeats the first line. The model id is never shown, and the app line shows the app
 * name only (the bundle id stands in for it just when the app has no name).
 */
export function buildModelTooltip(model: AgentModel, copy: TooltipCopy): string {
  const title = modelTooltipTitle(model)
  const lines = [title]
  const addLine = (label: string, value: string | undefined) => {
    const trimmed = value?.trim()
    if (trimmed) lines.push(`${label}${copy.modelInfoSeparator}${trimmed}`)
  }

  const alias = model.alias?.trim()
  if (alias !== title) addLine(copy.modelInfoAlias, alias)
  addLine(copy.modelInfoRemark, model.description)
  addLine(copy.modelInfoBilling, modelBillingLabel(model, copy))
  addLine(copy.modelInfoBenefitCard, modelBenefitCardLabel(model))
  addLine(copy.modelInfoApp, modelAppLabel(model))
  return lines.join('\n')
}
