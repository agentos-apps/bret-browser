import { describe, expect, it, vi } from 'vitest'
import { ViewLayoutManager } from '../../main/managers/ViewLayoutManager'

describe('ViewLayoutManager', () => {
  function createManager(size: [number, number] = [1440, 900]) {
    const window = {
      getContentSize: vi.fn(() => size),
    }
    return new ViewLayoutManager(window as never)
  }

  it('根据窗口尺寸和侧栏状态计算内容区域', () => {
    const manager = createManager()

    manager.updateMetrics({
      headerHeight: 120,
      sidebarWidth: 360,
      sidebarOpen: true,
    })

    expect(manager.getContentBounds()).toEqual({
      x: 0,
      y: 120,
      width: 1080,
      height: 780,
    })
    expect(manager.getSideBounds()).toEqual({
      x: 1080,
      y: 120,
      width: 360,
      height: 780,
    })
  })

  it('刷新窗口尺寸后更新 overlay 与 top 边界', () => {
    const window = {
      getContentSize: vi.fn()
        .mockReturnValueOnce([1200, 800])
        .mockReturnValueOnce([1024, 640]),
    }
    const manager = new ViewLayoutManager(window as never)

    manager.refreshWindowSize()

    expect(manager.getOverlayBounds()).toEqual({
      x: 0,
      y: 0,
      width: 1024,
      height: 640,
    })
    expect(manager.getTopBounds()).toEqual({
      x: 0,
      y: 0,
      width: 1024,
      height: 105,
    })
  })

  it('HTML 全屏时将 shell 视图移出窗口而不是压成零尺寸', () => {
    const manager = createManager([1280, 720])

    manager.updateMetrics({
      headerHeight: 112,
      sidebarWidth: 320,
      sidebarOpen: true,
      chromeHidden: true,
    })

    expect(manager.getContentBounds()).toEqual({
      x: 0,
      y: 0,
      width: 1280,
      height: 720,
    })
    expect(manager.getTopBounds()).toEqual({
      x: 0,
      y: -10000,
      width: 1280,
      height: 112,
    })
    expect(manager.getSideBounds()).toEqual({
      x: 1280,
      y: -10000,
      width: 0,
      height: 720,
    })
  })
})
