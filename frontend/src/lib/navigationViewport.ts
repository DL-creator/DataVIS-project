import { zoomIdentity } from 'd3'
import type { ZoomTransform } from 'd3'

export interface LayoutSize {
  width: number
  height: number
}

export interface ViewportSize {
  width: number
  height: number
}

export interface Point {
  x: number
  y: number
}

export interface MinimapGeometry {
  width: number
  height: number
  scale: number
}

export interface MinimapViewportRect {
  x: number
  y: number
  width: number
  height: number
  coversLayout: boolean
}

export const MINIMAP_MAX_WIDTH = 188
export const MINIMAP_MAX_HEIGHT = 124
export const MINIMAP_VISIBILITY_FACTOR = 1.05

function isPositive(value: number): boolean {
  return Number.isFinite(value) && value > 0
}

export function fitTransform(
  layout: LayoutSize,
  width: number,
  height: number,
): ZoomTransform {
  if (!isPositive(width) || !isPositive(height) || !isPositive(layout.width) || !isPositive(layout.height)) {
    return zoomIdentity
  }
  const scale = Math.min(
    1.25,
    Math.min(width / layout.width, height / layout.height) * 0.98,
  )
  return zoomIdentity
    .translate((width - layout.width * scale) / 2, (height - layout.height * scale) / 2)
    .scale(scale)
}

export function initialTransform(
  layout: LayoutSize,
  width: number,
  height: number,
): ZoomTransform {
  const fitted = fitTransform(layout, width, height)
  if (fitted.k >= 1) {
    return fitted
  }
  const scale = Math.min(1.25, fitted.k * 1.3)
  return zoomIdentity
    .translate(width / 2 - (layout.width * scale) / 2, height / 2 - (layout.height * scale) / 2)
    .scale(scale)
}

export interface ReadableLayout extends LayoutSize {
  positions: ReadonlyMap<string, { y: number; height: number }>
  orderedColumns: ReadonlyArray<{ nodeKeys: readonly string[] }>
}

export const READABLE_MIN_SCALE = 1
export const READABLE_MAX_SCALE = 1.2

/**
 * Readable default view: never below 1:1 so labels stay legible, anchored at the start
 * column, and centred vertically on the first column when the graph is taller than the
 * viewport. fitTransform still shows the whole graph.
 */
export function readableInitialTransform(
  layout: ReadableLayout,
  width: number,
  height: number,
): ZoomTransform {
  if (!isPositive(width) || !isPositive(height) || !isPositive(layout.width) || !isPositive(layout.height)) {
    return zoomIdentity
  }
  const fitScale = Math.min(width / layout.width, height / layout.height)
  const k = Math.min(READABLE_MAX_SCALE, Math.max(READABLE_MIN_SCALE, fitScale))
  const scaledHeight = layout.height * k
  let ty = 0
  if (scaledHeight > height) {
    const centres = (layout.orderedColumns[0]?.nodeKeys ?? [])
      .map((key) => layout.positions.get(key))
      .filter((position): position is { y: number; height: number } => position !== undefined)
      .map((position) => position.y + position.height / 2)
    const focusY = centres.length > 0
      ? centres.reduce((sum, value) => sum + value, 0) / centres.length
      : 0
    ty = Math.min(0, Math.max(height - scaledHeight, height * 0.4 - focusY * k))
  }
  return zoomIdentity.translate(4, ty).scale(k)
}

export function shouldShowMinimap(
  layout: LayoutSize,
  viewport: ViewportSize,
  factor = MINIMAP_VISIBILITY_FACTOR,
): boolean {
  if (!isPositive(layout.width) || !isPositive(layout.height)) {
    return false
  }
  if (!isPositive(viewport.width) || !isPositive(viewport.height)) {
    return false
  }
  return (
    layout.width > viewport.width * factor
    || layout.height > viewport.height * factor
  )
}

export function minimapGeometry(
  layout: LayoutSize,
  maxWidth = MINIMAP_MAX_WIDTH,
  maxHeight = MINIMAP_MAX_HEIGHT,
): MinimapGeometry {
  const safeWidth = Math.max(1, isPositive(layout.width) ? layout.width : 1)
  const safeHeight = Math.max(1, isPositive(layout.height) ? layout.height : 1)
  const scale = Math.min(maxWidth / safeWidth, maxHeight / safeHeight)
  return {
    width: safeWidth * scale,
    height: safeHeight * scale,
    scale,
  }
}

export function viewportRectInMinimap(
  transform: ZoomTransform,
  viewport: ViewportSize,
  layout: LayoutSize,
  geometry: MinimapGeometry,
): MinimapViewportRect | null {
  if (
    !isPositive(viewport.width)
    || !isPositive(viewport.height)
    || !isPositive(layout.width)
    || !isPositive(layout.height)
    || !isPositive(transform.k)
    || !isPositive(geometry.scale)
  ) {
    return null
  }

  const worldLeft = -transform.x / transform.k
  const worldTop = -transform.y / transform.k
  const worldRight = (viewport.width - transform.x) / transform.k
  const worldBottom = (viewport.height - transform.y) / transform.k

  const left = Math.max(0, Math.min(layout.width, worldLeft))
  const top = Math.max(0, Math.min(layout.height, worldTop))
  const right = Math.max(0, Math.min(layout.width, worldRight))
  const bottom = Math.max(0, Math.min(layout.height, worldBottom))

  if (right <= left || bottom <= top) {
    return null
  }

  return {
    x: left * geometry.scale,
    y: top * geometry.scale,
    width: (right - left) * geometry.scale,
    height: (bottom - top) * geometry.scale,
    coversLayout: (
      worldLeft <= 0
      && worldTop <= 0
      && worldRight >= layout.width
      && worldBottom >= layout.height
    ),
  }
}

export function minimapPointToWorld(
  point: Point,
  geometry: MinimapGeometry,
  layout: LayoutSize,
): Point {
  const scale = isPositive(geometry.scale) ? geometry.scale : 1
  return {
    x: Math.max(0, Math.min(layout.width, point.x / scale)),
    y: Math.max(0, Math.min(layout.height, point.y / scale)),
  }
}

export function centeredTransform(
  worldPoint: Point,
  scale: number,
  viewport: ViewportSize,
): ZoomTransform {
  const safeScale = isPositive(scale) ? scale : 1
  return zoomIdentity
    .translate(
      viewport.width / 2 - worldPoint.x * safeScale,
      viewport.height / 2 - worldPoint.y * safeScale,
    )
    .scale(safeScale)
}

export function panTransform(
  transform: ZoomTransform,
  dx: number,
  dy: number,
): ZoomTransform {
  const safeScale = isPositive(transform.k) ? transform.k : 1
  return zoomIdentity
    .translate(transform.x + dx, transform.y + dy)
    .scale(safeScale)
}
