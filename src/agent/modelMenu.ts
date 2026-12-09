import type { AgentCopy, AgentModel } from './data'
import { isBenefitCardModel, resolveModelSource } from './modelGroups'

type SubmenuCopy = Pick<AgentCopy, 'billingPayAsYouGo' | 'modelBenefitCardPayAsYouGo' | 'appModels'>

/** What a second-level list of the model menu collects. */
export type ModelSubmenuCategory = 'pay-as-you-go' | 'benefit-card' | 'app'

/** A group of models that the model menu opens as a second-level list. */
export interface ModelSubmenu {
  /** Stable identity of the list; models with the same identity share one list. */
  id: string
  category: ModelSubmenuCategory
  label: string
  /** Hover info of the entry of the list, when the label alone does not tell everything. */
  title?: string
}

/** One row of a source group in the model menu: a plain model or the entry of a second-level list. */
export type ModelMenuEntry =
  | { kind: 'model'; model: AgentModel }
  | (ModelSubmenu & { kind: 'submenu'; models: AgentModel[] })

/** Space between the model menu and its side list. */
export const MODEL_MENU_GAP = 6
const MENU_MAX_WIDTH = 660
/** The widest the menu gets when a side list opens next to it. */
const MENU_WITH_SIDE_MAX_WIDTH = 420
const MENU_MIN_WIDTH = 320
/** The widest the side list may get; it is as wide as its content needs, up to what the viewport leaves. */
const SUBMENU_MAX_WIDTH = 420
/** The narrowest the side list gets. */
export const MODEL_SUBMENU_MIN_WIDTH = 260
/** Space kept between the menus and the edges of the viewport. */
const VIEWPORT_MARGIN = 16

function clean(value: string | undefined | null): string | undefined {
  const trimmed = value?.trim()
  return trimmed || undefined
}

/**
 * The second-level list a model belongs to, or undefined when the model is a plain row of the menu.
 *
 * Pay-as-you-go system models share one list, benefit card models get one list per card (told apart by the
 * card name, the only identifier of a card) and app models get one list per app (told apart by the bundle id,
 * falling back to the app name).
 */
function submenuFor(model: AgentModel, copy: SubmenuCopy): ModelSubmenu | undefined {
  if (isBenefitCardModel(model)) {
    const name = clean(model.cardName)
    return {
      id: `card:${name ?? ''}`,
      category: 'benefit-card',
      label: name ?? copy.modelBenefitCardPayAsYouGo,
      title: name && `${name} · ${copy.modelBenefitCardPayAsYouGo}`,
    }
  }
  const source = resolveModelSource(model)
  if (source === 'platform' && model.billingType === 'pay as you go') {
    return { id: 'pay-as-you-go', category: 'pay-as-you-go', label: copy.billingPayAsYouGo }
  }
  if (source === 'app') {
    const bundle = clean(model.appBundleId)
    const name = clean(model.appName)
    return {
      id: bundle ? `app:bundle:${bundle}` : `app:name:${name ?? ''}`,
      category: 'app',
      label: name ?? bundle ?? copy.appModels,
      title: bundle,
    }
  }
  return undefined
}

/**
 * Turns the (already ordered) models of one source group into the rows of the menu.
 *
 * A second-level list takes the place of its first model and collects all of its models, which keep their
 * relative order; every other model stays a plain row.
 */
export function buildModelMenuEntries(models: readonly AgentModel[], copy: SubmenuCopy): ModelMenuEntry[] {
  const entries: ModelMenuEntry[] = []
  const lists = new Map<string, Extract<ModelMenuEntry, { kind: 'submenu' }>>()
  for (const model of models) {
    const submenu = submenuFor(model, copy)
    if (!submenu) {
      entries.push({ kind: 'model', model })
      continue
    }
    const existing = lists.get(submenu.id)
    if (existing) {
      existing.models.push(model)
      continue
    }
    const list = { ...submenu, kind: 'submenu' as const, models: [model] }
    lists.set(submenu.id, list)
    entries.push(list)
  }
  return entries
}

/**
 * The size and position of the model menu, given where its anchor (the picker) starts and the width of the viewport.
 *
 * When the viewport fits the menu and a side list next to it, the second-level lists open on the side
 * (`submenuWidth` is set to the widest the side list may get); otherwise a list takes the place of the menu. The menu
 * (with its side list) starts at the anchor and is moved left as far as the viewport needs, which `offset` tells
 * relative to the anchor.
 */
export function modelMenuSize(
  anchorLeft: number,
  viewportWidth: number,
  hasSubmenus: boolean,
): { width: number; offset: number; submenuWidth?: number } {
  const usable = Math.max(0, viewportWidth - VIEWPORT_MARGIN * 2)
  const sideFits = hasSubmenus && usable - MENU_MIN_WIDTH - MODEL_MENU_GAP >= MODEL_SUBMENU_MIN_WIDTH
  const width = sideFits
    ? Math.min(MENU_WITH_SIDE_MAX_WIDTH, usable - MODEL_SUBMENU_MIN_WIDTH - MODEL_MENU_GAP)
    : Math.min(MENU_MAX_WIDTH, usable)
  const submenuWidth = sideFits ? Math.min(SUBMENU_MAX_WIDTH, usable - width - MODEL_MENU_GAP) : undefined
  const total = width + (submenuWidth ? MODEL_MENU_GAP + submenuWidth : 0)
  const left = Math.min(
    Math.max(anchorLeft, VIEWPORT_MARGIN),
    Math.max(VIEWPORT_MARGIN, viewportWidth - VIEWPORT_MARGIN - total),
  )
  return { width, offset: left - anchorLeft, ...(submenuWidth ? { submenuWidth } : {}) }
}

/** The top edge of the side list: level with its entry, kept inside the bounds (never above `bounds.top + 8`). */
export function modelSubmenuTop(entryTop: number, submenuHeight: number, bounds: { top: number; bottom: number }): number {
  return Math.max(bounds.top + 8, Math.min(entryTop, bounds.bottom - submenuHeight))
}
