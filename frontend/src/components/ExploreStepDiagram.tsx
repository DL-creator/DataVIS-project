import { useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'
import { select, zoom, zoomIdentity } from 'd3'
import type { ZoomBehavior, ZoomTransform } from 'd3'
import { orderStepColumnsByBarycenter } from '../lib/exploreGraph'
import type {
  ArticleOption,
  ExploreStepData,
  StepLinkStats,
  StepNodeStats,
} from '../types'

interface ExploreStepDiagramProps {
  data: ExploreStepData
  options: ArticleOption[]
  startId: number | null
  targetId: number | null
  primarySessionId: string | null
  focusedArticleId: number | null
  onFocusArticle: (articleId: number | null) => void
  onSelectSession: (sessionId: string) => void
  onSendSessionToCompare: (sessionId: string) => void
  onClearSelection: () => void
}

interface TooltipState {
  left: number
  top: number
  title: string
  subtitle: string
  lines: string[]
}

interface Position {
  x: number
  y: number
  width: number
  height: number
}

const COLUMN_WIDTH = 158
const ROW_HEIGHT = 58
const HEADER_HEIGHT = 46
const NODE_WIDTH = 120
const NODE_HEIGHT = 34
const DARKNESS_LEVELS = 6
const DARKNESS_MIN_OPACITY = 0.01
const DARKNESS_MAX_OPACITY = 0.5
const DARKNESS_STEP = (DARKNESS_MAX_OPACITY - DARKNESS_MIN_OPACITY) / (DARKNESS_LEVELS - 1)
const EDGE_MIN_WIDTH = 1.4
const EDGE_MAX_WIDTH = 5

function truncateLabel(label: string, maximum = 17): string {
  return label.length > maximum ? `${label.slice(0, maximum - 1)}…` : label
}

function articleLabel(options: ArticleOption[], articleId: number): string {
  return options.find((option) => option.id === articleId)?.label ?? String(articleId)
}

function ratioFor(value: number, maximum: number): number {
  if (maximum <= 1) {
    return 0
  }
  return Math.max(0, Math.min(1, (value - 1) / (maximum - 1)))
}

function edgeWidth(sessionCount: number, maximum: number): number {
  return EDGE_MIN_WIDTH + Math.sqrt(ratioFor(sessionCount, maximum)) * (EDGE_MAX_WIDTH - EDGE_MIN_WIDTH)
}

function linkPath(link: StepLinkStats, positions: Map<string, Position>): string {
  const source = positions.get(link.fromKey)
  const target = positions.get(link.toKey)
  if (!source || !target) {
    return ''
  }
  const startX = source.x + source.width
  const startY = source.y + source.height / 2
  const endX = target.x
  const endY = target.y + target.height / 2
  return `M ${startX.toFixed(1)} ${startY.toFixed(1)} L ${endX.toFixed(1)} ${endY.toFixed(1)}`
}

function fitTransform(layout: { width: number; height: number }, width: number, height: number): ZoomTransform {
  if (width <= 0 || height <= 0 || layout.width <= 0 || layout.height <= 0) {
    return zoomIdentity
  }
  const scale = Math.min(1.25, Math.max(0.05, Math.min(width / layout.width, height / layout.height) * 0.98))
  return zoomIdentity
    .translate((width - layout.width * scale) / 2, (height - layout.height * scale) / 2)
    .scale(scale)
}

function initialTransform(layout: { width: number; height: number }, width: number, height: number): ZoomTransform {
  const fitted = fitTransform(layout, width, height)
  if (fitted.k === zoomIdentity.k) {
    return fitted
  }
  const scale = Math.min(1.25, fitted.k * 1.3)
  return zoomIdentity
    .translate(width / 2 - (layout.width * scale) / 2, height / 2 - (layout.height * scale) / 2)
    .scale(scale)
}

export function ExploreStepDiagram({
  data,
  options,
  startId,
  targetId,
  primarySessionId,
  focusedArticleId,
  onFocusArticle,
  onSelectSession,
  onSendSessionToCompare,
  onClearSelection,
}: ExploreStepDiagramProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null)
  const [size, setSize] = useState({ width: 960, height: 560 })
  const [transform, setTransform] = useState<ZoomTransform>(zoomIdentity)
  const [highlightedSessionId, setHighlightedSessionId] = useState<string | null>(primarySessionId)
  const [selectedNodeKey, setSelectedNodeKey] = useState<string | null>(null)
  const [selectedLinkKey, setSelectedLinkKey] = useState<string | null>(null)
  const [isSessionListOpen, setIsSessionListOpen] = useState(false)
  const [hoveredNode, setHoveredNode] = useState<StepNodeStats | null>(null)
  const [hoveredLink, setHoveredLink] = useState<StepLinkStats | null>(null)
  const [tooltip, setTooltip] = useState<TooltipState | null>(null)

  const maxNodeSessions = Math.max(1, ...data.nodes.map((node) => node.sessionCount))
  const maxLinkSessions = Math.max(1, ...data.links.map((link) => link.sessionCount))

  const layout = useMemo(() => {
    const orderedColumns = orderStepColumnsByBarycenter(data.columns, data.links)
    const positions = new Map<string, Position>()
    orderedColumns.forEach((column, columnIndex) => {
      column.nodeKeys.forEach((key, rowIndex) => {
        positions.set(key, {
          x: 32 + columnIndex * COLUMN_WIDTH,
          y: HEADER_HEIGHT + rowIndex * ROW_HEIGHT,
          width: NODE_WIDTH,
          height: NODE_HEIGHT,
        })
      })
    })
    const maxRows = Math.max(1, ...orderedColumns.map((column) => column.nodeKeys.length))
    return {
      orderedColumns,
      positions,
      width: Math.max(960, 64 + orderedColumns.length * COLUMN_WIDTH),
      height: Math.max(320, HEADER_HEIGHT + maxRows * ROW_HEIGHT + 36),
    }
  }, [data.columns, data.links])

  const inspectedNode = useMemo(
    () => data.nodes.find((node) => node.key === selectedNodeKey) ?? null,
    [data.nodes, selectedNodeKey],
  )
  const inspectedLink = useMemo(
    () => data.links.find((link) => link.key === selectedLinkKey) ?? null,
    [data.links, selectedLinkKey],
  )
  const inspectedSessionIds = useMemo(
    () => inspectedNode?.sessionIds ?? inspectedLink?.sessionIds ?? [],
    [inspectedNode, inspectedLink],
  )
  const inspectedSessionSet = useMemo(
    () => new Set(inspectedSessionIds),
    [inspectedSessionIds],
  )

  const highlightedPath = useMemo(
    () => data.paths.find((path) => path.sessionId === highlightedSessionId) ?? null,
    [data.paths, highlightedSessionId],
  )
  const highlightedNodes = useMemo(
    () => new Set(highlightedPath?.nodeKeys ?? []),
    [highlightedPath],
  )
  const highlightedLinks = useMemo(
    () => new Set(highlightedPath?.linkKeys ?? []),
    [highlightedPath],
  )

  useEffect(() => {
    const element = containerRef.current
    if (!element) {
      return
    }
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (rect && rect.width > 0 && rect.height > 0) {
        setSize({ width: rect.width, height: rect.height })
      }
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const svg = svgRef.current
    if (!svg) {
      return
    }
    const behavior = zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.2, 4])
      .on('zoom', (event) => setTransform(event.transform))
    zoomRef.current = behavior
    select(svg).call(behavior)
    return () => {
      select(svg).on('.zoom', null)
      zoomRef.current = null
    }
  }, [])

  useEffect(() => {
    const svg = svgRef.current
    const behavior = zoomRef.current
    if (!svg || !behavior) {
      return
    }
    select(svg).call(behavior.transform, initialTransform(layout, size.width, size.height))
  }, [layout, size.width, size.height])

  useEffect(() => {
    setSelectedNodeKey(null)
    setSelectedLinkKey(null)
    setIsSessionListOpen(false)
    setHoveredNode(null)
    setHoveredLink(null)
    setTooltip(null)
  }, [data])

  useEffect(() => {
    setHighlightedSessionId(primarySessionId)
  }, [primarySessionId])

  function darknessOpacity(sessionCount: number): number {
    const ratio = ratioFor(sessionCount, maxNodeSessions)
    const level = Math.min(DARKNESS_LEVELS - 1, Math.floor(ratio * DARKNESS_LEVELS))
    return DARKNESS_MIN_OPACITY + level * DARKNESS_STEP
  }

  function clearTooltip() {
    setTooltip(null)
  }

  function showTooltip(
    event: ReactMouseEvent<SVGElement>,
    title: string,
    subtitle: string,
    lines: string[],
  ) {
    const container = containerRef.current
    if (!container) {
      return
    }
    const bounds = container.getBoundingClientRect()
    setTooltip({
      left: event.clientX - bounds.left + container.scrollLeft + 12,
      top: event.clientY - bounds.top + container.scrollTop + 12,
      title,
      subtitle,
      lines,
    })
  }

  function nodeIsActive(node: StepNodeStats): boolean {
    if (highlightedPath) {
      return highlightedNodes.has(node.key)
    }
    if (inspectedSessionSet.size > 0) {
      return node.sessionIds.some((sessionId) => inspectedSessionSet.has(sessionId))
    }
    if (hoveredLink) {
      return hoveredLink.fromKey === node.key || hoveredLink.toKey === node.key
    }
    if (hoveredNode) {
      return hoveredNode.key === node.key || hoveredNode.articleId === node.articleId
    }
    if (focusedArticleId !== null) {
      return node.articleId === focusedArticleId
    }
    return true
  }

  function linkIsActive(link: StepLinkStats): boolean {
    if (highlightedPath) {
      return highlightedLinks.has(link.key)
    }
    if (inspectedSessionSet.size > 0) {
      return link.sessionIds.some((sessionId) => inspectedSessionSet.has(sessionId))
    }
    if (hoveredLink) {
      return hoveredLink.key === link.key
    }
    if (hoveredNode) {
      return link.fromKey === hoveredNode.key || link.toKey === hoveredNode.key
    }
    if (focusedArticleId !== null) {
      return link.fromArticleId === focusedArticleId || link.toArticleId === focusedArticleId
    }
    return true
  }

  function selectSession(sessionId: string) {
    setHighlightedSessionId(sessionId)
    onSelectSession(sessionId)
  }

  function clearSelection() {
    setHoveredNode(null)
    setHoveredLink(null)
    setTooltip(null)
    setHighlightedSessionId(null)
    setSelectedNodeKey(null)
    setSelectedLinkKey(null)
    setIsSessionListOpen(false)
    onFocusArticle(null)
    onClearSelection()
  }

  function zoomBy(factor: number) {
    const svg = svgRef.current
    const behavior = zoomRef.current
    if (!svg || !behavior) {
      return
    }
    select(svg).transition().duration(180).call(behavior.scaleBy, factor)
  }

  function fitView() {
    const svg = svgRef.current
    const behavior = zoomRef.current
    if (!svg || !behavior) {
      return
    }
    select(svg).transition().duration(220).call(behavior.transform, fitTransform(layout, size.width, size.height))
  }

  function resetView() {
    const svg = svgRef.current
    const behavior = zoomRef.current
    if (!svg || !behavior) {
      return
    }
    select(svg).transition().duration(220).call(behavior.transform, initialTransform(layout, size.width, size.height))
  }

  return (
    <section className="panel graph-panel" aria-label="Step-aligned navigation diagram">
      <div className="graph-topbar">
        <div className="graph-legend" aria-label="Diagram legend">
          <div className="legend-row">
            <span><i className="legend-line legend-forward" /> Forward transition</span>
            <span><i className="legend-line legend-revisit" /> Revisit transition</span>
            <span><i className="legend-line legend-back" /> Browser back click</span>
            <span><i className="legend-line legend-highlight" /> Highlighted path</span>
          </div>
          <div className="legend-row">
            <span><i className="legend-dot legend-start" /> Start</span>
            <span><i className="legend-dot legend-target" /> Target</span>
            <span><i className="legend-dot legend-revisit-node" /> Revisit</span>
            <span><i className="legend-dot legend-back-node" /> Backtrack</span>
            <span className="legend-edge-scale" aria-label="Edge thickness by distinct sessions">
              <span className="legend-scale-title">Edge sessions</span>
              <i className="legend-edge-thin" />
              <i className="legend-edge-thick" />
              <small>{maxLinkSessions}</small>
            </span>
            <span className="legend-scale" aria-label={`Node color by distinct sessions, 1 to ${maxNodeSessions}`}>
              <span className="legend-scale-title">Sessions at node</span>
              <small>1</small>
              <i
                className="legend-gradient"
                style={{
                  background: `linear-gradient(to right, rgba(43, 108, 176, ${DARKNESS_MIN_OPACITY}), rgba(43, 108, 176, ${DARKNESS_MAX_OPACITY}))`,
                }}
              />
              <small>{maxNodeSessions}</small>
            </span>
          </div>
        </div>

        <div className="panel-heading graph-heading">
          <div className="step-diagram-toolbar" aria-label="Diagram controls">
            <button type="button" className="secondary-button" onClick={() => zoomBy(1.3)} aria-label="Zoom in">+</button>
            <button type="button" className="secondary-button" onClick={() => zoomBy(1 / 1.3)} aria-label="Zoom out">−</button>
            <button type="button" className="secondary-button" onClick={fitView}>Fit</button>
            <button type="button" className="secondary-button" onClick={resetView}>Reset</button>
            <button type="button" className="text-button" onClick={clearSelection}>Clear</button>
          </div>
        </div>
      </div>

      <div className="step-diagram-canvas" ref={containerRef}>
        <svg
          ref={svgRef}
          className="step-diagram-svg"
          width={size.width}
          height={size.height}
          viewBox={`0 0 ${size.width} ${size.height}`}
          role="img"
          aria-label="Step-aligned diagram of recorded navigation paths"
          onClick={() => {
            setHoveredNode(null)
            setHoveredLink(null)
            clearTooltip()
          }}
        >
          <defs>
            <marker id="step-arrow-forward" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="strokeWidth" markerWidth="1.2" markerHeight="1.2" orient="auto">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#65849a" />
            </marker>
            <marker id="step-arrow-revisit" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="strokeWidth" markerWidth="1.2" markerHeight="1.2" orient="auto">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#9a6b25" />
            </marker>
            <marker id="step-arrow-back" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="strokeWidth" markerWidth="1.2" markerHeight="1.2" orient="auto">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#82517d" />
            </marker>
          </defs>

          <g transform={transform.toString()}>
            {layout.orderedColumns.map((column, index) => {
              const x = 32 + index * COLUMN_WIDTH
              return (
                <g key={`column-${column.step}`}>
                  <line
                    className="step-column-line"
                    x1={x - 14}
                    x2={x - 14}
                    y1={HEADER_HEIGHT - 10}
                    y2={layout.height - 16}
                  />
                  <text className="step-column-label" x={x} y={24}>
                    Step {column.step}
                  </text>
                </g>
              )
            })}

            {data.links.map((link) => {
              const active = linkIsActive(link)
              const path = linkPath(link, layout.positions)
              if (!path) {
                return null
              }
              const width = edgeWidth(link.sessionCount, maxLinkSessions)
              return (
                <g
                  key={link.key}
                  className={`step-link is-${link.kind}${active ? '' : ' is-dim'}`}
                >
                  <path
                    className="step-link-hit"
                    d={path}
                    strokeWidth={Math.max(14, width + 10)}
                    onMouseMove={(event) => {
                      setHoveredLink(link)
                      setHoveredNode(null)
                      showTooltip(
                        event,
                        `${articleLabel(options, link.fromArticleId)} → ${articleLabel(options, link.toArticleId)}`,
                        link.kind === 'back'
                          ? 'Browser back click'
                          : link.kind === 'revisit'
                            ? 'Revisit hyperlink click'
                            : 'Forward hyperlink click',
                        [
                          `${link.sessionCount.toLocaleString()} distinct sessions`,
                          `${link.traversalCount.toLocaleString()} recorded traversals`,
                          `Steps ${link.fromStep} → ${link.toStep}`,
                        ],
                      )
                    }}
                    onMouseLeave={() => {
                      setHoveredLink(null)
                      clearTooltip()
                    }}
                    onClick={(event) => {
                      event.stopPropagation()
                      setSelectedLinkKey(link.key)
                      setSelectedNodeKey(null)
                      setIsSessionListOpen(false)
                      if (link.sessionIds[0]) {
                        selectSession(link.sessionIds[0])
                      }
                      onFocusArticle(link.toArticleId)
                    }}
                  />
                  <path
                    className="step-link-line"
                    d={path}
                    strokeWidth={width}
                    markerEnd={`url(#step-arrow-${link.kind})`}
                  />
                </g>
              )
            })}

            {data.nodes.map((node) => {
              const position = layout.positions.get(node.key)
              if (!position) {
                return null
              }
              const active = nodeIsActive(node)
              const role = node.articleId === startId ? 'S' : node.articleId === targetId ? 'T' : null
              const classes = [
                'step-node',
                node.sessionCount > 1 ? 'is-shared' : '',
                node.revisitCount > 0 ? 'has-revisit' : '',
                node.backArrivalCount > 0 ? 'has-back' : '',
                node.articleId === startId ? 'is-start' : '',
                node.articleId === targetId ? 'is-target' : '',
                focusedArticleId === node.articleId ? 'is-focused' : '',
                highlightedNodes.has(node.key) ? 'is-highlighted' : '',
                active ? '' : 'is-dim',
              ].filter(Boolean).join(' ')
              return (
                <g
                  key={node.key}
                  className={classes}
                  onClick={(event) => {
                    event.stopPropagation()
                    setSelectedNodeKey(node.key)
                    setSelectedLinkKey(null)
                    setIsSessionListOpen(false)
                    onFocusArticle(focusedArticleId === node.articleId ? null : node.articleId)
                  }}
                  onMouseMove={(event) => {
                    setHoveredNode(node)
                    setHoveredLink(null)
                    showTooltip(
                      event,
                      articleLabel(options, node.articleId),
                      `Step ${node.step}`,
                      [
                        `${node.sessionCount.toLocaleString()} distinct sessions`,
                        `${node.visitCount.toLocaleString()} visits`,
                        `${node.arrivalKinds.forward} forward, ${node.revisitCount} revisit, ${node.backArrivalCount} back arrivals`,
                      ],
                    )
                  }}
                  onMouseLeave={() => {
                    setHoveredNode(null)
                    clearTooltip()
                  }}
                >
                  <rect
                    x={position.x}
                    y={position.y}
                    width={position.width}
                    height={position.height}
                    rx={7}
                    fill={`rgba(43, 108, 176, ${darknessOpacity(node.sessionCount).toFixed(3)})`}
                  />
                  {role ? (
                    <text className="step-node-role" x={position.x + 6} y={position.y + 13}>
                      {role}
                    </text>
                  ) : null}
                  <text className="step-node-label" x={position.x + (role ? 20 : 9)} y={position.y + 22}>
                    {truncateLabel(articleLabel(options, node.articleId))}
                  </text>
                  {node.sessionCount > 1 ? (
                    <text
                      className="step-node-count"
                      x={position.x + position.width - 8}
                      y={position.y + 14}
                      textAnchor="end"
                    >
                      {node.sessionCount}
                    </text>
                  ) : null}
                </g>
              )
            })}
          </g>
        </svg>

        {tooltip ? (
          <div className="graph-tooltip" style={{ left: tooltip.left, top: tooltip.top }}>
            <strong>{tooltip.title}</strong>
            <span className="graph-tooltip-subtitle">{tooltip.subtitle}</span>
            {tooltip.lines.map((line) => <span key={line}>{line}</span>)}
          </div>
        ) : null}
      </div>

      {inspectedSessionIds.length > 0 ? (
        <div className={`step-session-inspector${isSessionListOpen ? '' : ' is-collapsed'}`}>
          <div className="step-session-inspector-heading">
            <strong>
              {inspectedNode
                ? `Sessions at ${articleLabel(options, inspectedNode.articleId)}, step ${inspectedNode.step}`
                : `Sessions on ${articleLabel(options, inspectedLink!.fromArticleId)} → ${articleLabel(options, inspectedLink!.toArticleId)}`}
            </strong>
            <span>{inspectedSessionIds.length.toLocaleString()} session IDs</span>
            <button
              type="button"
              className="text-button"
              aria-expanded={isSessionListOpen}
              aria-controls="step-session-list"
              onClick={() => setIsSessionListOpen((open) => !open)}
            >
              {isSessionListOpen ? 'Hide' : 'Show'}
            </button>
          </div>
          {isSessionListOpen ? (
            <div id="step-session-list" className="step-session-list">
              {inspectedSessionIds.map((sessionId) => (
                <div key={sessionId} className={`step-session-row${sessionId === highlightedSessionId ? ' is-selected' : ''}`}>
                  <button type="button" className="text-button" onClick={() => selectSession(sessionId)}>
                    {sessionId}
                  </button>
                  <button type="button" className="secondary-button" onClick={() => onSendSessionToCompare(sessionId)}>
                    Compare
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
