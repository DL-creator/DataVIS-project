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
  focusedPair: { x: SessionAttributeKey; y: SessionAttributeKey } | null
  densityMode: 'count' | 'proportion'
  colorScale: 'linear' | 'log'
  onSelectPair: (x: SessionAttributeKey, y: SessionAttributeKey) => void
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
  | null

const MARGIN_LEFT = 82
const MARGIN_TOP = 66
const MARGIN_RIGHT = 12
const MARGIN_BOTTOM = 14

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
  onSelectPair,
}: PatternsScatterMatrixProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [viewport, setViewport] = useState({ width: 880, height: 560 })
  const [hover, setHover] = useState<HoverState>(null)

  const color = useMemo(() => scaleSequential(interpolateBlues).domain([0, 1]), [])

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

  const histograms = useMemo(() => {
    const result = {} as Record<SessionAttributeKey, Histogram>
    for (const key of attributes) {
      result[key] = buildHistogram(data.columns[key], axes[key], selectedIndexes)
    }
    return result
  }, [attributes, axes, data, selectedIndexes])

  const pairs = useMemo(() => {
    const result = new Map<string, { pair: BinnedPair; selected: Float64Array }>()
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
        result.set(`${xKey}|${yKey}`, { pair, selected })
      }
    }
    return result
  }, [attributes, axes, data, selectedIndexes])

  const geometry = useMemo<MatrixGeometry>(() => {
    const count = Math.max(1, attributes.length)
    const availableWidth = Math.max(40, viewport.width - MARGIN_LEFT - MARGIN_RIGHT)
    const availableHeight = Math.max(40, viewport.height - MARGIN_TOP - MARGIN_BOTTOM)
    const cell = Math.max(24, Math.min(availableWidth / count, availableHeight / count))
    return {
      cell,
      startX: MARGIN_LEFT + Math.max(0, (availableWidth - cell * count) / 2),
      startY: MARGIN_TOP + Math.max(0, (availableHeight - cell * count) / 2),
    }
  }, [attributes.length, viewport.height, viewport.width])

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
    context.fillStyle = '#fbfcfd'
    context.fillRect(0, 0, viewport.width, viewport.height)

    if (attributes.length === 0) {
      return
    }

    const { cell, startX, startY } = geometry
    const size = cell

    for (let row = 0; row < attributes.length; row += 1) {
      for (let column = 0; column < attributes.length; column += 1) {
        const x = startX + column * size
        const y = startY + row * size
        if (column > row) {
          context.fillStyle = '#f3f6f8'
          context.fillRect(x, y, size, size)
          context.strokeStyle = '#e2e8ed'
          context.lineWidth = 1
          context.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1)
          continue
        }

        if (column === row) {
          const key = attributes[row]
          const histogram = histograms[key]
          const maxCount = Math.max(1, histogram.maxCount)
          const barWidth = size / Math.max(1, histogram.counts.length)
          context.fillStyle = '#f8fafb'
          context.fillRect(x, y, size, size)
          for (let index = 0; index < histogram.counts.length; index += 1) {
            const count = histogram.counts[index]
            if (count <= 0) {
              continue
            }
            const fraction = count / maxCount
            const height = Math.max(1, fraction * (size - 8))
            context.fillStyle = color(Math.max(0.16, Math.sqrt(fraction)))
            context.fillRect(
              x + index * barWidth + 0.5,
              y + size - height - 3,
              Math.max(1, barWidth - 1),
              height,
            )
          }
          const selected = histogram.selectedCounts
          for (let index = 0; index < selected.length; index += 1) {
            const count = selected[index]
            if (count <= 0) {
              continue
            }
            const fraction = count / Math.max(1, histogram.maxCount)
            const height = Math.max(2, fraction * (size - 8))
            context.fillStyle = 'rgba(199, 81, 42, 0.85)'
            context.fillRect(
              x + index * barWidth + 0.5,
              y + size - height - 3,
              Math.max(1, barWidth - 1),
              height,
            )
          }
          context.strokeStyle = '#c8d3dc'
          context.lineWidth = 1
          context.beginPath()
          context.moveTo(x, y + size - 3.5)
          context.lineTo(x + size, y + size - 3.5)
          context.stroke()
          context.strokeStyle = '#d7e0e7'
          context.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1)
          continue
        }

        const xKey = attributes[column]
        const yKey = attributes[row]
        const entry = pairs.get(`${xKey}|${yKey}`)
        if (!entry) {
          continue
        }
        const { pair, selected } = entry
        const maxValue = densityValue(pair.maxCount, pair.valid, densityMode)
        const binWidth = size / pair.xAxis.binCount
        const binHeight = size / pair.yAxis.binCount
        context.fillStyle = '#f8fafb'
        context.fillRect(x, y, size, size)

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

        const isFocused = focusedPair?.x === xKey && focusedPair?.y === yKey
        context.strokeStyle = isFocused ? '#1f5d87' : '#d7e0e7'
        context.lineWidth = isFocused ? 2.5 : 1
        context.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1)
      }
    }

    context.fillStyle = '#425564'
    context.textBaseline = 'middle'
    context.textAlign = 'center'
    for (let column = 0; column < attributes.length; column += 1) {
      const key = attributes[column]
      const label = SESSION_ATTRIBUTE_BY_KEY[key].shortLabel
      const centerX = startX + column * size + size / 2
      const topY = startY - 12
      if (size >= 78) {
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
    for (let row = 0; row < attributes.length; row += 1) {
      const key = attributes[row]
      context.fillText(
        SESSION_ATTRIBUTE_BY_KEY[key].shortLabel,
        startX - 8,
        startY + row * size + size / 2,
      )
    }

    context.textAlign = 'left'
    context.textBaseline = 'top'
    context.font = '10px sans-serif'
    context.fillStyle = '#7b8995'
    context.fillText('lower triangle: binned density · diagonal: distribution · empty upper triangle', 10, 10)
    context.fillText('Click a lower-triangle cell to enlarge that relationship.', 10, 24)
  }, [attributes, color, colorScale, densityMode, focusedPair, geometry, histograms, pairs, viewport.height, viewport.width])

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
      setHover(null)
      return
    }
    if (column === row) {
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
    const xKey = attributes[column]
    const yKey = attributes[row]
    const entry = pairs.get(`${xKey}|${yKey}`)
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
    if (!hit || hit.column >= hit.row) {
      return
    }
    onSelectPair(attributes[hit.column], attributes[hit.row])
  }

  let tooltip: { title: string; lines: string[] } | null = null
  if (hover?.kind === 'pair') {
    const definitionX = SESSION_ATTRIBUTE_BY_KEY[hover.xKey]
    const definitionY = SESSION_ATTRIBUTE_BY_KEY[hover.yKey]
    const entry = pairs.get(`${hover.xKey}|${hover.yKey}`)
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
  }

  return (
    <div className="patterns-canvas-wrap" ref={containerRef}>
      <canvas
        ref={canvasRef}
        className="patterns-matrix-canvas"
        role="img"
        aria-label="Scatterplot matrix of session attributes with binned pairwise density plots and diagonal histograms"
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
