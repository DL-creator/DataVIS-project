import { useEffect, useMemo, useRef, useState } from 'react'
import { interpolateBlues, scaleSequential } from 'd3'
import { formatMatrixValue, matrixArticleLabel, matrixCellValue, matrixColorFraction, matrixMetricLabel } from '../lib/matrixData'
import type { MatrixCell, MatrixData } from '../lib/matrixData'

interface MatrixCanvasProps {
  data: MatrixData
  articles: string[]
  selectedCellKey: string | null
  selectedArticleId: number | null
  onHover: (value: { cell: MatrixCell; x: number; y: number } | null) => void
  onSelectCell: (cell: MatrixCell) => void
  onSelectArticle: (articleId: number) => void
}

interface ViewState {
  scale: number
  offsetX: number
  offsetY: number
}

const PADDING = 2

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function MatrixCanvas({
  data,
  articles,
  selectedCellKey,
  selectedArticleId,
  onHover,
  onSelectCell,
  onSelectArticle,
}: MatrixCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [viewport, setViewport] = useState({ width: 900, height: 620 })
  const [view, setView] = useState<ViewState>({ scale: 1, offsetX: 0, offsetY: 0 })
  const dragRef = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null)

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

  const fitScale = useMemo(
    () => Math.min(
      (viewport.width - PADDING * 2) / Math.max(1, data.order.length),
      (viewport.height - PADDING * 2) / Math.max(1, data.order.length),
    ),
    [data.order.length, viewport.height, viewport.width],
  )

  useEffect(() => {
    const scale = Math.max(0.02, Math.min(40, fitScale))
    const content = data.order.length * scale
    setView({
      scale,
      offsetX: (viewport.width - content) / 2,
      offsetY: (viewport.height - content) / 2,
    })
    onHover(null)
  }, [data.orderKey, fitScale, onHover, viewport.height, viewport.width])

  const colorScale = useMemo(
    () => scaleSequential(interpolateBlues).domain([0, 1]),
    [],
  )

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

    const cellSize = view.scale
    const startX = view.offsetX
    const startY = view.offsetY
    const total = data.order.length * cellSize
    if (total <= 0) {
      return
    }

    const worldLeft = (0 - startX) / cellSize
    const worldTop = (0 - startY) / cellSize
    const worldRight = (viewport.width - startX) / cellSize
    const worldBottom = (viewport.height - startY) / cellSize
    const minRow = clamp(Math.floor(worldTop), 0, data.order.length)
    const maxRow = clamp(Math.ceil(worldBottom), 0, data.order.length)
    const minCol = clamp(Math.floor(worldLeft), 0, data.order.length)
    const maxCol = clamp(Math.ceil(worldRight), 0, data.order.length)

    if (cellSize < 1) {
      const aggregateSize = Math.max(1, Math.ceil(1 / cellSize))
      for (let row = minRow; row < maxRow; row += aggregateSize) {
        const rowEnd = Math.min(maxRow, row + aggregateSize)
        for (let col = minCol; col < maxCol; col += aggregateSize) {
          const colEnd = Math.min(maxCol, col + aggregateSize)
          let maxFraction = 0
          let count = 0
          for (let sourceIndex = row; sourceIndex < rowEnd; sourceIndex += 1) {
            const rowCells = data.cellsBySourceIndex[sourceIndex]
            for (const cell of rowCells) {
              const targetIndex = data.indexById.get(cell.target)
              if (targetIndex === undefined || targetIndex < col || targetIndex >= colEnd) {
                continue
              }
              count += 1
              const value = matrixCellValue(cell, data.config.metric, data.config.mode)
              const fraction = matrixColorFraction(value, data.maxValue, data.config.scale) ?? 0
              if (fraction > maxFraction) {
                maxFraction = fraction
              }
            }
          }
          if (count === 0) {
            continue
          }
          context.fillStyle = colorScale(maxFraction)
          const x = startX + col * cellSize
          const y = startY + row * cellSize
          const w = (colEnd - col) * cellSize
          const h = (rowEnd - row) * cellSize
          context.fillRect(x, y, Math.max(1, w), Math.max(1, h))
        }
      }
    } else {
      for (let sourceIndex = minRow; sourceIndex < maxRow; sourceIndex += 1) {
        const rowCells = data.cellsBySourceIndex[sourceIndex]
        for (const cell of rowCells) {
          const targetIndex = data.indexById.get(cell.target)
          if (targetIndex === undefined || targetIndex < minCol || targetIndex >= maxCol) {
            continue
          }
          const value = matrixCellValue(cell, data.config.metric, data.config.mode)
          const fraction = matrixColorFraction(value, data.maxValue, data.config.scale)
          if (fraction === null) {
            continue
          }
          context.fillStyle = colorScale(fraction)
          const x = startX + targetIndex * cellSize
          const y = startY + sourceIndex * cellSize
          context.fillRect(x, y, Math.max(1, cellSize - (cellSize > 3 ? 0.2 : 0)), Math.max(1, cellSize - (cellSize > 3 ? 0.2 : 0)))
        }
      }
    }

    const selectedIndex = selectedArticleId === null ? null : data.indexById.get(selectedArticleId) ?? null
    if (selectedIndex !== null) {
      context.fillStyle = 'rgba(31, 93, 135, 0.08)'
      context.fillRect(startX, startY + selectedIndex * cellSize, total, Math.max(1, cellSize))
      context.fillRect(startX + selectedIndex * cellSize, startY, Math.max(1, cellSize), total)
      context.strokeStyle = 'rgba(31, 93, 135, 0.75)'
      context.lineWidth = 1
      context.strokeRect(startX + 0.5, startY + selectedIndex * cellSize + 0.5, Math.max(0, total - 1), Math.max(0, cellSize - 1))
      context.strokeRect(startX + selectedIndex * cellSize + 0.5, startY + 0.5, Math.max(0, cellSize - 1), Math.max(0, total - 1))
    }

    if (selectedCellKey) {
      const [sourceText, targetText] = selectedCellKey.split(':')
      const sourceIndex = data.indexById.get(Number(sourceText))
      const targetIndex = data.indexById.get(Number(targetText))
      if (sourceIndex !== undefined && targetIndex !== undefined) {
        context.strokeStyle = '#c7512a'
        context.lineWidth = Math.max(1, Math.min(3, cellSize / 4))
        context.strokeRect(
          startX + targetIndex * cellSize + 0.5,
          startY + sourceIndex * cellSize + 0.5,
          Math.max(1, cellSize - 1),
          Math.max(1, cellSize - 1),
        )
      }
    }

    context.strokeStyle = '#c8d3dc'
    context.lineWidth = 1
    context.strokeRect(startX + 0.5, startY + 0.5, Math.max(0, total - 1), Math.max(0, total - 1))

    if (cellSize >= 18) {
      context.fillStyle = '#425564'
      context.font = `${Math.max(9, Math.min(12, cellSize * 0.45))}px sans-serif`
      context.textBaseline = 'middle'
      for (let index = minRow; index < maxRow; index += 1) {
        const articleId = data.order[index]
        if (articleId === undefined) continue
        const label = matrixArticleLabel(articles, articleId)
        const y = startY + index * cellSize + cellSize / 2
        context.save()
        context.beginPath()
        context.rect(0, y - cellSize / 2, Math.max(0, startX - 4), cellSize)
        context.clip()
        context.fillText(label, 4, y)
        context.restore()
      }
      context.textBaseline = 'alphabetic'
      for (let index = minCol; index < maxCol; index += 1) {
        const articleId = data.order[index]
        if (articleId === undefined) continue
        const label = matrixArticleLabel(articles, articleId)
        const x = startX + index * cellSize + cellSize / 2
        context.save()
        context.translate(x, Math.max(10, startY - 4))
        context.rotate(-Math.PI / 2.8)
        context.fillText(label, 0, 0)
        context.restore()
      }
    }
  }, [articles, colorScale, data, selectedArticleId, selectedCellKey, view, viewport.height, viewport.width])

  function pointToCell(clientX: number, clientY: number): { cell: MatrixCell | null; sourceIndex: number; targetIndex: number } | null {
    const canvas = canvasRef.current
    if (!canvas) {
      return null
    }
    const rect = canvas.getBoundingClientRect()
    const x = clientX - rect.left
    const y = clientY - rect.top
    const targetIndex = Math.floor((x - view.offsetX) / view.scale)
    const sourceIndex = Math.floor((y - view.offsetY) / view.scale)
    if (sourceIndex < 0 || targetIndex < 0 || sourceIndex >= data.order.length || targetIndex >= data.order.length) {
      return null
    }
    const sourceId = data.order[sourceIndex]
    const targetId = data.order[targetIndex]
    const cell = data.cellByKey.get(`${sourceId}:${targetId}`) ?? null
    return { cell, sourceIndex, targetIndex }
  }

  function handleMouseMove(event: React.MouseEvent<HTMLCanvasElement>) {
    if (dragRef.current) {
      const drag = dragRef.current
      setView((previous) => ({
        ...previous,
        offsetX: drag.offsetX + (event.clientX - drag.x),
        offsetY: drag.offsetY + (event.clientY - drag.y),
      }))
      onHover(null)
      return
    }
    const hit = pointToCell(event.clientX, event.clientY)
    if (!hit || !hit.cell) {
      onHover(null)
      return
    }
    onHover({ cell: hit.cell, x: event.clientX, y: event.clientY })
  }

  function handleClick(event: React.MouseEvent<HTMLCanvasElement>) {
    const hit = pointToCell(event.clientX, event.clientY)
    if (!hit) {
      return
    }
    if (hit.cell) {
      onSelectCell(hit.cell)
      return
    }
    if (hit.sourceIndex === hit.targetIndex) {
      const articleId = data.order[hit.sourceIndex]
      if (articleId !== undefined) {
        onSelectArticle(articleId)
      }
    }
  }

  function handleWheel(event: React.WheelEvent<HTMLCanvasElement>) {
    event.preventDefault()
    const canvas = canvasRef.current
    if (!canvas) {
      return
    }
    const rect = canvas.getBoundingClientRect()
    const x = event.clientX - rect.left
    const y = event.clientY - rect.top
    setView((previous) => {
      const factor = event.deltaY < 0 ? 1.12 : 0.89
      const nextScale = clamp(previous.scale * factor, 0.02, 40)
      const worldX = (x - previous.offsetX) / previous.scale
      const worldY = (y - previous.offsetY) / previous.scale
      return {
        scale: nextScale,
        offsetX: x - worldX * nextScale,
        offsetY: y - worldY * nextScale,
      }
    })
  }

  function zoomBy(factor: number) {
    setView((previous) => {
      const centerX = viewport.width / 2
      const centerY = viewport.height / 2
      const nextScale = clamp(previous.scale * factor, 0.02, 40)
      const worldX = (centerX - previous.offsetX) / previous.scale
      const worldY = (centerY - previous.offsetY) / previous.scale
      return {
        scale: nextScale,
        offsetX: centerX - worldX * nextScale,
        offsetY: centerY - worldY * nextScale,
      }
    })
  }

  function resetView() {
    const scale = Math.max(0.02, Math.min(40, fitScale))
    const content = data.order.length * scale
    setView({ scale, offsetX: (viewport.width - content) / 2, offsetY: (viewport.height - content) / 2 })
  }

  const legendValues = useMemo(() => {
    const max = data.maxValue
    if (data.config.mode === 'structural') {
      return [0, 1]
    }
    if (max <= 0) {
      return [0]
    }
    const count = 5
    return Array.from({ length: count }, (_, index) => {
      if (data.config.scale === 'log') {
        return index === 0 ? 0 : Math.expm1(Math.log1p(max) * (index / (count - 1)))
      }
      return (max * index) / (count - 1)
    })
  }, [data])

  return (
    <div className="matrix-canvas-panel">
      <div className="matrix-canvas-toolbar">
        <button type="button" className="secondary-button" onClick={() => zoomBy(1.2)}>Zoom in</button>
        <button type="button" className="secondary-button" onClick={() => zoomBy(0.83)}>Zoom out</button>
        <button type="button" className="secondary-button" onClick={resetView}>Fit to view</button>
        <span className="matrix-view-note">
          {view.scale < 1 ? 'Aggregated overview (max value per screen block).' : 'Individual article pairs.'}
          {' '}Zoom {view.scale.toFixed(2)} px/cell.
        </span>
      </div>
      <div className="matrix-canvas-wrap" ref={containerRef}>
        <canvas
          ref={canvasRef}
          className="matrix-canvas"
          role="img"
          aria-label="Adjacency matrix of article transitions"
          onMouseLeave={() => { dragRef.current = null; onHover(null) }}
          onMouseMove={handleMouseMove}
          onMouseDown={(event) => {
            dragRef.current = { x: event.clientX, y: event.clientY, offsetX: view.offsetX, offsetY: view.offsetY }
          }}
          onMouseUp={() => { dragRef.current = null }}
          onClick={handleClick}
          onWheel={handleWheel}
        />
      </div>
      <div className="matrix-legend" aria-label="Matrix color legend">
        <span className="matrix-legend-title">{matrixMetricLabel(data.config.metric, data.config.mode)} ({data.config.scale})</span>
        <div className="matrix-legend-swatches">
          <span className="matrix-legend-zero"><i />0</span>
          {legendValues.filter((value) => value > 0 || data.config.mode === 'structural').map((value, index) => {
            const fraction = data.config.mode === 'structural'
              ? (value > 0 ? 1 : 0)
              : matrixColorFraction(value, data.maxValue, data.config.scale) ?? 0
            return (
              <span key={`${value}-${index}`} className="matrix-legend-swatch">
                <i style={{ background: value <= 0 ? '#f3f5f7' : colorScale(fraction) }} />
                {formatMatrixValue(data.config.mode === 'structural' ? value : value, data.config.metric, data.config.mode)}
              </span>
            )
          })}
        </div>
      </div>
    </div>
  )
}
