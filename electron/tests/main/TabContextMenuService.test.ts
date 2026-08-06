import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const menus: MockMenu[] = []

  class MockMenuItem {
    label?: string
    type?: string
    enabled?: boolean
    click?: () => void

    constructor(options: { label?: string; type?: string; enabled?: boolean; click?: () => void }) {
      Object.assign(this, options)
    }
  }

  class MockMenu {
    items: MockMenuItem[] = []
    popup = vi.fn()

    constructor() {
      menus.push(this)
    }

    append(item: MockMenuItem) {
      this.items.push(item)
    }
  }

  return { menus, MockMenu, MockMenuItem }
})

vi.mock('electron', async () => {
  const actual = await vi.importActual<typeof import('electron')>('electron')
  return {
    ...actual,
    Menu: mocks.MockMenu,
    MenuItem: mocks.MockMenuItem,
  }
})

import { TabContextMenuService } from '../../main/managers/tab-manager/TabContextMenuService'

describe('TabContextMenuService', () => {
  beforeEach(() => {
    mocks.menus.length = 0
  })

  function createParams(overrides: Record<string, unknown> = {}) {
    return {
      x: 10,
      y: 20,
      frame: null,
      linkURL: '',
      linkText: '',
      pageURL: 'https://example.com',
      frameURL: 'https://example.com',
      srcURL: '',
      mediaType: 'none',
      hasImageContents: false,
      isEditable: false,
      selectionText: '',
      titleText: '',
      altText: '',
      suggestedFilename: '',
      selectionRect: { x: 0, y: 0, width: 0, height: 0 },
      selectionStartOffset: 0,
      referrerPolicy: 'default',
      misspelledWord: '',
      dictionarySuggestions: [],
      frameCharset: 'UTF-8',
      formControlType: 'none',
      spellcheckEnabled: false,
      menuSourceType: 'mouse',
      mediaFlags: {},
      editFlags: {
        canUndo: false,
        canRedo: false,
        canCut: false,
        canCopy: false,
        canPaste: false,
        canDelete: false,
        canSelectAll: false,
      },
      ...overrides,
    } as unknown as Electron.ContextMenuParams
  }

  function showMenu(params: Electron.ContextMenuParams) {
    const webContents = {
      navigationHistory: {
        canGoBack: vi.fn(() => true),
        canGoForward: vi.fn(() => true),
        goBack: vi.fn(),
        goForward: vi.fn(),
      },
      reload: vi.fn(),
      cut: vi.fn(),
      copy: vi.fn(),
      paste: vi.fn(),
      selectAll: vi.fn(),
      inspectElement: vi.fn(),
      downloadURL: vi.fn(),
    }
    const tab = { view: { webContents } }
    const service = new TabContextMenuService({} as never, vi.fn())

    service.show(tab as never, params)

    return { menu: mocks.menus.at(-1), webContents }
  }

  function menuItems(menu: InstanceType<typeof mocks.MockMenu> | undefined) {
    return menu?.items.map((item) => item.type === 'separator' ? 'separator' : item.label) ?? []
  }

  it('按 Chrome 习惯排列链接操作，并移除导航操作', () => {
    const { menu, webContents } = showMenu(createParams({ linkURL: 'https://example.com/file.pdf' }))

    expect(menuItems(menu)).toEqual([
      '在新标签页打开链接',
      'separator',
      '链接另存为...',
      '复制链接地址',
      '下载链接目标',
      'separator',
      '检查元素',
    ])
    expect(webContents.navigationHistory.canGoBack).not.toHaveBeenCalled()
    expect(webContents.navigationHistory.canGoForward).not.toHaveBeenCalled()
    expect(webContents.navigationHistory.goBack).not.toHaveBeenCalled()
    expect(webContents.navigationHistory.goForward).not.toHaveBeenCalled()
    expect(webContents.reload).not.toHaveBeenCalled()
  })

  it('普通页面只显示开发者操作，不显示无关编辑项', () => {
    const { menu } = showMenu(createParams())

    expect(menuItems(menu)).toEqual(['检查元素'])
  })

  it('仅在可编辑或存在选区时显示可用的编辑操作', () => {
    const { menu } = showMenu(createParams({
      isEditable: true,
      editFlags: {
        canUndo: false,
        canRedo: false,
        canCut: false,
        canCopy: true,
        canPaste: true,
        canDelete: false,
        canSelectAll: true,
      },
    }))

    expect(menuItems(menu)).toEqual([
      '复制',
      '粘贴',
      '全选',
      'separator',
      '检查元素',
    ])
  })
})
