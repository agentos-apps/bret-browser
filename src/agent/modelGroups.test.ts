import { describe, expect, it } from 'vitest'
import { COPY, type AgentModel } from './data'
import { groupModelsBySource, isModelGroupTitleUppercase, modelGroupTitle, resolveModelSource } from './modelGroups'

function model(id: string, extra: Partial<AgentModel> = {}): AgentModel {
  return { id, name: id, ...extra }
}

function ids(models: AgentModel[]) {
  return models.map((item) => item.id)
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
  it('orders groups as local, platform, custom, then app', () => {
    const groups = groupModelsBySource([
      model('app-1', { source: 'app', appBundleId: 'com.example.notes', appName: 'Notes' }),
      model('custom-1', { source: 'custom' }),
      model('platform-1', { source: 'platform' }),
      model('local-1', { source: 'local' }),
    ])

    expect(groups.map((group) => group.source)).toEqual(['local', 'platform', 'custom', 'app'])
    expect(groups.map((group) => group.key)).toEqual(['local', 'platform', 'custom', 'app:com.example.notes'])
  })

  it('omits empty groups', () => {
    const groups = groupModelsBySource([model('platform-1', { source: 'platform' })])
    expect(groups.map((group) => group.source)).toEqual(['platform'])
    expect(groupModelsBySource([])).toEqual([])
  })

  it('keeps the input order inside each group', () => {
    const groups = groupModelsBySource([
      model('b', { source: 'local' }),
      model('a', { source: 'local' }),
      model('d', { source: 'app', appBundleId: 'com.x', appName: 'X' }),
      model('c', { source: 'app', appBundleId: 'com.x', appName: 'X' }),
    ])

    expect(ids(groups[0].models)).toEqual(['b', 'a'])
    expect(ids(groups[1].models)).toEqual(['d', 'c'])
  })

  it('splits app models into one group per app, sorted by label ignoring case', () => {
    const groups = groupModelsBySource([
      model('zeta-1', { source: 'app', appBundleId: 'com.zeta', appName: 'zeta' }),
      model('alpha-1', { source: 'app', appBundleId: 'com.alpha', appName: 'Alpha' }),
      model('zeta-2', { source: 'app', appBundleId: 'com.zeta', appName: 'zeta' }),
      model('beta-1', { source: 'app', appBundleId: 'com.beta', appName: 'beta' }),
    ])

    expect(groups.map((group) => group.appLabel)).toEqual(['Alpha', 'beta', 'zeta'])
    expect(ids(groups[2].models)).toEqual(['zeta-1', 'zeta-2'])
  })

  it('falls back to the bundle id, then the app name, as the grouping identity', () => {
    const groups = groupModelsBySource([
      model('a', { source: 'app', appBundleId: 'com.only.bundle' }),
      model('b', { source: 'app', appName: 'Only Name' }),
    ])

    expect(groups.map((group) => group.appLabel)).toEqual(['com.only.bundle', 'Only Name'])
    expect(groups[0].appName).toBeUndefined()
    expect(groups[1].appBundleId).toBeUndefined()
  })

  it('puts app models without any app identity into one label-less group, after named apps', () => {
    const groups = groupModelsBySource([
      model('anon-1', { source: 'app' }),
      model('blank', { source: 'app', appBundleId: '  ', appName: ' ' }),
      model('named', { source: 'app', appBundleId: 'com.named', appName: 'Named' }),
    ])

    expect(groups).toHaveLength(2)
    expect(groups[0].appLabel).toBe('Named')
    expect(groups[1].appLabel).toBe('')
    expect(ids(groups[1].models)).toEqual(['anon-1', 'blank'])
    expect(groups[1].key).toBe('app:')
  })

  it('does not mix two apps that share the same display name', () => {
    const groups = groupModelsBySource([
      model('a', { source: 'app', appBundleId: 'com.one', appName: 'Same' }),
      model('b', { source: 'app', appBundleId: 'com.two', appName: 'Same' }),
    ])

    expect(groups.map((group) => group.key)).toEqual(['app:com.one', 'app:com.two'])
  })

  it('groups legacy models without a source by isRemote / isCustom', () => {
    const groups = groupModelsBySource([
      model('custom-1', { isRemote: true, isCustom: true }),
      model('platform-1', { isRemote: true }),
      model('local-1'),
    ])

    expect(groups.map((group) => group.source)).toEqual(['local', 'platform', 'custom'])
  })

  it('does not mutate the input array', () => {
    const input = [model('b', { source: 'platform' }), model('a', { source: 'local' })]
    const snapshot = [...input]
    groupModelsBySource(input)
    expect(input).toEqual(snapshot)
  })
})

describe('modelGroupTitle', () => {
  it('uses the existing labels for non-app groups', () => {
    const groups = groupModelsBySource([
      model('l', { source: 'local' }),
      model('p', { source: 'platform' }),
      model('c', { source: 'custom' }),
    ])

    expect(groups.map((group) => modelGroupTitle(group, COPY.en))).toEqual(['Local', 'Remote · System', 'Remote · Custom'])
    expect(groups.map((group) => modelGroupTitle(group, COPY['zh-CN']))).toEqual(['本地', '远端 · 系统', '远端 · 自定义'])
  })

  it('titles app groups with the app name in both languages', () => {
    const [group] = groupModelsBySource([model('a', { source: 'app', appBundleId: 'com.notes', appName: 'Notes' })])

    expect(modelGroupTitle(group, COPY.en)).toBe('App · Notes')
    expect(modelGroupTitle(group, COPY['zh-CN'])).toBe('应用 · Notes')
  })

  it('falls back to the bundle id, then to the generic app label', () => {
    const [byBundle, anonymous] = groupModelsBySource([
      model('a', { source: 'app', appBundleId: 'com.only.bundle' }),
      model('b', { source: 'app' }),
    ])

    expect(modelGroupTitle(byBundle, COPY.en)).toBe('App · com.only.bundle')
    expect(modelGroupTitle(anonymous, COPY.en)).toBe('App')
    expect(modelGroupTitle(anonymous, COPY['zh-CN'])).toBe('应用')
  })

  it('treats special replacement patterns in the app name literally', () => {
    const [group] = groupModelsBySource([model('a', { source: 'app', appBundleId: 'com.x', appName: 'Cost $& $1 App' })])

    expect(modelGroupTitle(group, COPY.en)).toBe('App · Cost $& $1 App')
  })

  it('keeps the original letter case of the app name in the title', () => {
    const groups = groupModelsBySource([
      model('a', { source: 'app', appBundleId: 'com.mlx', appName: 'MLX Model Manager' }),
      model('b', { source: 'app', appBundleId: 'com.beta', appName: 'beta Notes' }),
    ])

    expect(groups.map((group) => modelGroupTitle(group, COPY.en))).toEqual(['App · beta Notes', 'App · MLX Model Manager'])
    expect(groups.map((group) => modelGroupTitle(group, COPY['zh-CN']))).toEqual(['应用 · beta Notes', '应用 · MLX Model Manager'])
  })
})

describe('isModelGroupTitleUppercase', () => {
  it('never forces the app group title to upper case, so the app name keeps its original case', () => {
    const [group] = groupModelsBySource([model('a', { source: 'app', appBundleId: 'com.mlx', appName: 'MLX Model Manager' })])

    expect(isModelGroupTitleUppercase(group)).toBe(false)
  })

  it('keeps the upper-case small-title style for the fixed local and remote groups', () => {
    const groups = groupModelsBySource([
      model('l', { source: 'local' }),
      model('p', { source: 'platform' }),
      model('c', { source: 'custom' }),
    ])

    expect(groups.map((group) => isModelGroupTitleUppercase(group))).toEqual([true, true, true])
  })
})
