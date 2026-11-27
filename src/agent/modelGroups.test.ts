import { describe, expect, it } from 'vitest'
import { COPY, type AgentModel } from './data'
import {
  groupModelsBySource,
  isBenefitCardModel,
  markedBillingType,
  modelAppLabel,
  modelBenefitCardLabel,
  modelDisplayName,
  modelGroupTitle,
  resolveModelSource,
} from './modelGroups'

function model(id: string, extra: Partial<AgentModel> = {}): AgentModel {
  return { id, name: id, ...extra }
}

function ids(models: AgentModel[]) {
  return models.map((item) => item.id)
}

function card(id: string, cardName?: string, extra: Partial<AgentModel> = {}): AgentModel {
  return model(id, { source: 'platform', billingType: 'benefit card', cardName, ...extra })
}

function app(id: string, bundleId: string | undefined, appName?: string, extra: Partial<AgentModel> = {}): AgentModel {
  return model(id, { source: 'app', appBundleId: bundleId, appName, ...extra })
}

describe('resolveModelSource', () => {
  it('prefers the source reported by the SDK', () => {
    expect(resolveModelSource(model('a', { source: 'app', isRemote: false }))).toBe('app')
    expect(resolveModelSource(model('b', { source: 'custom', isRemote: false }))).toBe('custom')
  })

  it('derives the source from isRemote / isCustom when it is missing', () => {
    expect(resolveModelSource(model('a'))).toBe('local')
    expect(resolveModelSource(model('b', { isRemote: true }))).toBe('platform')
    expect(resolveModelSource(model('c', { isRemote: true, isCustom: true }))).toBe('custom')
  })

  it('falls back to the derived source when the reported one is unknown', () => {
    const unknown = model('a', { isRemote: true, source: 'future' as never })
    expect(resolveModelSource(unknown)).toBe('platform')
  })
})

describe('groupModelsBySource', () => {
  it('builds one group per source in the order local, platform, custom, app', () => {
    const groups = groupModelsBySource([
      app('app-1', 'com.example.notes', 'Notes'),
      model('custom-1', { source: 'custom' }),
      model('platform-1', { source: 'platform' }),
      model('local-1', { source: 'local' }),
    ])

    expect(groups.map((group) => group.source)).toEqual(['local', 'platform', 'custom', 'app'])
    expect(groups.map((group) => group.key)).toEqual(['local', 'platform', 'custom', 'app'])
  })

  it('omits empty groups', () => {
    const groups = groupModelsBySource([model('platform-1', { source: 'platform' })])
    expect(groups.map((group) => group.source)).toEqual(['platform'])
    expect(groupModelsBySource([])).toEqual([])
  })

  it('keeps the input order inside local and custom groups', () => {
    const groups = groupModelsBySource([
      model('b', { source: 'local' }),
      model('a', { source: 'local' }),
      model('d', { source: 'custom' }),
      model('c', { source: 'custom' }),
    ])

    expect(ids(groups[0].models)).toEqual(['b', 'a'])
    expect(ids(groups[1].models)).toEqual(['d', 'c'])
  })

  it('groups legacy models without a source by isRemote / isCustom', () => {
    const groups = groupModelsBySource([
      model('custom-1', { isRemote: true, isCustom: true }),
      model('platform-1', { isRemote: true }),
      model('local-1'),
    ])

    expect(groups.map((group) => group.source)).toEqual(['local', 'platform', 'custom'])
  })

  describe('platform group', () => {
    it('lists general system models first, then the benefit card models', () => {
      const groups = groupModelsBySource([
        card('bc_1', 'Alpha card'),
        model('sub-1', { source: 'platform' }),
        card('bc_2', 'Alpha card'),
        model('sub-2', { source: 'platform' }),
      ])

      expect(groups).toHaveLength(1)
      expect(ids(groups[0].models)).toEqual(['sub-1', 'sub-2', 'bc_1', 'bc_2'])
    })

    it('orders general system models by billing type: free, in plan, pay as you go, then unknown', () => {
      const groups = groupModelsBySource([
        model('unknown', { source: 'platform' }),
        model('payg', { source: 'platform', billingType: 'pay as you go' }),
        model('plan', { source: 'platform', billingType: 'in plan' }),
        model('free', { source: 'platform', billingType: 'free' }),
      ])

      expect(ids(groups[0].models)).toEqual(['free', 'plan', 'payg', 'unknown'])
    })

    it('keeps the input order of the models of one billing type', () => {
      const groups = groupModelsBySource([
        model('plan-z', { source: 'platform', billingType: 'in plan' }),
        model('free-b', { source: 'platform', billingType: 'free' }),
        model('plan-a', { source: 'platform', billingType: 'in plan' }),
        model('free-a', { source: 'platform', billingType: 'free' }),
      ])

      expect(ids(groups[0].models)).toEqual(['free-b', 'free-a', 'plan-z', 'plan-a'])
    })

    it('puts the benefit card models after every billing type', () => {
      const groups = groupModelsBySource([
        card('bc_1', 'Alpha card'),
        model('unknown', { source: 'platform' }),
        model('payg', { source: 'platform', billingType: 'pay as you go' }),
        model('free', { source: 'platform', billingType: 'free' }),
      ])

      expect(ids(groups[0].models)).toEqual(['free', 'payg', 'unknown', 'bc_1'])
    })

    it('does not reorder local, custom and app models by billing type', () => {
      const groups = groupModelsBySource([
        model('custom-b', { source: 'custom', billingType: 'pay as you go' }),
        model('custom-a', { source: 'custom', billingType: 'free' }),
        model('local-b', { source: 'local', billingType: 'pay as you go' }),
        model('local-a', { source: 'local', billingType: 'free' }),
      ])

      expect(ids(groups[0].models)).toEqual(['local-b', 'local-a'])
      expect(ids(groups[1].models)).toEqual(['custom-b', 'custom-a'])
    })

    it('puts the models of one card next to each other and sorts cards by name ignoring case', () => {
      const groups = groupModelsBySource([
        card('bc_b1', 'beta card'),
        card('bc_a1', 'Alpha card'),
        card('bc_z1', 'zeta card'),
        card('bc_b2', 'beta card'),
        card('bc_a2', 'Alpha card'),
      ])

      expect(ids(groups[0].models)).toEqual(['bc_a1', 'bc_a2', 'bc_b1', 'bc_b2', 'bc_z1'])
    })

    it('keeps the input order of the models inside one card', () => {
      const groups = groupModelsBySource([card('z', 'A'), card('m', 'A'), card('a', 'A')])
      expect(ids(groups[0].models)).toEqual(['z', 'm', 'a'])
    })

    it('treats cards with the same name as one card, keeping the input order', () => {
      const groups = groupModelsBySource([card('b', 'Same'), card('c', 'Other'), card('a', ' Same ')])
      expect(ids(groups[0].models)).toEqual(['c', 'b', 'a'])
    })

    it('puts cards without a name last', () => {
      const groups = groupModelsBySource([
        card('anon-1', undefined),
        card('zeta', 'Zeta'),
        card('named', 'Named'),
        card('anon-2', ' '),
      ])

      expect(ids(groups[0].models)).toEqual(['named', 'zeta', 'anon-1', 'anon-2'])
    })

    it('keeps the same model of a plan and a card as two entries, plan first', () => {
      const groups = groupModelsBySource([card('bc_1', 'Card A', { name: 'm' }), model('subscription:m', { source: 'platform', name: 'm' })])
      expect(ids(groups[0].models)).toEqual(['subscription:m', 'bc_1'])
    })

    it('does not treat non-platform models as benefit card models', () => {
      const groups = groupModelsBySource([model('custom-1', { source: 'custom', billingType: 'benefit card', cardName: 'Card A' })])

      expect(groups.map((group) => group.source)).toEqual(['custom'])
      expect(isBenefitCardModel(groups[0].models[0])).toBe(false)
    })
  })

  describe('app group', () => {
    it('keeps the models of one app together and sorts apps by name ignoring case', () => {
      const groups = groupModelsBySource([
        app('zeta-1', 'com.zeta', 'zeta'),
        app('alpha-1', 'com.alpha', 'Alpha'),
        app('zeta-2', 'com.zeta', 'zeta'),
        app('beta-1', 'com.beta', 'beta'),
      ])

      expect(groups).toHaveLength(1)
      expect(ids(groups[0].models)).toEqual(['alpha-1', 'beta-1', 'zeta-1', 'zeta-2'])
    })

    it('keeps the input order of the models inside one app', () => {
      const groups = groupModelsBySource([app('d', 'com.x', 'X'), app('c', 'com.x', 'X')])
      expect(ids(groups[0].models)).toEqual(['d', 'c'])
    })

    it('falls back to the bundle id, then the app name, as the identity', () => {
      // "com.only.bundle" (bundle id used as the name) sorts before "only name".
      const groups = groupModelsBySource([app('b', undefined, 'Only Name'), app('a', 'com.only.bundle')])
      expect(ids(groups[0].models)).toEqual(['a', 'b'])
    })

    it('puts app models without any app identity last', () => {
      const groups = groupModelsBySource([
        app('anon-1', undefined),
        app('blank', '  ', ' '),
        app('named', 'com.named', 'Named'),
      ])

      expect(ids(groups[0].models)).toEqual(['named', 'anon-1', 'blank'])
    })

    it('does not mix two apps that share the same display name', () => {
      const groups = groupModelsBySource([
        app('a1', 'com.two', 'Same'),
        app('b1', 'com.one', 'Same'),
        app('a2', 'com.two', 'Same'),
        app('b2', 'com.one', 'Same'),
      ])

      expect(ids(groups[0].models)).toEqual(['b1', 'b2', 'a1', 'a2'])
    })
  })

  it('does not mutate the input array', () => {
    const input = [model('b', { source: 'platform' }), card('c', 'A'), model('a', { source: 'local' })]
    const snapshot = [...input]
    groupModelsBySource(input)
    expect(input).toEqual(snapshot)
  })
})

describe('modelGroupTitle', () => {
  const sources = groupModelsBySource([
    model('l', { source: 'local' }),
    model('p', { source: 'platform' }),
    card('c', 'Spring card'),
    model('u', { source: 'custom' }),
    app('a', 'com.notes', 'Notes'),
  ])

  it('uses one fixed title per source in English', () => {
    expect(sources.map((group) => modelGroupTitle(group, COPY.en))).toEqual(['Local', 'Remote · System', 'Remote · Custom', 'App'])
  })

  it('uses one fixed title per source in Chinese', () => {
    expect(sources.map((group) => modelGroupTitle(group, COPY['zh-CN']))).toEqual(['本地', '远端 · 系统', '远端 · 自定义', '应用'])
  })

  it('never puts an app name or a card name into the title', () => {
    const titles = sources.map((group) => modelGroupTitle(group, COPY.en)).join('|')
    expect(titles).not.toContain('Notes')
    expect(titles).not.toContain('Spring card')
  })
})

describe('modelDisplayName', () => {
  it('prefers the alias over the name', () => {
    expect(modelDisplayName(model('id-1', { name: 'gpt-4o', alias: 'GPT-4o' }))).toBe('GPT-4o')
  })

  it('falls back to the name, then to the id, ignoring blanks', () => {
    expect(modelDisplayName(model('id-1', { name: ' gpt-4o ', alias: '  ' }))).toBe('gpt-4o')
    expect(modelDisplayName({ id: 'id-1', name: ' ', alias: undefined })).toBe('id-1')
    expect(modelDisplayName({ id: 'id-1' })).toBe('id-1')
  })

  it('never joins the alias and the name', () => {
    expect(modelDisplayName(model('id-1', { name: 'gpt-4o', alias: 'GPT-4o' }))).not.toContain('(')
  })
})

describe('modelAppLabel', () => {
  it('returns the app name, falling back to the bundle id', () => {
    expect(modelAppLabel(app('a', 'com.notes', ' Notes '))).toBe('Notes')
    expect(modelAppLabel(app('a', ' com.notes ', ' '))).toBe('com.notes')
  })

  it('returns undefined for non-app models and for apps without any identity', () => {
    expect(modelAppLabel(model('l', { source: 'local', appName: 'Notes' }))).toBeUndefined()
    expect(modelAppLabel(app('a', undefined))).toBeUndefined()
  })
})

describe('modelBenefitCardLabel', () => {
  it('returns the trimmed card name', () => {
    expect(modelBenefitCardLabel(card('a', ' Spring card '))).toBe('Spring card')
  })

  it('returns undefined for non-card models and for cards without a name', () => {
    expect(modelBenefitCardLabel(model('p', { source: 'platform', cardName: 'Spring card' }))).toBeUndefined()
    expect(modelBenefitCardLabel(model('c', { source: 'custom', billingType: 'benefit card', cardName: 'Spring card' }))).toBeUndefined()
    expect(modelBenefitCardLabel(card('a', undefined))).toBeUndefined()
    expect(modelBenefitCardLabel(card('b', ' '))).toBeUndefined()
  })
})

describe('isBenefitCardModel', () => {
  it('tells a benefit card model by its billing type, even when the card has no name', () => {
    expect(isBenefitCardModel(card('a', 'Spring card'))).toBe(true)
    expect(isBenefitCardModel(card('b', undefined))).toBe(true)
  })

  it('is false for the other billing types and for a model without one', () => {
    expect(isBenefitCardModel(model('a', { source: 'platform', billingType: 'free' }))).toBe(false)
    expect(isBenefitCardModel(model('b', { source: 'platform', billingType: 'in plan', cardName: 'Spring card' }))).toBe(false)
    expect(isBenefitCardModel(model('c', { source: 'platform' }))).toBe(false)
  })
})

describe('markedBillingType', () => {
  it('marks system models that are not benefit card models with their own billing type', () => {
    expect(markedBillingType(model('a', { source: 'platform', billingType: 'free' }))).toBe('free')
    expect(markedBillingType(model('b', { source: 'platform', billingType: 'in plan' }))).toBe('in plan')
    expect(markedBillingType(model('c', { source: 'platform', billingType: 'pay as you go' }))).toBe('pay as you go')
  })

  it('no longer understands the billing types of the previous SDK', () => {
    expect(markedBillingType(model('a', { source: 'platform', billingType: 'plan' as never }))).toBeUndefined()
    expect(markedBillingType(model('b', { source: 'platform', billingType: 'payAsYouGo' as never }))).toBeUndefined()
  })

  it('marks nothing when the billing type is unknown', () => {
    expect(markedBillingType(model('a', { source: 'platform' }))).toBeUndefined()
    expect(markedBillingType(model('b', { source: 'platform', billingType: 'future' as never }))).toBeUndefined()
  })

  it('marks nothing for benefit card, local, custom and app models', () => {
    expect(markedBillingType(card('a', 'Card'))).toBeUndefined()
    expect(markedBillingType(model('b', { source: 'local', billingType: 'free' }))).toBeUndefined()
    expect(markedBillingType(model('c', { source: 'custom', billingType: 'in plan' }))).toBeUndefined()
    expect(markedBillingType(app('d', 'com.x', 'X', { billingType: 'pay as you go' }))).toBeUndefined()
  })
})
