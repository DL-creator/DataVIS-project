import { useEffect, useMemo, useRef, useState } from 'react'
import {
  drag,
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  select,
  zoom,
} from 'd3'
import type {
  SimulationLinkDatum,
  SimulationNodeDatum,
  ZoomBehavior,
} from 'd3'
import { articleLabel } from '../lib/sessionRecords'
import { DEFAULT_EXPLORE_FILTERS } from '../lib/exploreSessions'
import { buildNavigationGraph } from '../lib/navigationGraph'
import type {
  ArticleOption,
  ExploreFilters,
  GraphEdgeKind,
  GraphNodeStats,
  SessionRecord,
} from '../types'

const NODE_STROKE_WIDTH = 1.5
const BASE_NODE_RADIUS = 4
const MAX_NODE_RADIUS = 22
const BASE_EDGE_WIDTH = 0.75
const MAX_EDGE_WIDTH = 4
const VIEW_WIDTH = 960
const VIEW_HEIGHT = 640

interface OverviewPageProps {
  records: SessionRecord[]
  options: ArticleOption[]
  startId: number | null
  targetId: number | null
  filters: ExploreFilters
  onChangeFilters: (filters: ExploreFilters) => void
  onFocusArticle: (articleId: number | null) => void
  onClearSelection: () => void
}

interface SimNode extends SimulationNodeDatum {
  articleId: number
  sessionCount: number
  visitCount: number
  revisitSessionCount: number
}

interface SimLink extends SimulationLinkDatum<SimNode> {
  key: string
  kind: GraphEdgeKind
  sessionCount: number
}

function nodeRadius(sessionCount: number, domainMax: number): number {
  const ratio = Math.sqrt(sessionCount / Math.max(1, domainMax))
  return BASE_NODE_RADIUS + (MAX_NODE_RADIUS - BASE_NODE_RADIUS) * Math.min(1, Math.max(0, ratio))
}

function edgeWidth(sessionCount: number, domainMax: number): number {
  const ratio = Math.sqrt(sessionCount / Math.max(1, domainMax))
  return BASE_EDGE_WIDTH + (MAX_EDGE_WIDTH - BASE_EDGE_WIDTH) * Math.min(1, Math.max(0, ratio))
}

function nodeColor(sessionCount: number, domainMax: number): string {
  const ratio = Math.sqrt(sessionCount / Math.max(1, domainMax))
  const t = Math.min(1, Math.max(0, ratio))
  const r = Math.round(64 + 92 * t)
  const g = Math.round(128 + 64 * t)
  const b = Math.round(179 + 37 * t)
  return `rgb(${r},${g},${b})`
}

export function OverviewPage({
  records,
  options,
  startId,
  targetId,
  filters,
  onChangeFilters,
  onFocusArticle,
  onClearSelection,
}: OverviewPageProps) {
  const svgRef = useRef<SVGSVGElement | null>(null)
  const focusArticleRef = useRef(onFocusArticle)
  focusArticleRef.current = onFocusArticle
  const optionsRef = useRef(options)
  optionsRef.current = options

  const [selectedNode, setSelectedNode] = useState<number | null>(null)

  const graphData = useMemo(
    () => buildNavigationGraph(records, {
      minTransitionSessions: Math.max(1, filters.minTransitionSessions),
      maxNodes: 0,
      startId: startId ?? -1,
      targetId: targetId ?? -1,
      requiredArticleIds: [startId, targetId].filter(
        (id): id is number => id !== null && id >= 0,
      ),
    }),
    [records, filters.minTransitionSessions, startId, targetId],
  )

  const nodeDomainMax = useMemo(
    () => graphData.nodes.reduce((max, node) => Math.max(max, node.sessionCount), 1),
    [graphData],
  )
  const edgeDomainMax = useMemo(
    () => graphData.edges.reduce((max, edge) => Math.max(max, edge.sessionCount), 1),
    [graphData],
  )

  useEffect(() => {
    const svgElement = svgRef.current
    if (!svgElement) {
      return
    }

    const svg = select(svgElement)
    svg.selectAll('*').remove()

    const root = svg.append('g').attr('class', 'overview-root')

    const zoomBehavior: ZoomBehavior<SVGSVGElement, unknown> = zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.2, 4])
      .on('zoom', (event) => {
        root.attr('transform', String(event.transform))
      })
    svg.call(zoomBehavior)

    const nodes: SimNode[] = graphData.nodes.map((node) => ({
      articleId: node.articleId,
      sessionCount: node.sessionCount,
      visitCount: node.visitCount,
      revisitSessionCount: node.revisitSessionCount,
    }))
    const nodeById = new Map(nodes.map((node) => [node.articleId, node]))

    const links: SimLink[] = []
    for (const edge of graphData.edges) {
      const source = nodeById.get(edge.fromId)
      const target = nodeById.get(edge.toId)
      if (!source || !target) {
        continue
      }
      links.push({
        key: edge.key,
        kind: edge.kind,
        sessionCount: edge.sessionCount,
        source,
        target,
      })
    }

    const linkSelection = root.append('g')
      .attr('class', 'overview-links')
      .selectAll<SVGLineElement, SimLink>('line')
      .data(links)
      .join('line')
      .attr('stroke', '#9aa7b1')
      .attr('stroke-opacity', 0.45)
      .attr('stroke-width', (link) => edgeWidth(link.sessionCount, edgeDomainMax))

    const nodeSelection = root.append('g')
      .attr('class', 'overview-nodes')
      .selectAll<SVGCircleElement, SimNode>('circle')
      .data(nodes)
      .join('circle')
      .attr('r', (node) => nodeRadius(node.sessionCount, nodeDomainMax))
      .attr('fill', (node) => nodeColor(node.sessionCount, nodeDomainMax))
      .attr('stroke', '#ffffff')
      .attr('stroke-width', NODE_STROKE_WIDTH)
      .style('cursor', 'pointer')
      .style('opacity', 1)

    nodeSelection.append('title').text((node) => {
      const label = articleLabel(optionsRef.current, node.articleId)
      return `${label} — ${node.sessionCount.toLocaleString()} sessions`
    })

    nodeSelection
      .on('mouseenter', (_event, hovered) => {
        nodeSelection.style('opacity', (node) => (node.articleId === hovered.articleId ? 1 : 0.3))
        linkSelection
          .attr('stroke-opacity', (link) => (
            link.source === hovered || link.target === hovered ? 0.95 : 0.06
          ))
          .attr('stroke', (link) => (
            link.source === hovered || link.target === hovered ? '#2c3e50' : '#9aa7b1'
          ))
      })
      .on('mouseleave', () => {
        nodeSelection.style('opacity', 1)
        linkSelection.attr('stroke-opacity', 0.45).attr('stroke', '#9aa7b1')
      })
      .on('click', (_event, node) => {
        setSelectedNode(node.articleId)
        focusArticleRef.current(node.articleId)
      })

    nodeSelection.call(
      drag<SVGCircleElement, SimNode>()
        .on('start', (event, node) => {
          if (!event.active) {
            simulation.alphaTarget(0.3).restart()
          }
          node.fx = node.x
          node.fy = node.y
        })
        .on('drag', (event, node) => {
          node.fx = event.x
          node.fy = event.y
        })
        .on('end', (event, node) => {
          if (!event.active) {
            simulation.alphaTarget(0)
          }
          node.fx = null
          node.fy = null
        }),
    )

    const simulation = forceSimulation<SimNode>(nodes)
      .force('link', forceLink<SimNode, SimLink>(links).id((node) => node.articleId).distance(90))
      .force('charge', forceManyBody<SimNode>().strength(-220))
      .force('center', forceCenter(VIEW_WIDTH / 2, VIEW_HEIGHT / 2))
      .force('collide', forceCollide<SimNode>().radius((node) => (
        nodeRadius(node.sessionCount, nodeDomainMax) + 4
      )))
      .on('tick', () => {
        linkSelection
          .attr('x1', (link) => (link.source as SimNode).x ?? 0)
          .attr('y1', (link) => (link.source as SimNode).y ?? 0)
          .attr('x2', (link) => (link.target as SimNode).x ?? 0)
          .attr('y2', (link) => (link.target as SimNode).y ?? 0)
        nodeSelection
          .attr('cx', (node) => node.x ?? 0)
          .attr('cy', (node) => node.y ?? 0)
      })

    return () => {
      simulation.stop()
      svg.on('.zoom', null)
      svg.selectAll('*').remove()
    }
  }, [graphData, nodeDomainMax, edgeDomainMax])

  function describeEmptyState(): { title: string; body: string; canReset: boolean } | null {
    if (startId === null || targetId === null) {
      return {
        title: 'Choose a start and a target article',
        body: 'Pick a pair on the Explore page to see the navigation overview.',
        canReset: false,
      }
    }
    if (startId === targetId) {
      return {
        title: 'Choose two different articles',
        body: 'A navigation task needs a start and a target that differ.',
        canReset: false,
      }
    }
    if (records.length === 0) {
      return {
        title: 'No recorded sessions for this pair',
        body: 'Try another start and target combination.',
        canReset: false,
      }
    }
    if (graphData.nodes.length === 0) {
      return {
        title: 'No navigation data for this pair',
        body: 'Loosen the filters or select a different article pair.',
        canReset: true,
      }
    }
    return null
  }

  const emptyState = describeEmptyState()
  const selectedStats: GraphNodeStats | undefined = selectedNode === null
    ? undefined
    : graphData.nodes.find((node) => node.articleId === selectedNode)

  return (
    <div className="page-layout overview-layout" aria-label="Overview page">
      <section className="overview-controls">
        <div className="filter-panel">
          <label>
            <span>Minimum transition sessions</span>
            <input
              type="number"
              min={1}
              value={filters.minTransitionSessions}
              onChange={(event) => onChangeFilters({
                ...filters,
                minTransitionSessions: Math.max(1, Number(event.target.value) || 1),
              })}
            />
          </label>
          <p className="footnote">
            {graphData.nodes.length.toLocaleString()} articles · {graphData.edges.length.toLocaleString()} transitions
          </p>
        </div>
      </section>

      {emptyState ? (
        <section className="panel workspace-placeholder">
          <div className="panel-heading">
            <h2>{emptyState.title}</h2>
          </div>
          <p>{emptyState.body}</p>
          {emptyState.canReset ? (
            <button
              type="button"
              className="text-button"
              onClick={() => onChangeFilters(DEFAULT_EXPLORE_FILTERS)}
            >
              Reset filters
            </button>
          ) : null}
        </section>
      ) : (
        <section className="overview-graph">
          <div className="overview-wrapper">
            <svg
              ref={svgRef}
              className="overview-svg"
              width="100%"
              viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
              role="img"
              aria-label="Force-directed overview diagram"
              style={{ display: 'block', width: '100%', height: '70vh', background: '#fafbfc' }}
            />
            <ul className="overview-legend" aria-label="Legend">
              <li><span className="overview-legend-swatch" style={{ background: '#3498db' }} />Visit frequency</li>
              <li><span className="overview-legend-swatch" style={{ background: '#2c3e50' }} />Session count / size</li>
              <li><span className="overview-legend-swatch" style={{ background: '#9aa7b1' }} />Navigation transition</li>
            </ul>
          </div>
        </section>
      )}

      {selectedStats ? (
        <section className="overview-details panel">
          <h2>{articleLabel(options, selectedStats.articleId)}</h2>
          <p>Sessions: {selectedStats.sessionCount.toLocaleString()}</p>
          <p>Visits: {selectedStats.visitCount.toLocaleString()}</p>
          <p>Revisits: {selectedStats.revisitSessionCount.toLocaleString()}</p>
          <button type="button" className="secondary-button" onClick={onClearSelection}>
            Clear selection
          </button>
        </section>
      ) : null}
    </div>
  )
}
