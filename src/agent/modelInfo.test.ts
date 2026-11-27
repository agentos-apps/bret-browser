import { describe, expect, it } from 'vitest'
import { COPY, type AgentModel } from './data'
import {
  MODEL_TAG_MAX_CHARS,
  buildModelTooltip,
  modelBillingLabel,
  modelTooltipTitle,
  modelTrailingMark,
  truncateModelTag,
} from './modelInfo'

function model(id: string, extra: Partial<AgentModel> = {}): AgentModel {
  return { id, name: id, ...extra }
}

describe('truncateModelTag', () => {
  it('keeps a tag of up to 10 characters whole', () => {
    expect(MODEL_TAG_MAX_CHARS).toBe(10)
    expect(truncateModelTag('Notes')).toBe('Notes')
    expect(truncateModelTag('0123456789')).toBe('0123456789')
  })

  it('cuts a longer tag to 10 characters and ends it with an ellipsis', () => {
    expect(truncateModelTag('01234567890')).toBe('0123456789…')
    expect(truncateModelTag('MLX Model Manager')).toBe('MLX Model …')
  })

  it('counts Chinese characters one by one', () => {
    expect(truncateModelTag('一二三四五六七八九十')).toBe('一二三四五六七八九十')
    expect(truncateModelTag('一二三四五六七八九十十一')).toBe('一二三四五六七八九十…')
  })

  it('counts grapheme clusters, so emoji and accents stay whole', () => {
    const family = '👨‍👩‍👧‍👦'
    expect(truncateModelTag(family.repeat(10))).toBe(family.repeat(10))
    expect(truncateModelTag(family.repeat(11))).toBe(`${family.repeat(10)}…`)
    const accent = 'e\u0301'
    expect(truncateModelTag(accent.repeat(11))).toBe(`${accent.repeat(10)}…`)
  })

  it('honors a custom limit', () => {
    expect(truncateModelTag('abcdef', 3)).toBe('abc…')
  })
})

describe('modelBillingLabel', () => {
  it('localizes the billing type of system models', () => {
    const free = model('a', { source: 'platform', billingType: 'free' })
    const plan = model('b', { source: 'platform', billingType: 'in plan' })
    const payg = model('c', { source: 'platform', billingType: 'pay as you go' })

    expect([free, plan, payg].map((item) => modelBillingLabel(item, COPY.en))).toEqual(['Free', 'Plan', 'Pay as you go'])
    expect([free, plan, payg].map((item) => modelBillingLabel(item, COPY['zh-CN']))).toEqual(['免费', '套餐', '按量付费'])
  })

  it('returns undefined when the menu marks no billing type', () => {
    expect(modelBillingLabel(model('a', { source: 'platform' }), COPY.en)).toBeUndefined()
    expect(modelBillingLabel(model('b', { source: 'local', billingType: 'free' }), COPY.en)).toBeUndefined()
    expect(
      modelBillingLabel(model('c', { source: 'platform', billingType: 'benefit card', cardName: 'Spring' }), COPY.en),
    ).toBeUndefined()
  })
})

describe('modelTrailingMark', () => {
  it('marks a benefit card model with the gift icon instead of a billing type', () => {
    const item = model('a', { source: 'platform', billingType: 'benefit card', cardName: 'Spring' })
    expect(modelTrailingMark(item, COPY.en)).toEqual({ kind: 'benefitCard' })
  })

  it('marks an app model with its truncated app name, ahead of any billing type', () => {
    const item = model('a', { source: 'app', appBundleId: 'com.mlx', appName: 'MLX Model Manager', billingType: 'free' })
    expect(modelTrailingMark(item, COPY.en)).toEqual({ kind: 'app', label: 'MLX Model …' })
  })

  it('falls back to the bundle id for an app without a name', () => {
    const item = model('a', { source: 'app', appBundleId: 'com.mlx' })
    expect(modelTrailingMark(item, COPY.en)).toEqual({ kind: 'app', label: 'com.mlx' })
  })

  it('marks a system model with its billing type', () => {
    const item = model('a', { source: 'platform', billingType: 'in plan' })
    expect(modelTrailingMark(item, COPY.en)).toEqual({ kind: 'billing', label: 'Plan' })
    expect(modelTrailingMark(item, COPY['zh-CN'])).toEqual({ kind: 'billing', label: '套餐' })
  })

  it('marks nothing for models without any mark', () => {
    expect(modelTrailingMark(model('a', { source: 'local' }), COPY.en)).toBeUndefined()
    expect(modelTrailingMark(model('b', { source: 'custom', billingType: 'free' }), COPY.en)).toBeUndefined()
    expect(modelTrailingMark(model('c', { source: 'platform' }), COPY.en)).toBeUndefined()
    expect(modelTrailingMark(model('d', { source: 'app' }), COPY.en)).toBeUndefined()
  })
})

describe('modelTooltipTitle', () => {
  it('is the original name', () => {
    expect(modelTooltipTitle(model('id-1', { name: ' gpt-4o ', alias: 'GPT-4o' }))).toBe('gpt-4o')
  })

  it('falls back to the alias, then to the id', () => {
    expect(modelTooltipTitle({ id: 'id-1', name: ' ', alias: 'GPT-4o' })).toBe('GPT-4o')
    expect(modelTooltipTitle({ id: 'id-1' })).toBe('id-1')
  })
})

describe('buildModelTooltip', () => {
  it('lists the name, alias, remark and billing of a system model in English', () => {
    const item = model('id-1', { source: 'platform', name: 'gpt-4o', alias: 'GPT-4o', description: 'Fast model', billingType: 'in plan' })
    expect(buildModelTooltip(item, COPY.en)).toBe('gpt-4o\nAlias: GPT-4o\nRemark: Fast model\nBilling: Plan')
  })

  it('uses the Chinese labels and separator in Chinese', () => {
    const item = model('id-1', { source: 'platform', name: 'gpt-4o', alias: 'GPT-4o', description: '快速模型', billingType: 'pay as you go' })
    expect(buildModelTooltip(item, COPY['zh-CN'])).toBe('gpt-4o\n别名：GPT-4o\n备注：快速模型\n计费：按量付费')
  })

  it('names the plan in parentheses after the billing type of an in-plan model', () => {
    const item = model('id-1', { source: 'platform', name: 'gpt-4o', alias: 'gpt-4o', billingType: 'in plan', planNameZh: '专业版', planNameEn: 'Pro' })
    expect(buildModelTooltip(item, COPY.en)).toBe('gpt-4o\nBilling: Plan (Pro)')
    expect(buildModelTooltip(item, COPY['zh-CN'])).toBe('gpt-4o\n计费：套餐（专业版）')
  })

  it('falls back to the plan name of the other language and ignores blank names', () => {
    const onlyZh = model('id-1', { source: 'platform', name: 'm', alias: 'm', billingType: 'in plan', planNameZh: ' 专业版 ' })
    const onlyEn = model('id-2', { source: 'platform', name: 'm', alias: 'm', billingType: 'in plan', planNameEn: 'Pro' })
    const blankEn = model('id-3', { source: 'platform', name: 'm', alias: 'm', billingType: 'in plan', planNameZh: '专业版', planNameEn: '  ' })
    const blank = model('id-4', { source: 'platform', name: 'm', alias: 'm', billingType: 'in plan', planNameZh: ' ', planNameEn: '' })
    expect(buildModelTooltip(onlyZh, COPY.en)).toBe('m\nBilling: Plan (专业版)')
    expect(buildModelTooltip(onlyEn, COPY['zh-CN'])).toBe('m\n计费：套餐（Pro）')
    expect(buildModelTooltip(blankEn, COPY.en)).toBe('m\nBilling: Plan (专业版)')
    expect(buildModelTooltip(blank, COPY.en)).toBe('m\nBilling: Plan')
  })

  it('does not name the plan for a free or pay-as-you-go model, nor in the menu badge', () => {
    const free = model('id-1', { source: 'platform', name: 'm', alias: 'm', billingType: 'free', planNameEn: 'Free', planNameZh: '免费版' })
    const payg = model('id-2', { source: 'platform', name: 'm', alias: 'm', billingType: 'pay as you go', planNameEn: 'Pro' })
    const plan = model('id-3', { source: 'platform', name: 'm', alias: 'm', billingType: 'in plan', planNameEn: 'Pro' })
    expect(buildModelTooltip(free, COPY.en)).toBe('m\nBilling: Free')
    expect(buildModelTooltip(payg, COPY.en)).toBe('m\nBilling: Pay as you go')
    expect(modelTrailingMark(plan, COPY.en)).toEqual({ kind: 'billing', label: 'Plan' })
  })

  it('does not show a plan name for models that show no billing', () => {
    const local = model('id-1', { source: 'local', name: 'm', alias: 'm', billingType: 'in plan', planNameEn: 'Pro' })
    const card = model('id-2', { source: 'platform', name: 'm', alias: 'm', billingType: 'benefit card', cardName: 'Spring', planNameEn: 'Pro' })
    expect(buildModelTooltip(local, COPY.en)).toBe('m')
    expect(buildModelTooltip(card, COPY.en)).toBe('m\nBenefit card: Spring')
  })

  it('leaves out the alias when it repeats the first line', () => {
    expect(buildModelTooltip(model('id-1', { name: 'gpt-4o', alias: ' gpt-4o ' }), COPY.en)).toBe('gpt-4o')
    expect(buildModelTooltip({ id: 'id-1', alias: 'GPT-4o' }, COPY.en)).toBe('GPT-4o')
  })

  it('leaves out the lines whose value is unknown', () => {
    const item = model('id-1', { source: 'platform', name: 'gpt-4o', alias: '  ', description: ' ' })
    expect(buildModelTooltip(item, COPY.en)).toBe('gpt-4o')
  })

  it('adds the benefit card line, and no billing line, for a benefit card model', () => {
    const item = model('id-1', {
      source: 'platform',
      name: 'gpt-4o',
      billingType: 'benefit card',
      cardName: 'Spring card',
    })
    expect(buildModelTooltip(item, COPY.en)).toBe('gpt-4o\nBenefit card: Spring card')
    expect(buildModelTooltip(item, COPY['zh-CN'])).toBe('gpt-4o\n权益卡：Spring card')
  })

  it('adds the app line with the app name, falling back to the bundle id', () => {
    const named = model('id-1', { source: 'app', name: 'm', appBundleId: 'com.notes', appName: 'Notes' })
    const unnamed = model('id-2', { source: 'app', name: 'm', appBundleId: 'com.notes' })
    expect(buildModelTooltip(named, COPY.en)).toBe('m\nApp: Notes')
    expect(buildModelTooltip(unnamed, COPY.en)).toBe('m\nApp: com.notes')
    expect(buildModelTooltip(named, COPY['zh-CN'])).toBe('m\n应用：Notes')
  })

  it('never shows the model id or the bundle id of a named app', () => {
    const item = model('secret-model-id', { source: 'app', name: 'm', alias: 'M', appBundleId: 'com.secret.bundle', appName: 'Notes' })
    const tooltip = buildModelTooltip(item, COPY.en)
    expect(tooltip).not.toContain('secret-model-id')
    expect(tooltip).not.toContain('com.secret.bundle')
  })
})
