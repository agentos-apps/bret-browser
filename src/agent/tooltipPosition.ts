/** The edges of the element a tooltip points at, in viewport coordinates. */
export interface TooltipAnchor {
  left: number
  top: number
  bottom: number
}

export interface TooltipSize {
  width: number
  height: number
}

export interface TooltipViewport {
  width: number
  height: number
}

export interface TooltipPlacementOptions {
  /** Space between the anchor and the tooltip. */
  gap?: number
  /** Smallest distance kept between the tooltip and the viewport edges. */
  margin?: number
  /** How far the tooltip is indented from the left edge of the anchor. */
  inset?: number
}

/** Keeps `value` inside `[min, max]`; when the range is empty (`max < min`) the minimum wins. */
function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max))
}

/**
 * Places a fixed-position tooltip next to its anchor.
 *
 * The tooltip goes below the anchor when it fits, otherwise above it; when it fits on neither side it goes on
 * the side with more room and is pushed back into the viewport. Horizontally it starts `inset` px right of the
 * anchor's left edge and is kept inside the viewport.
 */
export function placeTooltip(
  anchor: TooltipAnchor,
  tooltip: TooltipSize,
  viewport: TooltipViewport,
  options: TooltipPlacementOptions = {},
): { top: number; left: number } {
  const { gap = 6, margin = 8, inset = 16 } = options

  const belowTop = anchor.bottom + gap
  const aboveTop = anchor.top - gap - tooltip.height
  const fitsBelow = belowTop + tooltip.height + margin <= viewport.height
  const fitsAbove = aboveTop >= margin

  let top: number
  if (fitsBelow) {
    top = belowTop
  } else if (fitsAbove) {
    top = aboveTop
  } else {
    const roomBelow = viewport.height - anchor.bottom
    const roomAbove = anchor.top
    top = roomBelow >= roomAbove ? belowTop : aboveTop
  }

  return {
    top: clamp(top, margin, viewport.height - tooltip.height - margin),
    left: clamp(anchor.left + inset, margin, viewport.width - tooltip.width - margin),
  }
}
