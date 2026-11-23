import { describe, expect, it } from 'vitest'
import { placeTooltip } from './tooltipPosition'

const viewport = { width: 800, height: 600 }
const tooltip = { width: 200, height: 80 }

describe('placeTooltip', () => {
  it('goes below the anchor, indented from its left edge, when it fits', () => {
    const position = placeTooltip({ left: 100, top: 200, bottom: 240 }, tooltip, viewport)
    expect(position).toEqual({ top: 246, left: 116 })
  })

  it('flips above the anchor when there is no room below', () => {
    const position = placeTooltip({ left: 100, top: 520, bottom: 560 }, tooltip, viewport)
    expect(position).toEqual({ top: 520 - 6 - 80, left: 116 })
  })

  it('still fits below when it ends exactly at the margin', () => {
    // belowTop 246 + height 80 + margin 8 = 334
    const position = placeTooltip({ left: 0, top: 200, bottom: 240 }, tooltip, { width: 800, height: 334 })
    expect(position.top).toBe(246)
  })

  it('goes on the side with more room, kept in the viewport, when it fits on neither side', () => {
    const smallViewport = { width: 800, height: 120 }
    const nearBottom = placeTooltip({ left: 0, top: 70, bottom: 100 }, tooltip, smallViewport)
    // Room above (70) is more than room below (20): above, then pushed down to the margin.
    expect(nearBottom.top).toBe(8)

    const nearTop = placeTooltip({ left: 0, top: 10, bottom: 40 }, tooltip, smallViewport)
    // Room below (80) is more than room above (10): below, then pushed up to fit.
    expect(nearTop.top).toBe(120 - 80 - 8)
  })

  it('pushes the tooltip left when it would run past the right edge', () => {
    const position = placeTooltip({ left: 700, top: 200, bottom: 240 }, tooltip, viewport)
    expect(position.left).toBe(800 - 200 - 8)
  })

  it('keeps the margin from the left edge', () => {
    const position = placeTooltip({ left: -50, top: 200, bottom: 240 }, tooltip, viewport)
    expect(position.left).toBe(8)
  })

  it('pins a tooltip wider or taller than the viewport to the margin', () => {
    const position = placeTooltip({ left: 100, top: 50, bottom: 90 }, { width: 900, height: 700 }, viewport)
    expect(position).toEqual({ top: 8, left: 8 })
  })

  it('honors custom gap, margin and inset', () => {
    const position = placeTooltip({ left: 100, top: 200, bottom: 240 }, tooltip, viewport, { gap: 10, margin: 20, inset: 4 })
    expect(position).toEqual({ top: 250, left: 104 })
  })
})
