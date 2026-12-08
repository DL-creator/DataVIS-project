import { useEffect, useMemo, useRef, useState } from 'react'
import { interpolateBlues, scaleSequential } from 'd3'
import {
  binBounds,
  buildBinnedPair,
  buildHistogram,
  buildSelectedBinCounts,
  densityFraction,
  densityValue,
  formatAttributeValue,
  formatAxisValue,
  SESSION_ATTRIBUTE_BY_KEY,
} from '../lib/sessionAttributes'
import type {
  AttributeAxis,
  BinnedPair,
  Histogram,
  SessionAttributeData,
  SessionAttributeKey,
} from '../lib/sessionAttributes'

interface PatternsScatterMatrixProps {
  data: SessionAttributeData
  attributes: SessionAttributeKey[]
  axes: Record<SessionAttributeKey, AttributeAxis>
  selectedIndexes: readonly number[]
  focusedPair: { x: SessionAttributeKey; y: SessionAttributeKey; display: 'standard' | 'binned' | 'histogram' } | null
  densityMode: 'count' | 'proportion'
  colorScale: 'linear' | 'log'
  size: { width: number; height: number }
  onSelectPair: (x: SessionAttributeKey, y: SessionAttributeKey, display: 'standard' | 'binned' | 'histogram', outcome: 'finished' | 'unfinished' | null) => void
  outcome: 'finished' | 'unfinished' | null
  // Largest off-diagonal cell value, so the page can label the color legend.
  onScaleChange?: (max: number) => void
  // Optional shared color maximum so several matrices can use one comparable color scale.
  sharedMax?: number
}

interface MatrixGeometry {
  cell: number
  startX: number
  startY: number
}

type HoverState =
  | {
    kind: 'pair'
    clientX: number
    clientY: number
    xKey: SessionAttributeKey
    yKey: SessionAttributeKey
    xBin: number
    yBin: number
    count: number
    selectedCount: number
  }
  | {
    kind: 'histogram'
    clientX: number
    clientY: number
    key: SessionAttributeKey
    bin: number
    count: number
    selectedCount: number
  }
  | {
    kind: 'point'
    clientX: number
    clientY: number
    xKey: SessionAttributeKey
    yKey: SessionAttributeKey
    recordIndex: number
    count: number
    selectedCount: number
  }
  | null

const MARGIN_LEFT = 136
const MARGIN_TOP = 58
const MARGIN_RIGHT = 10
const MARGIN_BOTTOM = 28

export const MATRIX_MARGIN_TOP = MARGIN_TOP
export const MATRIX_MARGIN_RIGHT = MARGIN_RIGHT

// Outer space the page must add to cell * count so cells stay square.
export const MATRIX_OUTER_WIDTH = MARGIN_LEFT + MARGIN_RIGHT
export const MATRIX_OUTER_HEIGHT = MARGIN_TOP + MARGIN_BOTTOM

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function PatternsScatterMatrix({
  data,
  attributes,
  axes,
  selectedIndexes,
  focusedPair,
  densityMode,
  colorScale,
  size,
  onSelectPair,
  outcome,
  onScaleChange,
  sharedMax,
}: PatternsScatterMatrixProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [hover, setHover] = useState<HoverState>(null)

  const color = useMemo(() => scaleSequential(interpolateBlues).domain([0, 1]), [])

  const histograms = useMemo(() => {
    const result = {} as Record<SessionAttributeKey, Histogram>
    for (const key of attributes) {
      result[key] = buildHistogram(data.columns[key], axes[key], selectedIndexes)
    }
    return result
  }, [attributes, axes, data, selectedIndexes])

  const pairs = useMemo(() => {
    const result = new Map<string, { pair: BinnedPair; selected: Float64Array }>()
    let globalMax = 0
    for (let row = 0; row < attributes.length; row += 1) {
      for (let column = 0; column < row; column += 1) {
        const xKey = attributes[column]
        const yKey = attributes[row]
        const pair = buildBinnedPair(data, xKey, yKey, axes[xKey], axes[yKey])
        const selected = buildSelectedBinCounts(
          data,
          selectedIndexes,
          xKey,
          yKey,
          axes[xKey],
          axes[yKey],
        )
        globalMax = Math.max(globalMax, densityValue(pair.maxCount, pair.valid, densityMode))
        result.set(`${xKey}|${yKey}`, { pair, selected })
      }
    }
    return { entries: result, globalMax }
  }, [attributes, axes, data, densityMode, selectedIndexes])

  useEffect(() => {
    onScaleChange?.(pairs.globalMax)
  }, [onScaleChange, pairs.globalMax])

  const geometry = useMemo<MatrixGeometry>(() => {
    const count = Math.max(1, attributes.length)
    const availableWidth = Math.max(40, size.width - MARGIN_LEFT - MARGIN_RIGHT)
    const availableHeight = Math.max(40, size.height - MARGIN_TOP - MARGIN_BOTTOM)
    const cell = Math.max(24, Math.min(availableWidth / count, availableHeight / count))
    return {
      cell,
      startX: MARGIN_LEFT,
      startY: MARGIN_TOP,
    }
  }, [attributes.length, size.height, size.width])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) {
      return
    }
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.max(1, Math.floor(size.width * dpr))
    canvas.height = Math.max(1, Math.floor(size.height * dpr))
    canvas.style.width = `${size.width}px`
    canvas.style.height = `${size.height}px`
    const context = canvas.getContext('2d')
    if (!context) {
      return
    }
    context.setTransform(dpr, 0, 0, dpr, 0, 0)
    context.clearRect(0, 0, size.width, size.height)
    context.fillStyle = '#fbfcfd'
    context.fillRect(0, 0, size.width, size.height)

    if (attributes.length === 0) {
      return
    }

    const { cell, startX, startY } = geometry
    const cellSize = cell

    for (let row = 0; row < attributes.length; row += 1) {
      for (let column = 0; column < attributes.length; column += 1) {
        const x = startX + column * cellSize
        const y = startY + row * cellSize

        if (column > row) {
          // Upper triangle: Points representation - individual navigation sessions
          renderPointsCell(
            context,
            data,
            attributes,
            axes,
            cellSize,
            x,
            y,
            column,
            row,
            colorScale,
            densityMode,
            selectedIndexes,
            color,
          )
        } else if (column === row) {
          // Main diagonal: Histograms
          renderHistogramCell(
            context,
            histograms,
            attributes[row],
            cellSize,
            x,
            y,
            color,
          )
        } else {
          // Lower triangle: Binned representation - aggregated pairwise scatterplots
          const xKey = attributes[column]
          const yKey = attributes[row]
          const entry = pairs.entries.get(`${xKey}|${yKey}`)
          if (!entry) {
            continue
          }
          const { pair, selected } = entry
          const maxValue = pairs.globalMax
          const binWidth = cellSize / pair.xAxis.binCount
          const binHeight = cellSize / pair.yAxis.binCount

          // Background
          context.fillStyle = '#f7f9fb'
          context.fillRect(x, y, cellSize, cellSize)

          // Density cells
          for (let yBin = 0; yBin < pair.yAxis.binCount; yBin += 1) {
            for (let xBin = 0; xBin < pair.xAxis.binCount; xBin += 1) {
              const count = pair.counts[yBin * pair.xAxis.binCount + xBin]
              if (count <= 0) {
                continue
              }
              const value = densityValue(count, pair.valid, densityMode)
              const fraction = densityFraction(value, maxValue, colorScale)
              if (fraction === null) {
                continue
              }
              context.fillStyle = color(Math.max(0.08, fraction))
              context.fillRect(
                x + xBin * binWidth,
                y + (pair.yAxis.binCount - 1 - yBin) * binHeight,
                Math.max(1, binWidth - 0.6),
                Math.max(1, binHeight - 0.6),
              )
            }
          }

          // Selected sessions overlay
          let maxSelected = 0
          for (const count of selected) {
            maxSelected = Math.max(maxSelected, count)
          }
          if (maxSelected > 0) {
            for (let yBin = 0; yBin < pair.yAxis.binCount; yBin += 1) {
              for (let xBin = 0; xBin < pair.xAxis.binCount; xBin += 1) {
                const count = selected[yBin * pair.xAxis.binCount + xBin]
                if (count <= 0) {
                  continue
                }
                const alpha = 0.28 + 0.55 * (count / maxSelected)
                context.fillStyle = `rgba(199, 81, 42, ${alpha.toFixed(3)})`
                context.fillRect(
                  x + xBin * binWidth,
                  y + (pair.yAxis.binCount - 1 - yBin) * binHeight,
                  Math.max(1, binWidth - 0.6),
                  Math.max(1, binHeight - 0.6),
                )
              }
            }
          }

          // Cell border - check if focused
          const cellXKey = attributes[column]
          const cellYKey = attributes[row]
          const isFocused = focusedPair?.x === cellXKey && focusedPair?.y === cellYKey
          context.strokeStyle = isFocused ? '#1f5d87' : '#d7e0e7'
          context.lineWidth = isFocused ? 2.5 : 1
          context.strokeRect(x + 0.5, y + 0.5, cellSize - 1, cellSize - 1)
        }
      }
    }

    // Axis labels (row/column headers)
    context.fillStyle = '#425564'
    context.textBaseline = 'middle'
    context.textAlign = 'center'
    for (let column = 0; column < attributes.length; column += 1) {
      const key = attributes[column]
      const label = SESSION_ATTRIBUTE_BY_KEY[key].shortLabel
      const centerX = startX + column * cellSize + cellSize / 2
      const topY = startY - 8
      if (cellSize >= 78) {
        context.font = '600 11px sans-serif'
        context.fillText(label, centerX, topY)
      } else {
        context.save()
        context.translate(centerX, topY)
        context.rotate(-Math.PI / 4)
        context.font = '600 10px sans-serif'
        context.fillText(label, 0, 0)
        context.restore()
      }
    }

    context.textAlign = 'right'
    context.font = '600 11px sans-serif'
    const labelXOffset = cellSize >= 78 ? -6 : -4
    for (let row = 0; row < attributes.length; row += 1) {
      const key = attributes[row]
      context.fillText(
        SESSION_ATTRIBUTE_BY_KEY[key].shortLabel,
        startX + labelXOffset,
        startY + row * cellSize + cellSize / 2,
      )
    }

    // Outer axes (min/max) to reduce clutter inside the matrix.
    context.fillStyle = '#6b7b89'
    context.font = '9px sans-serif'
    for (let index = 0; index < attributes.length; index += 1) {
      const key = attributes[index]
      const axis = axes[key]
      const definition = SESSION_ATTRIBUTE_BY_KEY[key]
      const x = startX + index * cellSize
      const y = startY + index * cellSize

      // X axis (bottom row)
      const bottomY = startY + attributes.length * cellSize
      context.textAlign = 'left'
      context.textBaseline = 'top'
      context.fillText(formatAxisValue(definition, axis.min), x + 2, bottomY + 4)
      context.textAlign = 'right'
      context.fillText(formatAxisValue(definition, axis.max), x + cellSize - 2, bottomY + 4)

      // Y axis (leftmost column)
      if (index > 0) {
        context.textAlign = 'right'
        context.textBaseline = 'bottom'
        context.fillText(formatAxisValue(definition, axis.min), startX - 6, y + cellSize - 2)
        context.textBaseline = 'top'
        context.fillText(formatAxisValue(definition, axis.max), startX - 6, y + 2)
      }
    }

    context.save()
    context.strokeStyle = '#c8d3dc'
    context.lineWidth = 1
    context.strokeRect(startX + 0.5, startY + 0.5, cellSize * attributes.length - 1, cellSize * attributes.length - 1)
    context.restore()
  }, [attributes, axes, color, colorScale, densityMode, focusedPair, geometry, histograms, pairs, size.height, size.width, data])

  function renderPointsCell(
    context: CanvasRenderingContext2D,
    data: SessionAttributeData,
    attributes: SessionAttributeKey[],
    axes: Record<SessionAttributeKey, AttributeAxis>,
    cellSize: number,
    x: number,
    y: number,
    column: number,
    row: number,
    colorScale: 'linear' | 'log',
    densityMode: 'count' | 'proportion',
    selectedIndexes: readonly number[],
    color: ReturnType<typeof scaleSequential>,
  ): void {
    const xKey = attributes[column]
    const yKey = attributes[row]
    const xAxis = axes[xKey]
    const yAxis = axes[yKey]

    // Draw individual session points
    for (let index = 0; index < data.records.length; index += 1) {
      const xValue = data.columns[xKey].values[index]
      const yValue = data.columns[yKey].values[index]
      if (!Number.isFinite(xValue) || !Number.isFinite(yValue)) {
        continue
      }

      // Map value to pixel position within cell
      const xRelative = clamp((xValue - xAxis.min) / (xAxis.max - xAxis.min), 0, 1)
      const yRelative = clamp((yValue - yAxis.min) / (yAxis.max - yAxis.min), 0, 1)

      const px = x + xRelative * cellSize + 0.5
      const py = y + (1 - yRelative) * cellSize + 0.5 // invert Y for canvas

      // Check if point is within this cell (should always be for valid values)
      if (px < x + 0.5 || px > x + cellSize - 0.5 || py < y + 0.5 || py > y + cellSize - 0.5) {
        continue
      }

      // Determine if selected
      const isSelected = selectedIndexes.includes(index)
      const alpha = isSelected ? 0.85 : 0.3

      context.fillStyle = `rgba(31, 93, 135, ${alpha})`
      context.beginPath()
      context.arc(px, py, 2, 0, Math.PI * 2)
      context.fill()
    }
  }

  function renderHistogramCell(
    context: CanvasRenderingContext2D,
    histograms: Record<SessionAttributeKey, Histogram>,
    key: SessionAttributeKey,
    cellSize: number,
    x: number,
    y: number,
    color: ReturnType<typeof scaleSequential>,
  ): void {
    const histogram = histograms[key]
    const maxCount = Math.max(1, histogram.maxCount)
    const barWidth = cellSize / Math.max(1, histogram.counts.length)

    // Background
    context.fillStyle = '#f8fafb'
    context.fillRect(x, y, cellSize, cellSize)

    // Histogram bars
    for (let index = 0; index < histogram.counts.length; index += 1) {
      const count = histogram.counts[index]
      if (count <= 0) {
        continue
      }
      const fraction = count / maxCount
      const height = Math.max(1, fraction * (cellSize - 8))
      context.fillStyle = color(Math.max(0.16, Math.sqrt(fraction)))
      context.fillRect(
        x + index * barWidth + 0.5,
        y + cellSize - height - 3,
        Math.max(1, barWidth - 1),
        height,
      )
    }

    // Selected sessions overlay
    const selected = histogram.selectedCounts
    for (let index = 0; index < selected.length; index += 1) {
      const count = selected[index]
      if (count <= 0) {
        continue
      }
      const fraction = count / Math.max(1, histogram.maxCount)
      const height = Math.max(2, fraction * (cellSize - 8))
      context.fillStyle = 'rgba(199, 81, 42, 0.85)'
      context.fillRect(
        x + index * barWidth + 0.5,
        y + cellSize - height - 3,
        Math.max(1, barWidth - 1),
        height,
      )
    }

    // Cell border
    context.strokeStyle = '#c8d3dc'
    context.lineWidth = 1
    context.beginPath()
    context.moveTo(x, y + cellSize - 3.5)
    context.lineTo(x + cellSize, y + cellSize - 3.5)
    context.stroke()
    context.strokeStyle = '#d7e0e7'
    context.strokeRect(x + 0.5, y + 0.5, cellSize - 1, cellSize - 1)
  }

  function resolvePointer(event: React.MouseEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current
    if (!canvas || attributes.length === 0) {
      return null
    }
    const rect = canvas.getBoundingClientRect()
    const pointX = event.clientX - rect.left
    const pointY = event.clientY - rect.top
    const { cell, startX, startY } = geometry
    const column = Math.floor((pointX - startX) / cell)
    const row = Math.floor((pointY - startY) / cell)
    if (
      column < 0 || row < 0
      || column >= attributes.length || row >= attributes.length
      || pointX < startX || pointY < startY
      || pointX > startX + attributes.length * cell
      || pointY > startY + attributes.length * cell
    ) {
      return null
    }
    return { column, row, pointX, pointY, cell, startX, startY }
  }

  function handleMouseMove(event: React.MouseEvent<HTMLCanvasElement>) {
    const hit = resolvePointer(event)
    if (!hit) {
      setHover(null)
      return
    }
    const { column, row, pointX, pointY, cell, startX, startY } = hit

    if (column > row) {
      // Upper triangle: Points hover - find nearest session point
      const xKey = attributes[column]
      const yKey = attributes[row]
      const xAxis = axes[xKey]
      const yAxis = axes[yKey]
      let bestIndex = -1
      let bestDistanceSq = Number.MAX_SAFE_INTEGER

      for (let index = 0; index < data.records.length; index += 1) {
        const xValue = data.columns[xKey].values[index]
        const yValue = data.columns[yKey].values[index]
        if (!Number.isFinite(xValue) || !Number.isFinite(yValue)) {
          continue
        }
        const xRelative = clamp((xValue - xAxis.min) / (xAxis.max - xAxis.min), 0, 1)
        const yRelative = clamp((yValue - yAxis.min) / (yAxis.max - yAxis.min), 0, 1)
      const px = startX + column * cell + xRelative * cell
      const py = startY + row * cell + (1 - yRelative) * cell
        const dx = px - pointX
        const dy = py - pointY
        const distanceSq = dx * dx + dy * dy
        if (distanceSq < bestDistanceSq) {
          bestDistanceSq = distanceSq
          bestIndex = index
        }
      }

      if (bestIndex >= 0) {
        const definitionX = SESSION_ATTRIBUTE_BY_KEY[xKey]
        const definitionY = SESSION_ATTRIBUTE_BY_KEY[yKey]
        const xRange = [
          xAxis.min + (bestDistanceSq === Number.MAX_SAFE_INTEGER ? 0 : 0), // placeholder
          xAxis.min + (bestDistanceSq === Number.MAX_SAFE_INTEGER ? 0 : 0),
        ]
        setHover({
          kind: 'point',
          clientX: event.clientX,
          clientY: event.clientY,
          xKey,
          yKey,
          recordIndex: bestIndex,
          count: 1,
          selectedCount: selectedIndexes.includes(bestIndex) ? 1 : 0,
        })
      } else {
        setHover(null)
      }
      return
    }

    if (column === row) {
      // Diagonal: Histogram hover
      const key = attributes[row]
      const histogram = histograms[key]
      const fraction = clamp((pointX - startX - column * cell) / cell, 0, 0.999)
      const bin = Math.floor(fraction * histogram.counts.length)
      setHover({
        kind: 'histogram',
        clientX: event.clientX,
        clientY: event.clientY,
        key,
        bin,
        count: histogram.counts[bin] ?? 0,
        selectedCount: histogram.selectedCounts[bin] ?? 0,
      })
      return
    }

    // Lower triangle: Binned hover
    const xKey = attributes[column]
    const yKey = attributes[row]
    const entry = pairs.entries.get(`${xKey}|${yKey}`)
    if (!entry) {
      setHover(null)
      return
    }
    const { pair } = entry
    const xFraction = clamp((pointX - startX - column * cell) / cell, 0, 0.999)
    const yFraction = clamp((pointY - startY - row * cell) / cell, 0, 0.999)
    const xBin = Math.floor(xFraction * pair.xAxis.binCount)
    const yBinDraw = Math.floor(yFraction * pair.yAxis.binCount)
    const yBin = pair.yAxis.binCount - 1 - yBinDraw
    setHover({
      kind: 'pair',
      clientX: event.clientX,
      clientY: event.clientY,
      xKey,
      yKey,
      xBin,
      yBin,
      count: pair.counts[yBin * pair.xAxis.binCount + xBin] ?? 0,
      selectedCount: entry.selected[yBin * pair.xAxis.binCount + xBin] ?? 0,
    })
  }

  function handleClick(event: React.MouseEvent<HTMLCanvasElement>) {
    const hit = resolvePointer(event)
    if (!hit) {
      return
    }
    const { column, row } = hit

    if (column > row) {
      // Upper triangle: Points - open focused scatterplot in Points mode
      onSelectPair(attributes[column], attributes[row], 'standard', outcome)
    } else if (column === row) {
      // Diagonal: Histogram - open focused histogram
      onSelectPair(attributes[row], attributes[row], 'histogram', outcome)
    } else {
      // Lower triangle: Binned - open focused scatterplot in Binned mode
      onSelectPair(attributes[column], attributes[row], 'binned', outcome)
    }
  }

  let tooltip: { title: string; lines: string[] } | null = null
  if (hover?.kind === 'pair') {
    const definitionX = SESSION_ATTRIBUTE_BY_KEY[hover.xKey]
    const definitionY = SESSION_ATTRIBUTE_BY_KEY[hover.yKey]
    const entry = pairs.entries.get(`${hover.xKey}|${hover.yKey}`)
    if (entry) {
      const xRange = binBounds(entry.pair.xAxis, hover.xBin)
      const yRange = binBounds(entry.pair.yAxis, hover.yBin)
      tooltip = {
        title: `${definitionY.shortLabel} × ${definitionX.shortLabel}`,
        lines: [
          `${definitionX.shortLabel}: ${formatAttributeValue(definitionX, xRange.lower)} – ${formatAttributeValue(definitionX, xRange.upper)}`,
          `${definitionY.shortLabel}: ${formatAttributeValue(definitionY, yRange.lower)} – ${formatAttributeValue(definitionY, yRange.upper)}`,
          `Bins: ${hover.count.toLocaleString()} sessions${hover.selectedCount > 0 ? ` · ${hover.selectedCount.toLocaleString()} selected` : ''}`,
        ],
      }
    }
  } else if (hover?.kind === 'histogram') {
    const definition = SESSION_ATTRIBUTE_BY_KEY[hover.key]
    const range = binBounds(axes[hover.key], hover.bin)
    tooltip = {
      title: `${definition.label} distribution`,
      lines: [
        `Bin: ${formatAttributeValue(definition, range.lower)} – ${formatAttributeValue(definition, range.upper)}`,
        `Sessions: ${hover.count.toLocaleString()}${hover.selectedCount > 0 ? ` · ${hover.selectedCount.toLocaleString()} selected` : ''}`,
      ],
    }
  } else if (hover?.kind === 'point') {
    const definitionX = SESSION_ATTRIBUTE_BY_KEY[hover.xKey]
    const definitionY = SESSION_ATTRIBUTE_BY_KEY[hover.yKey]
    const xAxis = axes[hover.xKey]
    const yAxis = axes[hover.yKey]
    const record = data.records[hover.recordIndex]
    const xValue = data.columns[hover.xKey].values[hover.recordIndex]
    const yValue = data.columns[hover.yKey].values[hover.recordIndex]
    const xRange = [
      xAxis?.min ?? 0,
      xAxis?.max ?? 0,
    ]
    const yRange = [
      yAxis?.min ?? 0,
      yAxis?.max ?? 0,
    ]
    tooltip = {
      title: `${definitionY.shortLabel} × ${definitionX.shortLabel}`,
      lines: [
        `${definitionX.shortLabel}: ${formatAttributeValue(definitionX, xValue)}`,
        `${definitionY.shortLabel}: ${formatAttributeValue(definitionY, yValue)}`,
        `Bins: 1 session${hover.selectedCount > 0 ? ` · ${hover.selectedCount.toLocaleString()} selected` : ''}`,
      ],
    }
  }

  return (
    <div className="patterns-canvas-wrap" style={{ width: size.width, height: size.height }}>
      <canvas
        ref={canvasRef}
        className="patterns-matrix-canvas"
        role="img"
        aria-label="Scatterplot matrix of session attributes with binned pairwise density plots, diagonal histograms, and upper-triangle points"
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHover(null)}
        onClick={handleClick}
      />
      {tooltip ? (
        <div
          className="pattern-tooltip"
          style={{ left: (hover?.clientX ?? 0) + 12, top: (hover?.clientY ?? 0) + 12 }}
        >
          <strong>{tooltip.title}</strong>
          {tooltip.lines.map((line) => <span key={line}>{line}</span>)}
        </div>
      ) : null}
    </div>
  )
}