import { useEffect, useMemo, useRef, useState } from 'react'
import { interpolateBlues, scaleSequential } from 'd3'
import {
  binBounds,
  binIndex,
  binSessionIndexes,
  buildBinnedPair,
  buildHistogram,
  buildSelectedBinCounts,
  densityFraction,
  densityValue,
  formatAttributeValue,
  formatAxisValue,
  makeAttributeAxis,
  sessionsInRegion,
  SESSION_ATTRIBUTE_BY_KEY,
} from '../lib/sessionAttributes'
import { AXIS_TICK_FONT_SIZE, AXIS_TITLE_FONT_SIZE, canvasFont, SESSION_POINT_STYLE } from '../lib/chartTheme'
import type {
  AttributeAxis,
  PatternColorScale,
  PatternDensityMode,
  SessionAttributeData,
  SessionAttributeKey,
} from '../lib/sessionAttributes'

interface PatternsFocusedViewProps {
  data: SessionAttributeData
  xKey: SessionAttributeKey
  yKey: SessionAttributeKey
  baseXAxis: AttributeAxis
  baseYAxis: AttributeAxis
  fullXAxis: AttributeAxis
  fullYAxis: AttributeAxis
  selectedIndexes: readonly number[]
  display: 'standard' | 'binned' | 'histogram'
  densityMode: PatternDensityMode
  colorScale: PatternColorScale
  binCount: number
  onDisplayChange: (display: 'standard' | 'binned' | 'histogram') => void
  onSelectionChange: (indexes: number[]) => void
  outcome: 'finished' | 'unfinished' | null
  canSwitchOutcome: boolean
  allowedDisplays: ('standard' | 'binned' | 'histogram')[]
  onSwitchOutcome?: () => void
}

interface ViewBox { x0: number; x1: number; y0: number; y1: number }
interface BrushState { x0: number; y0: number; x1: number; y1: number }
interface DragState { mode: 'pan' | 'brush'; startX: number; startY: number; view: ViewBox; moved: boolean }
interface HoverState { clientX: number; clientY: number; xValue: number; yValue: number; count: number | null; selectedCount: number | null; label?: string }

const MARGIN_LEFT = 84
const MARGIN_TOP = 18
const MARGIN_RIGHT = 16
const MARGIN_BOTTOM_FLAT = 46    // histogram: horizontal tick labels
const MARGIN_BOTTOM_ANGLED = 62  // points / binned: angled tick labels need more room
const X_LABEL_ANGLE = (35 * Math.PI) / 180
const MINOR_DIVISIONS = 5
const CLICK_TOLERANCE = 4

/** Round the count axis up to a "nice" maximum with whole-number ticks (0, 10k, 20k, ...). */
function niceCountAxis(maxCount: number, targetTicks = 4): { max: number; ticks: number[] } {
  const rawStep = Math.max(1, maxCount) / targetTicks
  const magnitude = 10 ** Math.floor(Math.log10(rawStep))
  const residual = rawStep / magnitude
  const step = Math.max(1, (residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 5 ? 5 : 10) * magnitude)
  const tickCount = Math.max(1, Math.ceil(Math.max(1, maxCount) / step))
  return { max: tickCount * step, ticks: Array.from({ length: tickCount + 1 }, (_, i) => i * step) }
}

/** Values halfway between major ticks (MINOR_DIVISIONS per tick step), excluding the major ticks themselves. */
function minorValues(ticks: readonly number[], lo: number, hi: number): number[] {
  if (ticks.length < 2) return []
  const minorStep = (ticks[1] - ticks[0]) / MINOR_DIVISIONS
  if (!(minorStep > 0)) return []
  // Integer-valued axes (e.g. link distance 0..7) would get meaningless fractional lines.
  if (ticks.every(Number.isInteger) && !Number.isInteger(minorStep)) return []
  const start = ticks[0]
  const first = Math.ceil((lo - start) / minorStep)
  const last = Math.floor((hi - start) / minorStep)
  const out: number[] = []
  for (let i = first; i <= last; i += 1) {
    if (((i % MINOR_DIVISIONS) + MINOR_DIVISIONS) % MINOR_DIVISIONS !== 0) out.push(start + i * minorStep)
  }
  return out
}

function clamp(value: number, min: number, max: number): number { return Math.min(max, Math.max(min, value)) }

/** Keep a zoom/pan window inside the active axis domain so ticks stay valid. */
function fitViewRange(start: number, end: number, min: number, max: number): { start: number; end: number } {
  const domainSpan = max - min
  if (!(domainSpan > 0)) return { start: min, end: max }
  const span = Math.min(Math.max(end - start, domainSpan / 500), domainSpan)
  let nextStart = start
  if (nextStart < min) nextStart = min
  if (nextStart + span > max) nextStart = max - span
  if (nextStart < min) nextStart = min
  return { start: nextStart, end: nextStart + span }
}

export function PatternsFocusedView({
  data, xKey, yKey, baseXAxis, baseYAxis, fullXAxis, fullYAxis, selectedIndexes, display, densityMode, colorScale, binCount,
  onDisplayChange, onSelectionChange, outcome, canSwitchOutcome, allowedDisplays, onSwitchOutcome,
}: PatternsFocusedViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const [viewport, setViewport] = useState({ width: 640, height: 420 })
  const [useFullRange, setUseFullRange] = useState(false)
  const activeXAxis = useFullRange ? fullXAxis : baseXAxis
  const activeYAxis = useFullRange ? fullYAxis : baseYAxis

  const xDefinition = SESSION_ATTRIBUTE_BY_KEY[xKey]
  const yDefinition = SESSION_ATTRIBUTE_BY_KEY[yKey]
  const xColumn = data.columns[xKey]
  const yColumn = data.columns[yKey]
  const histogramMode = display === 'histogram' || xKey === yKey
  const color = useMemo(() => scaleSequential(interpolateBlues).domain([0, 1]), [])

  const defaultY0 = histogramMode ? 0 : baseYAxis.min
  const defaultY1 = histogramMode ? 1 : baseYAxis.max

  const [view, setView] = useState<ViewBox>({ x0: baseXAxis.min, x1: baseXAxis.max, y0: defaultY0, y1: defaultY1 })
  const [brush, setBrush] = useState<BrushState | null>(null)
  const [hover, setHover] = useState<HoverState | null>(null)

  useEffect(() => {
    setBrush(null); setHover(null)
  }, [xKey, yKey, histogramMode])

  // Each newly opened cell starts from its own focused axis domain, while
  // mode switches on the same cell keep the current full-range setting.
  useEffect(() => {
    setUseFullRange(false)
    setView({
      x0: baseXAxis.min,
      x1: baseXAxis.max,
      y0: histogramMode ? 0 : baseYAxis.min,
      y1: histogramMode ? 1 : baseYAxis.max,
    })
  }, [xKey, yKey, baseXAxis.min, baseXAxis.max, baseYAxis.min, baseYAxis.max, histogramMode])

  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const update = () => setViewport({ width: element.clientWidth, height: element.clientHeight })
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const geometry = useMemo(() => {
    const width = Math.max(80, viewport.width - MARGIN_LEFT - MARGIN_RIGHT)
    const marginBottom = histogramMode ? MARGIN_BOTTOM_FLAT : MARGIN_BOTTOM_ANGLED
    const height = Math.max(60, viewport.height - MARGIN_TOP - marginBottom)
    return { left: MARGIN_LEFT, top: MARGIN_TOP, width, height, bottom: MARGIN_TOP + height, right: MARGIN_LEFT + width, marginBottom }
  }, [histogramMode, viewport.height, viewport.width])

  const viewXAxis = useMemo(() => makeAttributeAxis(xDefinition, view.x0, view.x1, binCount), [binCount, view.x0, view.x1, xDefinition])
  const viewYAxis = useMemo(() => makeAttributeAxis(yDefinition, view.y0, view.y1, binCount), [binCount, view.y0, view.y1, yDefinition])

  const histogram = useMemo(() => histogramMode ? buildHistogram(xColumn, viewXAxis, selectedIndexes) : null, [histogramMode, xColumn, viewXAxis, selectedIndexes])
  const countAxis = useMemo(() => niceCountAxis(histogram?.maxCount ?? 1), [histogram?.maxCount])
  const viewPair = useMemo(() => (!histogramMode && display === 'binned' ? buildBinnedPair(data, xKey, yKey, viewXAxis, viewYAxis) : null), [data, display, histogramMode, viewXAxis, viewYAxis, xKey, yKey])
  const selectedBins = useMemo(() => (viewPair ? buildSelectedBinCounts(data, selectedIndexes, xKey, yKey, viewXAxis, viewYAxis) : null), [data, selectedIndexes, viewPair, viewXAxis, viewYAxis, xKey, yKey])
  const maxDensity = viewPair ? densityValue(viewPair.maxCount, viewPair.valid, densityMode) : 0
  const legendGradient = useMemo(() => `linear-gradient(to right, ${Array.from({ length: 12 }, (_, i) => `${color(i / 11)} ${(i / 11 * 100).toFixed(1)}%`).join(', ')})`, [color])

  function mapX(value: number): number { return geometry.left + ((value - view.x0) / (view.x1 - view.x0 || 1)) * geometry.width }
  function mapY(value: number): number {
    if (histogramMode) return geometry.bottom - (value / countAxis.max) * geometry.height
    return geometry.bottom - ((value - view.y0) / (view.y1 - view.y0 || 1)) * geometry.height
  }
  function unmapX(pixel: number): number { return view.x0 + ((pixel - geometry.left) / geometry.width) * (view.x1 - view.x0) }
  function unmapY(pixel: number): number {
    if (histogramMode) return ((geometry.bottom - pixel) / geometry.height) * countAxis.max
    return view.y0 + ((geometry.bottom - pixel) / geometry.height) * (view.y1 - view.y0)
  }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.max(1, Math.floor(viewport.width * dpr))
    canvas.height = Math.max(1, Math.floor(viewport.height * dpr))
    canvas.style.width = `${viewport.width}px`
    canvas.style.height = `${viewport.height}px`
    const context = canvas.getContext('2d')
    if (!context) return
    context.setTransform(dpr, 0, 0, dpr, 0, 0)
    context.clearRect(0, 0, viewport.width, viewport.height)
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, viewport.width, viewport.height)

    const { left, top, width, height, bottom, right, marginBottom } = geometry

    context.lineWidth = 1
    const drawV = (x: number) => { context.beginPath(); context.moveTo(x, top); context.lineTo(x, bottom); context.stroke() }
    const drawH = (y: number) => { context.beginPath(); context.moveTo(left, y); context.lineTo(right, y); context.stroke() }

    if (histogramMode) {
      // Histogram: horizontal gridlines at the count ticks only (the bars already mark the x bins).
      context.strokeStyle = '#e7edf1'
      for (const tick of countAxis.ticks) drawH(mapY(tick))
    } else if (display !== 'standard') {
      // Binned gridlines: align with actual bin boundaries
      context.strokeStyle = '#e7edf1'
      const xBinMin = Math.max(0, Math.ceil((view.x0 - viewXAxis.min) / viewXAxis.binWidth))
      const xBinMax = Math.min(viewXAxis.binCount, Math.floor((view.x1 - viewXAxis.min) / viewXAxis.binWidth))
      for (let i = xBinMin; i <= xBinMax; i += 1) drawV(mapX(viewXAxis.min + i * viewXAxis.binWidth))
      const yBinMin = Math.max(0, Math.ceil((view.y0 - viewYAxis.min) / viewYAxis.binWidth))
      const yBinMax = Math.min(viewYAxis.binCount, Math.floor((view.y1 - viewYAxis.min) / viewYAxis.binWidth))
      for (let i = yBinMin; i <= yBinMax; i += 1) drawH(mapY(viewYAxis.min + i * viewYAxis.binWidth))
    } else {
      // Points: faint minor lines between ticks, then major lines at the labelled ticks
      context.strokeStyle = '#f1f5f7'
      for (const value of minorValues(viewXAxis.tickValues, view.x0, view.x1)) drawV(mapX(value))
      for (const value of minorValues(viewYAxis.tickValues, view.y0, view.y1)) drawH(mapY(value))
      context.strokeStyle = '#e7edf1'
      for (const tick of viewXAxis.tickValues.filter((tick) => tick >= view.x0 && tick <= view.x1)) drawV(mapX(tick))
      for (const tick of viewYAxis.tickValues.filter((tick) => tick >= view.y0 && tick <= view.y1)) drawH(mapY(tick))
    }

    context.strokeStyle = '#b8c5cf'
    context.strokeRect(left + 0.5, top + 0.5, width - 1, height - 1)

    context.fillStyle = '#6b7b89'
    context.font = canvasFont(AXIS_TICK_FONT_SIZE)

    // x tick labels: flat under histogram bars, angled (end anchored at the tick) otherwise
    const xTickValues = viewXAxis.tickValues.filter((tick) => tick >= view.x0 && tick <= view.x1)
    context.save()
    if (histogramMode) {
      context.textAlign = 'center'
      context.textBaseline = 'top'
      for (const tick of xTickValues) context.fillText(formatAxisValue(xDefinition, tick), mapX(tick), bottom + 6)
    } else {
      context.textAlign = 'right'
      context.textBaseline = 'middle'
      for (const tick of xTickValues) {
        context.save()
        context.translate(mapX(tick) + 4, bottom + 10)
        context.rotate(-X_LABEL_ANGLE)
        context.fillText(formatAxisValue(xDefinition, tick), 0, 0)
        context.restore()
      }
    }
    context.restore()

    // y tick labels: right-aligned, ending just left of the axis
    context.save()
    context.textAlign = 'right'
    context.textBaseline = 'middle'
    const yDisplayTicks = histogramMode ? countAxis.ticks : viewYAxis.tickValues.filter((tick) => tick >= view.y0 && tick <= view.y1)
    for (const tick of yDisplayTicks) context.fillText(histogramMode ? Math.round(tick).toLocaleString() : formatAxisValue(yDefinition, tick), left - 7, mapY(tick))
    context.restore()

    context.fillStyle = '#425564'
    context.font = canvasFont(AXIS_TITLE_FONT_SIZE, 600)
    context.textAlign = 'center'
    context.textBaseline = 'top'
    context.fillText(`${xDefinition.label} (${xDefinition.unit})`, left + width / 2, bottom + marginBottom - 20)
    context.save()
    context.translate(14, top + height / 2)
    context.rotate(-Math.PI / 2)
    context.textBaseline = 'middle'
    context.fillText(histogramMode ? 'Number of sessions' : `${yDefinition.label} (${yDefinition.unit})`, 0, 0)
    context.restore()

    context.save()
    context.beginPath()
    context.rect(left, top, width, height)
    context.clip()

    if (histogramMode && histogram) {
      const maxCount = Math.max(1, histogram.maxCount)
      for (let index = 0; index < histogram.counts.length; index += 1) {
        const count = histogram.counts[index]
        const selected = histogram.selectedCounts[index] ?? 0
        const range = binBounds(viewXAxis, index)
        const x0 = mapX(range.lower)
        const x1 = mapX(range.upper)
        const bw = Math.max(1, x1 - x0 - 1)
        if (count > 0) {
          const h = (count / countAxis.max) * height
          context.fillStyle = color(Math.max(0.16, Math.sqrt(count / maxCount)))
          context.fillRect(x0 + 0.5, bottom - h, bw, h)
        }
        if (selected > 0) {
          const h = (selected / countAxis.max) * height
          context.fillStyle = 'rgba(199, 81, 42, 0.88)'
          context.fillRect(x0 + 0.5, bottom - h, bw, h)
        }
        context.strokeStyle = 'rgba(255,255,255,0.8)'
        context.strokeRect(x0 + 0.5, bottom - ((count / countAxis.max) * height), bw, (count / countAxis.max) * height)
      }
    } else if (display === 'standard') {
      const hasSelection = selectedIndexes.length > 0
      const selected = new Set(selectedIndexes)
      context.fillStyle = hasSelection ? SESSION_POINT_STYLE.dimmedFill : SESSION_POINT_STYLE.fill
      context.beginPath()
      for (let index = 0; index < data.records.length; index += 1) {
        if (hasSelection && selected.has(index)) continue
        const xValue = xColumn.values[index]
        const yValue = yColumn.values[index]
        if (!Number.isFinite(xValue) || !Number.isFinite(yValue)) continue
        if (xValue < view.x0 || xValue > view.x1 || yValue < view.y0 || yValue > view.y1) continue
        const px = mapX(xValue); const py = mapY(yValue)
        context.moveTo(px + SESSION_POINT_STYLE.radius, py)
        context.arc(px, py, SESSION_POINT_STYLE.radius, 0, Math.PI * 2)
      }
      context.fill()
      if (hasSelection) {
        context.fillStyle = SESSION_POINT_STYLE.selectedFill
        context.beginPath()
        for (const index of selectedIndexes) {
          const xValue = xColumn.values[index]
          const yValue = yColumn.values[index]
          if (!Number.isFinite(xValue) || !Number.isFinite(yValue)) continue
          if (xValue < view.x0 || xValue > view.x1 || yValue < view.y0 || yValue > view.y1) continue
          const px = mapX(xValue); const py = mapY(yValue)
          context.moveTo(px + SESSION_POINT_STYLE.selectedRadius, py)
          context.arc(px, py, SESSION_POINT_STYLE.selectedRadius, 0, Math.PI * 2)
        }
        context.fill()
      }
    } else if (viewPair) {
      const xBins = viewPair.xAxis.binCount
      const yBins = viewPair.yAxis.binCount
      for (let yBin = 0; yBin < yBins; yBin += 1) {
        for (let xBin = 0; xBin < xBins; xBin += 1) {
          const count = viewPair.counts[yBin * xBins + xBin]
          if (count <= 0) continue
          const value = densityValue(count, viewPair.valid, densityMode)
          const fraction = densityFraction(value, maxDensity, colorScale)
          if (fraction === null) continue
          const xRange = binBounds(viewPair.xAxis, xBin)
          const yRange = binBounds(viewPair.yAxis, yBin)
          const x0 = mapX(xRange.lower); const x1 = mapX(xRange.upper)
          const y0 = mapY(yRange.upper); const y1 = mapY(yRange.lower)
          context.fillStyle = color(Math.max(0.08, fraction))
          context.fillRect(x0, y0, Math.max(1, x1 - x0 - 0.6), Math.max(1, y1 - y0 - 0.6))
        }
      }
      if (selectedBins) {
        let maxSelected = 0
        for (const count of selectedBins) maxSelected = Math.max(maxSelected, count)
        if (maxSelected > 0) {
          for (let yBin = 0; yBin < yBins; yBin += 1) {
            for (let xBin = 0; xBin < xBins; xBin += 1) {
              const count = selectedBins[yBin * xBins + xBin]
              if (count <= 0) continue
              const xRange = binBounds(viewPair.xAxis, xBin)
              const yRange = binBounds(viewPair.yAxis, yBin)
              const x0 = mapX(xRange.lower); const x1 = mapX(xRange.upper)
              const y0 = mapY(yRange.upper); const y1 = mapY(yRange.lower)
              context.fillStyle = `rgba(199, 81, 42, ${0.3 + 0.55 * (count / maxSelected)})`
              context.fillRect(x0, y0, Math.max(1, x1 - x0 - 0.6), Math.max(1, y1 - y0 - 0.6))
            }
          }
        }
      }
    }

    if (brush) {
      const x = Math.min(brush.x0, brush.x1); const y = Math.min(brush.y0, brush.y1)
      const w = Math.abs(brush.x1 - brush.x0); const h = Math.abs(brush.y1 - brush.y0)
      context.fillStyle = 'rgba(31, 93, 135, 0.12)'; context.fillRect(x, y, w, h)
      context.strokeStyle = '#1f5d87'; context.lineWidth = 1; context.strokeRect(x + 0.5, y + 0.5, w, h)
    }
    context.restore()
  }, [brush, color, colorScale, countAxis, data, densityMode, display, geometry, histogram, histogramMode, maxDensity, selectedBins, selectedIndexes, view.x0, view.x1, view.y0, view.y1, viewPair, viewXAxis, viewYAxis, viewport.height, viewport.width, xColumn, xDefinition, yColumn, yDefinition])

  function pointInPlot(pixelX: number, pixelY: number): boolean { return pixelX >= geometry.left && pixelX <= geometry.right && pixelY >= geometry.top && pixelY <= geometry.bottom }

  function clearSelection() { onSelectionChange([]) }

  function selectAtPixel(pixelX: number, pixelY: number) {
    if (!pointInPlot(pixelX, pixelY)) return
    if (histogramMode && histogram) {
      const xValue = unmapX(pixelX)
      const bin = binIndex(xValue, viewXAxis)
      const ids: number[] = []
      for (let index = 0; index < data.records.length; index += 1) {
        const value = xColumn.values[index]
        if (!Number.isFinite(value)) continue
        if (binIndex(value, viewXAxis) === bin) ids.push(index)
      }
      if (ids.length > 0) onSelectionChange(ids)
      else clearSelection()
      return
    }
    if (display === 'standard') {
      let bestIndex = -1
      let bestDistance = CLICK_TOLERANCE * CLICK_TOLERANCE
      for (let index = 0; index < data.records.length; index += 1) {
        const xValue = xColumn.values[index]; const yValue = yColumn.values[index]
        if (!Number.isFinite(xValue) || !Number.isFinite(yValue)) continue
        const dx = mapX(xValue) - pixelX; const dy = mapY(yValue) - pixelY
        const distance = dx * dx + dy * dy
        if (distance <= bestDistance) { bestDistance = distance; bestIndex = index }
      }
      if (bestIndex >= 0) onSelectionChange([bestIndex])
      else clearSelection()
      return
    }
    if (!viewPair) return
    const xValue = unmapX(pixelX); const yValue = unmapY(pixelY)
    const xBin = binIndex(xValue, viewPair.xAxis); const yBin = binIndex(yValue, viewPair.yAxis)
    const ids = binSessionIndexes(data, xKey, yKey, viewPair.xAxis, viewPair.yAxis, xBin, yBin)
    if (ids.length > 0) onSelectionChange(ids)
    else clearSelection()
  }

  function refreshHover(pixelX: number, pixelY: number, event: React.MouseEvent<HTMLCanvasElement>) {
    if (!pointInPlot(pixelX, pixelY)) { setHover(null); return }
    const xValue = unmapX(pixelX); const yValue = unmapY(pixelY)
    if (histogramMode && histogram) {
      const bin = binIndex(xValue, viewXAxis)
      setHover({ clientX: event.clientX, clientY: event.clientY, xValue, yValue: 0, count: histogram.counts[bin] ?? 0, selectedCount: histogram.selectedCounts[bin] ?? 0, label: 'Sessions' })
      return
    }
    if (!viewPair) { setHover({ clientX: event.clientX, clientY: event.clientY, xValue, yValue, count: null, selectedCount: null }); return }
    const xBin = binIndex(xValue, viewPair.xAxis); const yBin = binIndex(yValue, viewPair.yAxis)
    const cell = yBin * viewPair.xAxis.binCount + xBin
    setHover({ clientX: event.clientX, clientY: event.clientY, xValue, yValue, count: viewPair.counts[cell] ?? 0, selectedCount: selectedBins?.[cell] ?? 0 })
  }

  function handleMouseDown(event: React.MouseEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current; if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const pixelX = event.clientX - rect.left; const pixelY = event.clientY - rect.top
    if (!pointInPlot(pixelX, pixelY)) return
    const mode: 'pan' | 'brush' = (!histogramMode && display === 'standard' && !event.shiftKey) ? 'pan' : 'brush'
    dragRef.current = { mode, startX: pixelX, startY: pixelY, view, moved: false }
    if (mode === 'brush') setBrush({ x0: pixelX, y0: pixelY, x1: pixelX, y1: pixelY })
  }

  function handleMouseMove(event: React.MouseEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current; if (!canvas) return
    const rect = canvas.getBoundingClientRect(); const pixelX = event.clientX - rect.left; const pixelY = event.clientY - rect.top
    const drag = dragRef.current
    if (!drag) { refreshHover(pixelX, pixelY, event); return }
    const dx = pixelX - drag.startX; const dy = pixelY - drag.startY
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) drag.moved = true
    if (drag.mode === 'pan') {
      const deltaX = (dx / geometry.width) * (drag.view.x1 - drag.view.x0)
      const deltaY = histogramMode ? 0 : (dy / geometry.height) * (drag.view.y1 - drag.view.y0)
      const x = fitViewRange(drag.view.x0 - deltaX, drag.view.x1 - deltaX, activeXAxis.min, activeXAxis.max)
      const y = histogramMode
        ? { start: drag.view.y0, end: drag.view.y1 }
        : fitViewRange(drag.view.y0 + deltaY, drag.view.y1 + deltaY, activeYAxis.min, activeYAxis.max)
      setView({ x0: x.start, x1: x.end, y0: y.start, y1: y.end })
    } else {
      setBrush({ x0: drag.startX, y0: drag.startY, x1: pixelX, y1: histogramMode ? geometry.bottom : pixelY })
    }
  }

  function handleMouseUp(event: React.MouseEvent<HTMLCanvasElement>) {
    const drag = dragRef.current; dragRef.current = null
    if (!drag) return
    const canvas = canvasRef.current; if (!canvas) return
    const rect = canvas.getBoundingClientRect(); const pixelX = event.clientX - rect.left; const pixelY = event.clientY - rect.top
    if (drag.mode === 'brush') {
      if (drag.moved) {
        const x0 = clamp(unmapX(Math.min(drag.startX, pixelX)), view.x0, view.x1)
        const x1 = clamp(unmapX(Math.max(drag.startX, pixelX)), view.x0, view.x1)
        if (histogramMode) {
          const ids: number[] = []
          for (let index = 0; index < data.records.length; index += 1) {
            const value = xColumn.values[index]
            if (!Number.isFinite(value)) continue
            if (value >= x0 && value <= x1) ids.push(index)
          }
          onSelectionChange(ids)
        } else {
          const y0 = clamp(unmapY(Math.max(drag.startY, pixelY)), view.y0, view.y1)
          const y1 = clamp(unmapY(Math.min(drag.startY, pixelY)), view.y0, view.y1)
          onSelectionChange(sessionsInRegion(data, xKey, yKey, x0, x1, y0, y1))
        }
      } else {
        selectAtPixel(drag.startX, drag.startY)
      }
      setBrush(null)
    } else if (!drag.moved) {
      selectAtPixel(pixelX, pixelY)
    }
  }

  function handleWheel(event: React.WheelEvent<HTMLCanvasElement>) {
    event.preventDefault()
    const canvas = canvasRef.current; if (!canvas) return
    const rect = canvas.getBoundingClientRect(); const pixelX = event.clientX - rect.left; const pixelY = event.clientY - rect.top
    if (!pointInPlot(pixelX, pixelY)) return
    const factor = event.deltaY < 0 ? 0.82 : 1.22
    const anchorX = unmapX(pixelX)
    const baseSpanX = activeXAxis.max - activeXAxis.min
    const spanX = clamp((view.x1 - view.x0) * factor, baseSpanX / 500, baseSpanX)
    const ratioX = (anchorX - view.x0) / (view.x1 - view.x0 || 1)
    const x = fitViewRange(anchorX - ratioX * spanX, anchorX + (1 - ratioX) * spanX, activeXAxis.min, activeXAxis.max)
    if (histogramMode) {
      setView((current) => ({ ...current, x0: x.start, x1: x.end }))
      return
    }
    const anchorY = unmapY(pixelY)
    const baseSpanY = activeYAxis.max - activeYAxis.min
    const spanY = clamp((view.y1 - view.y0) * factor, baseSpanY / 500, baseSpanY)
    const ratioY = (anchorY - view.y0) / (view.y1 - view.y0 || 1)
    const y = fitViewRange(anchorY - ratioY * spanY, anchorY + (1 - ratioY) * spanY, activeYAxis.min, activeYAxis.max)
    setView({ x0: x.start, x1: x.end, y0: y.start, y1: y.end })
  }

  function resetView() { setView({ x0: activeXAxis.min, x1: activeXAxis.max, y0: histogramMode ? 0 : activeYAxis.min, y1: histogramMode ? 1 : activeYAxis.max }); setBrush(null) }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onSelectionChange([])
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onSelectionChange])

  const validCount = histogramMode ? (histogram?.valid ?? 0) : (viewPair?.valid ?? standardValidCountMemo(data, xColumn, yColumn))
  const missingNote = histogramMode
    ? `${(histogram?.missing ?? 0).toLocaleString()} missing values excluded.`
    : (viewPair
      ? `${viewPair.missingEither.toLocaleString()} excluded (missing ${xDefinition.shortLabel}: ${viewPair.missingX.toLocaleString()}, missing ${yDefinition.shortLabel}: ${viewPair.missingY.toLocaleString()})`
      : `${(data.records.length - standardValidCountMemo(data, xColumn, yColumn)).toLocaleString()} excluded for missing ${xDefinition.shortLabel}/${yDefinition.shortLabel}.`)

  return (
    <div className="pattern-focus">
      <div className="pattern-focus-toolbar">
        {allowedDisplays.length > 1 ? (
          <div className="pattern-segmented" role="group" aria-label="Focused representation">
            {allowedDisplays.map((option) => {
              const label = option === 'standard' ? 'Points' : option === 'binned' ? 'Binned' : 'Histogram'
              return <button key={option} type="button" className={display === option ? 'is-active' : ''} aria-pressed={display === option} onClick={() => onDisplayChange(option)}>{label}</button>
            })}
          </div>
        ) : <div />}
        <div className="pattern-focus-actions">
          <label className="pattern-inline-toggle"><input type="checkbox" checked={useFullRange} onChange={(event) => setUseFullRange(event.target.checked)} /><span>Full range</span></label>
          <button type="button" className="secondary-button" onClick={resetView}>Reset view</button>
          <button type="button" className="secondary-button" onClick={() => onSelectionChange([])}>Clear selection</button>
          {outcome !== null && canSwitchOutcome && onSwitchOutcome ? (
            <button type="button" className="text-button" onClick={onSwitchOutcome}>Switch to {outcome === 'finished' ? 'unfinished' : 'finished'}</button>
          ) : null}
          <span className="pattern-focus-hint">
            {histogramMode ? 'Wheel to zoom x · drag to brush range · click bar to select · Esc to clear'
              : display === 'standard' ? 'Wheel to zoom · drag to pan · Shift-drag to brush · click point to select · Esc to clear'
              : 'Wheel to zoom · drag to brush · click bin to select · Esc to clear'}
          </span>
        </div>
      </div>
      <div className="pattern-focus-canvas-wrap" ref={containerRef}>
        <canvas ref={canvasRef} className="pattern-focus-canvas" role="img"
          aria-label={`${display} view of ${histogramMode ? xDefinition.label : `${yDefinition.label} against ${xDefinition.label}`}`}
          tabIndex={0}
          onMouseDown={handleMouseDown} onMouseMove={handleMouseMove} onMouseUp={handleMouseUp}
          onMouseLeave={() => { dragRef.current = null; setBrush(null); setHover(null) }}
          onWheel={handleWheel}
          onKeyDown={(event) => { if (event.key === 'Escape') onSelectionChange([]) }}
        />
        {hover ? (
          <div className="pattern-tooltip" style={{ left: hover.clientX + 12, top: hover.clientY + 12 }}>
            <strong>{histogramMode ? xDefinition.label : `${yDefinition.shortLabel} × ${xDefinition.shortLabel}`}</strong>
            <span>{xDefinition.shortLabel}: {formatAttributeValue(xDefinition, hover.xValue)}</span>
            {!histogramMode ? <span>{yDefinition.shortLabel}: {formatAttributeValue(yDefinition, hover.yValue)}</span> : null}
            {hover.count !== null ? <span>{histogramMode ? 'Sessions' : 'Bin'}: {hover.count.toLocaleString()}{hover.selectedCount ? ` · ${hover.selectedCount.toLocaleString()} selected` : ''}</span> : null}
          </div>
        ) : null}
      </div>
      <div className="pattern-focus-footer">
        {!histogramMode ? (
          <>
            {display === 'binned' ? (
              <span className="pattern-focus-legend" aria-label="Density color legend">
                <span className="patterns-legend-swatch is-empty">empty</span><span>1</span>
                <i style={{ background: legendGradient }} />
                <span>{densityMode === 'proportion' ? `${(maxDensity * 100).toFixed(2)}%` : Math.round(maxDensity).toLocaleString()}</span>
                <strong>{densityMode === 'proportion' ? 'share of plotted sessions' : 'sessions per bin'} ({colorScale} color)</strong>
              </span>
            ) : <span className="pattern-focus-note">Points show individual sessions; dense areas may overplot.</span>}
            <span className="pattern-focus-note">{validCount.toLocaleString()} plotted of {data.records.length.toLocaleString()} in scope. {missingNote}.</span>
          </>
        ) : (
          <span className="pattern-focus-note">{validCount.toLocaleString()} plotted of {data.records.length.toLocaleString()} in scope. {missingNote} Histogram bins are aligned to attribute values.</span>
        )}
      </div>
    </div>
  )
}

function standardValidCountMemo(data: SessionAttributeData, xColumn: { values: Float64Array }, yColumn: { values: Float64Array }): number {
  let count = 0
  for (let index = 0; index < data.records.length; index += 1) {
    if (Number.isFinite(xColumn.values[index]) && Number.isFinite(yColumn.values[index])) count += 1
  }
  return count
}