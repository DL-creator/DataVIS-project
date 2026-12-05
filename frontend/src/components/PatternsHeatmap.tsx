import { useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'
import { interpolateBlues, scaleSequential } from 'd3'
import { formatPatternCellKey } from '../lib/patternHeatmap'
import type { PatternCell, PatternHeatmap, PatternValueMode } from '../lib/patternHeatmap'

interface PatternsHeatmapProps {
  heatmap: PatternHeatmap
  mode: PatternValueMode
}

interface TooltipState {
  x: number
  y: number
  cell: PatternCell
}

const DEFAULT_CELL_SIZE = 22

function formatValue(value: number, mode: PatternValueMode): string {
  return mode === 'count' ? Math.round(value).toLocaleString() : `${value.toFixed(1)}%`
}

export function PatternsHeatmap({ heatmap, mode }: PatternsHeatmapProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [cellSize, setCellSize] = useState(DEFAULT_CELL_SIZE)
  const [scroll, setScroll] = useState({ left: 0, top: 0 })
  const [viewport, setViewport] = useState({ width: 720, height: 380 })
  const [tooltip, setTooltip] = useState<TooltipState | null>(null)

  useEffect(() => {
    const element = scrollRef.current
    if (!element) {
      return
    }
    const update = () => setViewport({ width: element.clientWidth, height: element.clientHeight })
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollLeft = 0
      scrollRef.current.scrollTop = 0
    }
    setScroll({ left: 0, top: 0 })
    setTooltip(null)
  }, [heatmap.relationship, heatmap.outcome, heatmap.xValues.length, heatmap.yValues.length])

  const colorMax = mode === 'count' ? heatmap.maxCount : heatmap.maxPercentage
  const colorScale = useMemo(
    () => scaleSequential(interpolateBlues).domain([0, colorMax > 0 ? colorMax : 1]),
    [colorMax],
  )
  const legendGradient = useMemo(() => {
    const stops = Array.from({ length: 12 }, (_, index) => {
      const fraction = index / 11
      return `${colorScale(colorMax * fraction)} ${(fraction * 100).toFixed(1)}%`
    })
    return `linear-gradient(to right, ${stops.join(', ')})`
  }, [colorMax, colorScale])

  const cellsByKey = useMemo(
    () => new Map(heatmap.cells.map((cell) => [formatPatternCellKey(cell.x, cell.y), cell])),
    [heatmap.cells],
  )

  const firstX = Math.max(0, Math.floor(scroll.left / cellSize) - 1)
  const lastX = Math.min(heatmap.xValues.length, Math.ceil((scroll.left + viewport.width) / cellSize) + 1)
  const firstY = Math.max(0, Math.floor(scroll.top / cellSize) - 1)
  const lastY = Math.min(heatmap.yValues.length, Math.ceil((scroll.top + viewport.height) / cellSize) + 1)
  const columnIndexes = Array.from({ length: Math.max(0, lastX - firstX) }, (_, index) => firstX + index)
  const rowIndexes = Array.from({ length: Math.max(0, lastY - firstY) }, (_, index) => firstY + index)

  function resetView() {
    setCellSize(DEFAULT_CELL_SIZE)
    if (scrollRef.current) {
      scrollRef.current.scrollLeft = 0
      scrollRef.current.scrollTop = 0
    }
    setScroll({ left: 0, top: 0 })
    setTooltip(null)
  }

  function showTooltip(event: ReactMouseEvent<HTMLDivElement>, cell: PatternCell) {
    setTooltip({ x: event.clientX, y: event.clientY, cell })
  }

  return (
    <div className="heatmap-component">
      <div className="heatmap-toolbar">
        <span className="heatmap-zoom-label">Cell size</span>
        <button
          type="button"
          className="text-button"
          aria-label="Zoom heatmap out"
          onClick={() => setCellSize((previous) => Math.max(12, previous - 4))}
        >
          −
        </button>
        <span className="heatmap-zoom-value">{cellSize}px</span>
        <button
          type="button"
          className="text-button"
          aria-label="Zoom heatmap in"
          onClick={() => setCellSize((previous) => Math.min(48, previous + 4))}
        >
          +
        </button>
        <button type="button" className="secondary-button" onClick={resetView}>
          Reset view
        </button>
        <span className="heatmap-viewport-note">Scroll for exact values and outliers</span>
      </div>

      {heatmap.xValues.length === 0 || heatmap.yValues.length === 0 ? (
        <p className="empty-state heatmap-empty">No valid sessions for the current filters.</p>
      ) : (
        <div className="heatmap-frame">
          <div className="heatmap-corner" aria-hidden="true">
            <span>{heatmap.yLabel}</span>
          </div>
          <div className="heatmap-x-axis" aria-hidden="true">
            <div className="heatmap-x-axis-inner" style={{ transform: `translateX(${-scroll.left}px)` }}>
              {columnIndexes.map((index) => (
                <span
                  key={heatmap.xValues[index]}
                  className="heatmap-x-tick"
                  style={{ left: index * cellSize, width: cellSize }}
                >
                  {heatmap.xValues[index]}
                </span>
              ))}
            </div>
          </div>
          <div className="heatmap-y-axis" aria-hidden="true">
            <div className="heatmap-y-axis-inner" style={{ transform: `translateY(${-scroll.top}px)` }}>
              {rowIndexes.map((index) => (
                <span
                  key={heatmap.yValues[index]}
                  className="heatmap-y-tick"
                  style={{ top: index * cellSize, height: cellSize, lineHeight: `${cellSize}px` }}
                >
                  {heatmap.yValues[index]}
                </span>
              ))}
            </div>
          </div>
          <div
            className="heatmap-scroll"
            ref={scrollRef}
            onScroll={(event) => setScroll({
              left: event.currentTarget.scrollLeft,
              top: event.currentTarget.scrollTop,
            })}
            onMouseLeave={() => setTooltip(null)}
          >
            <div
              className="heatmap-canvas"
              style={{
                width: heatmap.xValues.length * cellSize,
                height: heatmap.yValues.length * cellSize,
              }}
            >
              {rowIndexes.flatMap((rowIndex) => columnIndexes.map((columnIndex) => {
                const x = heatmap.xValues[columnIndex]
                const y = heatmap.yValues[rowIndex]
                const key = formatPatternCellKey(x, y)
                const cell = cellsByKey.get(key)
                const value = cell ? (mode === 'count' ? cell.count : cell.percentage) : 0
                const classes = ['heatmap-cell']
                if (!cell) {
                  classes.push('is-zero')
                }
                return (
                  <div
                    key={key}
                    role="img"
                    className={classes.join(' ')}
                    style={{
                      left: columnIndex * cellSize,
                      top: rowIndex * cellSize,
                      width: Math.max(1, cellSize - 1),
                      height: Math.max(1, cellSize - 1),
                      background: cell ? colorScale(value) : undefined,
                    }}
                    aria-label={`${heatmap.xLabel} ${x}, ${heatmap.yLabel} ${y}: ${cell?.count ?? 0} sessions, ${cell ? cell.percentage.toFixed(2) : '0.00'} percent of row`}
                    onMouseEnter={(event) => {
                      if (cell) {
                        showTooltip(event, cell)
                      }
                    }}
                    onMouseMove={(event) => {
                      if (cell) {
                        showTooltip(event, cell)
                      }
                    }}
                  >
                    {cell && cellSize >= 34 ? formatValue(value, mode) : ''}
                  </div>
                )
              }))}
            </div>
          </div>
        </div>
      )}

      <div className="heatmap-legend" aria-label={`Sequential ${mode === 'count' ? 'session count' : 'row percentage'} legend`}>
        <span>{formatValue(0, mode)}</span>
        <div className="heatmap-legend-bar" style={{ background: legendGradient }} />
        <span>{formatValue(colorMax, mode)}</span>
        <strong>{mode === 'count' ? 'Sessions' : 'Row %'}</strong>
      </div>
      <div className="heatmap-scale-notes">
        <span>X · {heatmap.xLabel}</span>
        <span>Y · {heatmap.yLabel}</span>
        <span className="heatmap-zero-note">Hatched cells are valid zero-frequency combinations</span>
      </div>
      {tooltip ? (
        <div className="heatmap-tooltip" style={{ left: tooltip.x + 12, top: tooltip.y + 12 }}>
          <strong>
            {heatmap.xLabel}: {tooltip.cell.x}
          </strong>
          <strong>
            {heatmap.yLabel}: {tooltip.cell.y}
          </strong>
          <span>Count: {tooltip.cell.count.toLocaleString()}</span>
          <span>Row total: {tooltip.cell.rowTotal.toLocaleString()}</span>
          <span>Row share: {tooltip.cell.percentage.toFixed(2)}%</span>
        </div>
      ) : null}
    </div>
  )
}
