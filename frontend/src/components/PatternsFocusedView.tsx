import { useEffect, useMemo, useRef, useState } from 'react'
import { interpolateBlues, scaleSequential } from 'd3'
import {
  binBounds,
  binIndex,
  binSessionIndexes,
  buildBinnedPair,
  buildSelectedBinCounts,
  densityFraction,
  densityValue,
  formatAttributeValue,
  formatAxisValue,
  makeAttributeAxis,
  sessionsInRegion,
  SESSION_ATTRIBUTE_BY_KEY,
} from '../lib/sessionAttributes'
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
  selectedIndexes: readonly number[]
  display: 'standard' | 'binned' | 'histogram'
  densityMode: PatternDensityMode
  colorScale: PatternColorScale
  binCount: number
  onDisplayChange: (display: 'standard' | 'binned' | 'histogram') => void
  onSelectionChange: (indexes: number[]) => void
  outcome: 'finished' | 'unfinished' | null
  canSwitchOutcome: boolean
}

interface ViewBox {
  x0: number
  x1: number
  y0: number
  y1: number
}

interface BrushState {
  x0: number
  y0: number
  x1: number
  y1: number
}

interface DragState {
  mode: 'pan' | 'brush'
  startX: number
  startY: number
  view: ViewBox
  moved: boolean
}

interface HoverState {
  clientX: number
  clientY: number
  xValue: number
  yValue: number
  count: number | null
  selectedCount: number | null
}

const MARGIN_LEFT = 66
const MARGIN_TOP = 18
const MARGIN_RIGHT = 16
const MARGIN_BOTTOM = 46
const CLICK_TOLERANCE = 4

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function ticksFor(min: number, max: number, definition: { integer: boolean }): number[] {
  const span = max - min
  if (definition.integer && span <= 10 && span > 0) {
    return Array.from({ length: Math.round(span) + 1 }, (_, index) => min + index)
  }
  return Array.from({ length: 5 }, (_, index) => min + (span * index) / 4)
}

export function PatternsFocusedView({
  data,
  xKey,
  yKey,
  baseXAxis,
  baseYAxis,
  selectedIndexes,
  display,
  densityMode,
  colorScale,
  binCount,
  onDisplayChange,
  onSelectionChange,
  outcome,
  canSwitchOutcome,
}: PatternsFocusedViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const [viewport, setViewport] = useState({ width: 640, height: 420 })
  const [view, setView] = useState<ViewBox>({
    x0: baseXAxis.min,
    x1: baseXAxis.max,
    y0: baseYAxis.min,
    y1: baseYAxis.max,
  })
  const [brush, setBrush] = useState<BrushState | null>(null)
  const [hover, setHover] = useState<HoverState | null>(null)

  const xDefinition = SESSION_ATTRIBUTE_BY_KEY[xKey]
  const yDefinition = SESSION_ATTRIBUTE_BY_KEY[yKey]
  const xColumn = data.columns[xKey]
  const yColumn = data.columns[yKey]

  const color = useMemo(() => scaleSequential(interpolateBlues).domain([0, 1]), [])

  useEffect(() => {
    setView({
      x0: baseXAxis.min,
      x1: baseXAxis.max,
      y0: baseYAxis.min,
      y1: baseYAxis.max,
    })
    setBrush(null)
    setHover(null)
  }, [baseXAxis.min, baseXAxis.max, baseYAxis.min, baseYAxis.max, xKey, yKey, display])

  useEffect(() => {
    const element = containerRef.current
    if (!element) {
      return
    }
    const update = () => setViewport({ width: element.clientWidth, height: element.clientHeight })
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const geometry = useMemo(() => {
    const width = Math.max(80, viewport.width - MARGIN_LEFT - MARGIN_RIGHT)
    const height = Math.max(60, viewport.height - MARGIN_TOP - MARGIN_BOTTOM)
    return {
      left: MARGIN_LEFT,
      top: MARGIN_TOP,
      width,
      height,
      bottom: MARGIN_TOP + height,
      right: MARGIN_LEFT + width,
    }
  }, [viewport.height, viewport.width])

  const viewXAxis = useMemo(
    () => makeAttributeAxis(xDefinition, view.x0, view.x1, binCount),
    [binCount, view.x0, view.x1, xDefinition],
  )
  const viewYAxis = useMemo(
    () => makeAttributeAxis(yDefinition, view.y0, view.y1, binCount),
    [binCount, view.y0, view.y1, yDefinition],
  )

  const viewPair = useMemo(
    () => (display === 'standard'
      ? null
      : buildBinnedPair(data, xKey, yKey, viewXAxis, viewYAxis)),
    [data, display, viewXAxis, viewYAxis, xKey, yKey],
  )
  const selectedBins = useMemo(
    () => (viewPair
      ? buildSelectedBinCounts(data, selectedIndexes, xKey, yKey, viewXAxis, viewYAxis)
      : null),
    [data, selectedIndexes, viewPair, viewXAxis, viewYAxis, xKey, yKey],
  )
  const threshold = useMemo(() => (viewPair ? 2 : 0), [viewPair])
  const maxDensity = viewPair
    ? densityValue(viewPair.maxCount, viewPair.valid, densityMode)
    : 0

  const legendGradient = useMemo(() => {
    const stops = Array.from({ length: 12 }, (_, index) => {
      const fraction = index / 11
      return `${color(fraction)} ${(fraction * 100).toFixed(1)}%`
    })
    return `linear-gradient(to right, ${stops.join(', ')})`
  }, [color])

  function mapX(value: number): number {
    return geometry.left + ((value - view.x0) / (view.x1 - view.x0)) * geometry.width
  }

  function mapY(value: number): number {
    return geometry.bottom - ((value - view.y0) / (view.y1 - view.y0)) * geometry.height
  }

  function unmapX(pixel: number): number {
    return view.x0 + ((pixel - geometry.left) / geometry.width) * (view.x1 - view.x0)
  }

  function unmapY(pixel: number): number {
    return view.y0 + ((geometry.bottom - pixel) / geometry.height) * (view.y1 - view.y0)
  }

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) {
      return
    }
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.max(1, Math.floor(viewport.width * dpr))
    canvas.height = Math.max(1, Math.floor(viewport.height * dpr))
    canvas.style.width = `${viewport.width}px`
    canvas.style.height = `${viewport.height}px`
    const context = canvas.getContext('2d')
    if (!context) {
      return
    }
    context.setTransform(dpr, 0, 0, dpr, 0, 0)
    context.clearRect(0, 0, viewport.width, viewport.height)
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, viewport.width, viewport.height)

    const { left, top, width, height, bottom, right } = geometry

    const xTicks = ticksFor(view.x0, view.x1, xDefinition)
    const yTicks = ticksFor(view.y0, view.y1, yDefinition)

    context.strokeStyle = '#e7edf1'
    context.lineWidth = 1
    for (const tick of xTicks) {
      const x = mapX(tick)
      context.beginPath()
      context.moveTo(x, top)
      context.lineTo(x, bottom)
      context.stroke()
    }
    for (const tick of yTicks) {
      const y = mapY(tick)
      context.beginPath()
      context.moveTo(left, y)
      context.lineTo(right, y)
      context.stroke()
    }

    context.strokeStyle = '#b8c5cf'
    context.strokeRect(left + 0.5, top + 0.5, width - 1, height - 1)

    context.fillStyle = '#6b7b89'
    context.font = '11px sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'top'
    for (const tick of xTicks) {
      const x = mapX(tick)
      context.fillText(formatAxisValue(xDefinition, tick), x, bottom + 6)
    }
    context.textAlign = 'right'
    context.textBaseline = 'middle'
    for (const tick of yTicks) {
      const y = mapY(tick)
      context.fillText(formatAxisValue(yDefinition, tick), left - 7, y)
    }

    const xLabel = `${xDefinition.label} (${xDefinition.unit})`
    const yLabel = `${yDefinition.label} (${yDefinition.unit})`
    context.fillStyle = '#425564'
    context.font = '600 12px sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'top'
    context.fillText(xLabel, left + width / 2, bottom + 26)
    context.save()
    context.translate(14, top + height / 2)
    context.rotate(-Math.PI / 2)
    context.textBaseline = 'middle'
    context.fillText(yLabel, 0, 0)
    context.restore()

    if (display === 'histogram') {
      const histogramData = data.columns[xKey]
      const maxCount = Math.max(1, histogramData.values.length)
      const barWidth = Math.max(1, geometry.width / histogramData.values.length)

      for (let index = 0; index < data.records.length; index += 1) {
        const value = histogramData.values[index]
        if (!Number.isFinite(value)) {
          continue
        }
        const x = geometry.left + index * barWidth
        const y = geometry.bottom - 8
        const barHeight = 8
        context.fillStyle = 'rgba(31, 93, 135, 0.8)'
        context.fillRect(x + 0.5, y - barHeight, barWidth - 1, barHeight)
      }

      context.fillStyle = '#c8d3dc'
      context.lineWidth = 1
      context.beginPath()
      for (let index = 0; index <= histogramData.values.length; index += 1) {
        const x = geometry.left + index * barWidth
        context.moveTo(x, geometry.bottom)
        context.lineTo(x, geometry.top)
      }
      context.stroke()

      if (selectedIndexes.length > 0) {
        context.fillStyle = 'rgba(199, 81, 42, 0.85)'
        for (const index of selectedIndexes) {
          const value = histogramData.values[index]
          if (!Number.isFinite(value)) {
            continue
          }
          const x = geometry.left + index * barWidth
          const y = geometry.bottom - 8
          context.fillRect(x + 0.5, y - 8, barWidth - 1, 8)
        }
      }
    } else if (display === 'standard') {
      context.fillStyle = 'rgba(31, 93, 135, 0.2)'
      for (let index = 0; index < data.records.length; index += 1) {
        const xValue = xColumn.values[index]
        const yValue = yColumn.values[index]
        if (!Number.isFinite(xValue) || !Number.isFinite(yValue)) {
          continue
        }
        if (xValue < view.x0 || xValue > view.x1 || yValue < view.y0 || yValue > view.y1) {
          continue
        }
        const x = mapX(xValue)
        const y = mapY(yValue)
        context.fillRect(x - 1, y - 1, 2, 2)
      }
      context.fillStyle = 'rgba(199, 81, 42, 0.92)'
      for (const index of selectedIndexes) {
        const xValue = xColumn.values[index]
        const yValue = yColumn.values[index]
        if (!Number.isFinite(xValue) || !Number.isFinite(yValue)) {
          continue
        }
        if (xValue < view.x0 || xValue > view.x1 || yValue < view.y0 || yValue > view.y1) {
          continue
        }
        const x = mapX(xValue)
        const y = mapY(yValue)
        context.beginPath()
        context.arc(x, y, 2.8, 0, Math.PI * 2)
        context.fill()
      }
    } else if (viewPair) {
      const xBins = viewPair.xAxis.binCount
      const yBins = viewPair.yAxis.binCount
      const showDensity = display === 'binned'
        ? () => true
        : (count: number) => count >= threshold

      for (let yBin = 0; yBin < yBins; yBin += 1) {
        for (let xBin = 0; xBin < xBins; xBin += 1) {
          const count = viewPair.counts[yBin * xBins + xBin]
          if (count <= 0 || !showDensity(count)) {
            continue
          }
          const value = densityValue(count, viewPair.valid, densityMode)
          const fraction = densityFraction(value, maxDensity, colorScale)
          if (fraction === null) {
            continue
          }
          const xRange = binBounds(viewPair.xAxis, xBin)
          const yRange = binBounds(viewPair.yAxis, yBin)
          const x0 = mapX(xRange.lower)
          const x1 = mapX(xRange.upper)
          const y0 = mapY(yRange.upper)
          const y1 = mapY(yRange.lower)
          context.fillStyle = color(Math.max(0.08, fraction))
          context.fillRect(x0, y0, Math.max(1, x1 - x0 - 0.6), Math.max(1, y1 - y0 - 0.6))
        }
      }

      if (display === 'splatter') {
        context.fillStyle = 'rgba(31, 93, 135, 0.7)'
        for (let index = 0; index < data.records.length; index += 1) {
          const xValue = xColumn.values[index]
          const yValue = yColumn.values[index]
          if (!Number.isFinite(xValue) || !Number.isFinite(yValue)) {
            continue
          }
          if (xValue < view.x0 || xValue > view.x1 || yValue < view.y0 || yValue > view.y1) {
            continue
          }
          const x = binIndex(xValue, viewPair.xAxis)
          const y = binIndex(yValue, viewPair.yAxis)
          if (viewPair.counts[y * xBins + x] >= threshold) {
            continue
          }
          const px = mapX(xValue)
          const py = mapY(yValue)
          context.beginPath()
          context.arc(px, py, 1.9, 0, Math.PI * 2)
          context.fill()
        }
      }

      if (selectedBins) {
        let maxSelected = 0
        for (const count of selectedBins) {
          maxSelected = Math.max(maxSelected, count)
        }
        if (maxSelected > 0) {
          for (let yBin = 0; yBin < yBins; yBin += 1) {
            for (let xBin = 0; xBin < xBins; xBin += 1) {
              const count = selectedBins[yBin * xBins + xBin]
              if (count <= 0) {
                continue
              }
              const xRange = binBounds(viewPair.xAxis, xBin)
              const yRange = binBounds(viewPair.yAxis, yBin)
              const x0 = mapX(xRange.lower)
              const x1 = mapX(xRange.upper)
              const y0 = mapY(yRange.upper)
              const y1 = mapY(yRange.lower)
              const alpha = 0.3 + 0.55 * (count / maxSelected)
              context.fillStyle = `rgba(199, 81, 42, ${alpha.toFixed(3)})`
              context.fillRect(x0, y0, Math.max(1, x1 - x0 - 0.6), Math.max(1, y1 - y0 - 0.6))
            }
          }
        }
      }
    }

    if (brush) {
      const x = Math.min(brush.x0, brush.x1)
      const y = Math.min(brush.y0, brush.y1)
      const w = Math.abs(brush.x1 - brush.x0)
      const h = Math.abs(brush.y1 - brush.y0)
      context.fillStyle = 'rgba(31, 93, 135, 0.12)'
      context.fillRect(x, y, w, h)
      context.strokeStyle = '#1f5d87'
      context.lineWidth = 1
      context.strokeRect(x + 0.5, y + 0.5, w, h)
    }
  }, [
    brush,
    color,
    colorScale,
    data,
    densityMode,
    display,
    geometry,
    maxDensity,
    selectedBins,
    selectedIndexes,
    threshold,
    view,
    viewport.height,
    viewport.width,
    viewPair,
    xColumn,
    xDefinition,
    yColumn,
    yDefinition,
  ])

  function pointInPlot(pixelX: number, pixelY: number): boolean {
    return pixelX >= geometry.left && pixelX <= geometry.right
      && pixelY >= geometry.top && pixelY <= geometry.bottom
  }

  function selectAtPixel(pixelX: number, pixelY: number) {
    if (!pointInPlot(pixelX, pixelY)) {
      return
    }
    if (display === 'standard') {
      let bestIndex = -1
      let bestDistance = CLICK_TOLERANCE * CLICK_TOLERANCE
      for (let index = 0; index < data.records.length; index += 1) {
        const xValue = xColumn.values[index]
        const yValue = yColumn.values[index]
        if (!Number.isFinite(xValue) || !Number.isFinite(yValue)) {
          continue
        }
        const dx = mapX(xValue) - pixelX
        const dy = mapY(yValue) - pixelY
        const distance = dx * dx + dy * dy
        if (distance <= bestDistance) {
          bestDistance = distance
          bestIndex = index
        }
      }
      if (bestIndex >= 0) {
        onSelectionChange([bestIndex])
      }
      return
    }
    if (!viewPair) {
      return
    }
    const xValue = unmapX(pixelX)
    const yValue = unmapY(pixelY)
    const xBin = binIndex(xValue, viewPair.xAxis)
    const yBin = binIndex(yValue, viewPair.yAxis)
    onSelectionChange(binSessionIndexes(data, xKey, yKey, viewPair.xAxis, viewPair.yAxis, xBin, yBin))
  }

  function refreshHover(pixelX: number, pixelY: number, event: React.MouseEvent<HTMLCanvasElement>) {
    if (!pointInPlot(pixelX, pixelY)) {
      setHover(null)
      return
    }
    const xValue = unmapX(pixelX)
    const yValue = unmapY(pixelY)
    if (!viewPair) {
      setHover({
        clientX: event.clientX,
        clientY: event.clientY,
        xValue,
        yValue,
        count: null,
        selectedCount: null,
      })
      return
    }
    const xBin = binIndex(xValue, viewPair.xAxis)
    const yBin = binIndex(yValue, viewPair.yAxis)
    const cell = yBin * viewPair.xAxis.binCount + xBin
    setHover({
      clientX: event.clientX,
      clientY: event.clientY,
      xValue,
      yValue,
      count: viewPair.counts[cell] ?? 0,
      selectedCount: selectedBins?.[cell] ?? 0,
    })
  }

  function handleMouseDown(event: React.MouseEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current
    if (!canvas) {
      return
    }
    const rect = canvas.getBoundingClientRect()
    const pixelX = event.clientX - rect.left
    const pixelY = event.clientY - rect.top
    if (!pointInPlot(pixelX, pixelY)) {
      return
    }
    const mode: 'pan' | 'brush' = display === 'standard' && !event.shiftKey ? 'pan' : 'brush'
    dragRef.current = {
      mode,
      startX: pixelX,
      startY: pixelY,
      view,
      moved: false,
    }
    if (mode === 'brush') {
      setBrush({ x0: pixelX, y0: pixelY, x1: pixelX, y1: pixelY })
    }
  }

  function handleMouseMove(event: React.MouseEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current
    if (!canvas) {
      return
    }
    const rect = canvas.getBoundingClientRect()
    const pixelX = event.clientX - rect.left
    const pixelY = event.clientY - rect.top
    const drag = dragRef.current
    if (!drag) {
      refreshHover(pixelX, pixelY, event)
      return
    }
    const dx = pixelX - drag.startX
    const dy = pixelY - drag.startY
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
      drag.moved = true
    }
    if (drag.mode === 'pan') {
      const deltaX = (dx / geometry.width) * (drag.view.x1 - drag.view.x0)
      const deltaY = (dy / geometry.height) * (drag.view.y1 - drag.view.y0)
      setView({
        x0: drag.view.x0 - deltaX,
        x1: drag.view.x1 - deltaX,
        y0: drag.view.y0 + deltaY,
        y1: drag.view.y1 + deltaY,
      })
    } else {
      setBrush({ x0: drag.startX, y0: drag.startY, x1: pixelX, y1: pixelY })
    }
  }

  function handleMouseUp(event: React.MouseEvent<HTMLCanvasElement>) {
    const drag = dragRef.current
    dragRef.current = null
    if (!drag) {
      return
    }
    const canvas = canvasRef.current
    if (!canvas) {
      return
    }
    const rect = canvas.getBoundingClientRect()
    const pixelX = event.clientX - rect.left
    const pixelY = event.clientY - rect.top
    if (drag.mode === 'brush') {
      if (drag.moved) {
        const x0 = clamp(unmapX(Math.min(drag.startX, pixelX)), view.x0, view.x1)
        const x1 = clamp(unmapX(Math.max(drag.startX, pixelX)), view.x0, view.x1)
        const y0 = clamp(unmapY(Math.max(drag.startY, pixelY)), view.y0, view.y1)
        const y1 = clamp(unmapY(Math.min(drag.startY, pixelY)), view.y0, view.y1)
        onSelectionChange(sessionsInRegion(data, xKey, yKey, x0, x1, y0, y1))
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
    const canvas = canvasRef.current
    if (!canvas) {
      return
    }
    const rect = canvas.getBoundingClientRect()
    const pixelX = event.clientX - rect.left
    const pixelY = event.clientY - rect.top
    if (!pointInPlot(pixelX, pixelY)) {
      return
    }
    const anchorX = unmapX(pixelX)
    const anchorY = unmapY(pixelY)
    const factor = event.deltaY < 0 ? 0.82 : 1.22
    const baseSpanX = baseXAxis.max - baseXAxis.min
    const baseSpanY = baseYAxis.max - baseYAxis.min
    const spanX = clamp((view.x1 - view.x0) * factor, baseSpanX / 500, baseSpanX * 1.2)
    const spanY = clamp((view.y1 - view.y0) * factor, baseSpanY / 500, baseSpanY * 1.2)
    const ratioX = (anchorX - view.x0) / (view.x1 - view.x0)
    const ratioY = (anchorY - view.y0) / (view.y1 - view.y0)
    setView({
      x0: anchorX - ratioX * spanX,
      x1: anchorX + (1 - ratioX) * spanX,
      y0: anchorY - ratioY * spanY,
      y1: anchorY + (1 - ratioY) * spanY,
    })
  }

  function resetView() {
    setView({
      x0: baseXAxis.min,
      x1: baseXAxis.max,
      y0: baseYAxis.min,
      y1: baseYAxis.max,
    })
    setBrush(null)
  }

  const validCount = viewPair?.valid ?? xColumn.values.length
  const missingNote = viewPair
    ? `${viewPair.missingEither.toLocaleString()} excluded (missing ${xDefinition.shortLabel}: ${viewPair.missingX.toLocaleString()}, missing ${yDefinition.shortLabel}: ${viewPair.missingY.toLocaleString()})`
    : ''

  const standardValidCount = useMemo(() => {
    let count = 0
    for (let index = 0; index < data.records.length; index += 1) {
      if (Number.isFinite(xColumn.values[index]) && Number.isFinite(yColumn.values[index])) {
        count += 1
      }
    }
    return count
  }, [data.records.length, xColumn, yColumn])
  const standardMissingCount = data.records.length - standardValidCount

  const histogramValidCount = useMemo(() => {
    let count = 0
    for (let index = 0; index < data.records.length; index += 1) {
      if (Number.isFinite(data.columns[xKey].values[index])) {
        count += 1
      }
    }
    return count
  }, [data.records.length, xKey])

  const histogramMissingCount = data.records.length - histogramValidCount

  return (
    <div className="pattern-focus">
      <div className="pattern-focus-toolbar">
        <div className="pattern-segmented" role="group" aria-label="Focused representation">
          {(['standard', 'binned', 'histogram'] as ('standard' | 'binned' | 'histogram')[]).map((option) => {
            const isActive = display === option
            const label = option === 'standard' ? 'Points' : option === 'binned' ? 'Binned' : 'Histogram'
            return (
              <button
                key={option}
                type="button"
                className={isActive ? 'is-active' : ''}
                aria-pressed={isActive}
                onClick={() => onDisplayChange(option)}
              >
                {label}
              </button>
            )
          })}
        </div>
        <div className="pattern-focus-actions">
          <button type="button" className="secondary-button" onClick={resetView}>Reset view</button>
          {outcome !== null && canSwitchOutcome && (
            <button
              type="button"
              className="text-button"
              onClick={() => {
                const newOutcome = outcome === 'finished' ? 'unfinished' : 'finished'
                onDisplayChange(newOutcome === 'finished' ? 'standard' : 'histogram')
              }}
            >
              Switch outcome
            </button>
          )}
          <span className="pattern-focus-hint">
            {display === 'standard'
              ? 'Wheel to zoom · drag to pan · shift-drag or click to select'
              : display === 'binned'
                ? 'Wheel to zoom · drag to select a region · click a bin'
                : 'Click bars to inspect distribution'})
          </span>
        </div>
      </div>

      <div className="pattern-focus-canvas-wrap" ref={containerRef}>
        <canvas
          ref={canvasRef}
          className="pattern-focus-canvas"
          role="img"
          aria-label={`${display} view of ${yDefinition.label} against ${xDefinition.label}`}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={() => {
            dragRef.current = null
            setBrush(null)
            setHover(null)
          }}
          onWheel={handleWheel}
        />
        {hover ? (
          <div className="pattern-tooltip" style={{ left: hover.clientX + 12, top: hover.clientY + 12 }}>
            <strong>{yDefinition.shortLabel} × {xDefinition.shortLabel}</strong>
            <span>{xDefinition.shortLabel}: {formatAttributeValue(xDefinition, hover.xValue)}</span>
            <span>{yDefinition.shortLabel}: {formatAttributeValue(yDefinition, hover.yValue)}</span>
            {hover.count !== null ? (
              <span>
                Bin: {hover.count.toLocaleString()} sessions
                {hover.selectedCount ? ` · ${hover.selectedCount.toLocaleString()} selected` : ''}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="pattern-focus-footer">
        {display === 'standard' ? (
          <span className="pattern-focus-note">
            {standardValidCount.toLocaleString()} plotted of {data.records.length.toLocaleString()} in scope
            {standardMissingCount > 0
              ? `; ${standardMissingCount.toLocaleString()} excluded for missing ${xDefinition.shortLabel}/${yDefinition.shortLabel}.`
              : '.'}
            {' '}Points can overplot; zoom to inspect dense areas.
          </span>
        ) : display === 'binned' ? (
          <>
            <span className="pattern-focus-legend" aria-label="Density color legend">
              <span className="patterns-legend-swatch is-empty">empty</span>
              <span>1</span>
              <i style={{ background: legendGradient }} />
              <span>{densityMode === 'proportion' ? `${(maxDensity * 100).toFixed(2)}%` : Math.round(maxDensity).toLocaleString()}</span>
              <strong>{densityMode === 'proportion' ? 'share of plotted sessions' : 'sessions per bin'} ({colorScale} color)</strong>
            </span>
            <span className="pattern-focus-note">
              {display === 'splatter'
                ? `Dense bins (>= ${threshold.toLocaleString()} sessions) aggregated; sparse bins show individual points. `
                : ''}
              {validCount.toLocaleString()} plotted of {data.records.length.toLocaleString()} in scope. {missingNote}.
            </span>
          </>
        ) : display === 'histogram' ? (
          <span className="pattern-focus-note">
            {histogramValidCount.toLocaleString()} plotted of {data.records.length.toLocaleString()} in scope
            {histogramMissingCount > 0
              ? `; ${histogramMissingCount.toLocaleString()} excluded for missing ${xDefinition.shortLabel}.`
              : '.'}
            {' '}Bars show distribution of ${xDefinition.shortLabel}.
          </span>
        ) : null}
      </div>
    </div>
  )
}
