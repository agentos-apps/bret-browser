import { describe, expect, it } from 'vitest'
import { COPY, type AgentModel } from './data'
import { buildModelMenuEntries, MODEL_SUBMENU_MIN_WIDTH, modelMenuSize, modelSubmenuTop } from './modelMenu'

function model(id: string, extra: Partial<AgentModel> = {}): AgentModel {
  return { id, name: id, ...extra }
}

function card(id: string, cardName?: string): AgentModel {
  return model(id, { source: 'platform', billingType: 'benefit card', cardName })
}

function app(id: string, appBundleId?: string, appName?: string): AgentModel {
  return model(id, { source: 'app', appBundleId, appName })
}

const ids = (models: AgentModel[]) => models.map((item) => item.id)

describe('buildModelMenuEntries', () => {
  it('keeps free, plan and unknown billing models as plain rows and lists the pay-as-you-go ones', () => {
    const entries = buildModelMenuEntries(
      [
        model('free', { source: 'platform', billingType: 'free' }),
        model('plan', { source: 'platform', billingType: 'in plan' }),
        model('paid-a', { source: 'platform', billingType: 'pay as you go' }),
        model('paid-b', { source: 'platform', billingType: 'pay as you go' }),
        model('unknown', { source: 'platform' }),
      ],
      COPY.en,
    )

    expect(entries.map((entry) => entry.kind)).toEqual(['model', 'model', 'submenu', 'model'])
    const list = entries[2]
    expect(list.kind === 'submenu' && [list.id, list.category, list.label, list.title]).toEqual([
      'pay-as-you-go',
      'pay-as-you-go',
      'Pay as you go',
      undefined,
    ])
    expect(list.kind === 'submenu' && ids(list.models)).toEqual(['paid-a', 'paid-b'])
  })

  it('opens one list per benefit card, told apart by the trimmed card name', () => {
    const entries = buildModelMenuEntries(
      [card('spring-a', ' Spring '), card('summer', 'Summer'), card('spring-b', 'Spring'), card('unnamed', ' ')],
      COPY.en,
    )

    const lists = entries.flatMap((entry) => (entry.kind === 'submenu' ? [entry] : []))
    expect(lists.map(({ label, title, models }) => [label, title, ids(models)])).toEqual([
      ['Spring', 'Spring · Benefit card pay as you go', ['spring-a', 'spring-b']],
      ['Summer', 'Summer · Benefit card pay as you go', ['summer']],
      ['Benefit card pay as you go', undefined, ['unnamed']],
    ])
    expect(entries).toHaveLength(3)
  })

  it('opens one list per app bundle even when apps share a name', () => {
    const entries = buildModelMenuEntries(
      [
        app('one', 'dev.a', 'Editor'),
        app('two', 'dev.b', 'Editor'),
        app('three', 'dev.a', 'Editor'),
        app('unnamed', 'dev.c'),
        app('no-bundle', undefined, 'Solo'),
        app('nothing'),
      ],
      COPY.en,
    )

    const lists = entries.flatMap((entry) => (entry.kind === 'submenu' ? [entry] : []))
    expect(lists.map(({ id, label, title, models }) => [id, label, title, ids(models)])).toEqual([
      ['app:bundle:dev.a', 'Editor', 'dev.a', ['one', 'three']],
      ['app:bundle:dev.b', 'Editor', 'dev.b', ['two']],
      ['app:bundle:dev.c', 'dev.c', 'dev.c', ['unnamed']],
      ['app:name:Solo', 'Solo', undefined, ['no-bundle']],
      ['app:name:', 'App', undefined, ['nothing']],
    ])
  })

  it('leaves local and custom models selectable one by one, whatever their billing type', () => {
    const entries = buildModelMenuEntries(
      [
        model('local', { source: 'local', billingType: 'pay as you go' }),
        model('custom', { source: 'custom', billingType: 'benefit card', cardName: 'Spring' }),
      ],
      COPY.en,
    )

    expect(entries.map((entry) => entry.kind)).toEqual(['model', 'model'])
  })

  it('puts a list where its first model was and labels it in the language of the copy', () => {
    const entries = buildModelMenuEntries(
      [
        model('free', { source: 'platform', billingType: 'free' }),
        model('paid', { source: 'platform', billingType: 'pay as you go' }),
        card('card'),
      ],
      COPY['zh-CN'],
    )

    expect(entries.map((entry) => (entry.kind === 'submenu' ? entry.label : entry.model.id))).toEqual([
      'free',
      '按量付费',
      '权益卡按量付费',
    ])
  })
})

describe('modelMenuSize', () => {
  it('fills the room with one menu when there is no list to show', () => {
    expect(modelMenuSize(100, 1400, false)).toEqual({ width: 660, offset: 0 })
    expect(modelMenuSize(100, 500, false)).toEqual({ width: 468, offset: -84 })
  })

  it('moves the menu left as far as the viewport needs', () => {
    // Starts at the anchor when it fits, otherwise ends a margin before the right edge.
    expect(modelMenuSize(900, 800, false)).toEqual({ width: 660, offset: -776 })
    // Never starts left of the margin.
    expect(modelMenuSize(-50, 800, false)).toEqual({ width: 660, offset: 66 })
  })

  it('opens the lists on the side when the viewport fits two menus', () => {
    expect(modelMenuSize(100, 1400, true)).toEqual({ width: 420, offset: 0, submenuWidth: 420 })
    // The menu and its side list move left together; the side list gets what the menu leaves.
    expect(modelMenuSize(100, 800, true)).toEqual({ width: 420, offset: -84, submenuWidth: 342 })
    expect(modelMenuSize(900, 800, true)).toEqual({ width: 420, offset: -884, submenuWidth: 342 })
    // The smallest viewport for a side list: a menu, the gap and the narrowest list between the margins.
    expect(modelMenuSize(0, 320 + 6 + MODEL_SUBMENU_MIN_WIDTH + 32, true)).toEqual({ width: 320, offset: 16, submenuWidth: MODEL_SUBMENU_MIN_WIDTH })
  })

  it('keeps the lists in place of the menu when the viewport is too small for the side list', () => {
    expect(modelMenuSize(0, 320 + 6 + MODEL_SUBMENU_MIN_WIDTH + 31, true)).toEqual({ width: 585, offset: 16 })
    expect(modelMenuSize(0, 420, true)).toEqual({ width: 388, offset: 16 })
    // A narrow sidebar uses its whole width, not just what is right of the picker.
    expect(modelMenuSize(73, 380, true)).toEqual({ width: 348, offset: -57 })
  })
})

describe('modelSubmenuTop', () => {
  const bounds = { top: 0, bottom: 600 }

  it('lines the list up with its entry', () => {
    expect(modelSubmenuTop(200, 150, bounds)).toBe(200)
  })

  it('moves the list up when it would leave the bottom of the menu', () => {
    expect(modelSubmenuTop(500, 250, bounds)).toBe(350)
  })

  it('never lets the list rise above the top inset', () => {
    expect(modelSubmenuTop(-40, 150, bounds)).toBe(8)
    expect(modelSubmenuTop(300, 900, bounds)).toBe(8)
  })
})
