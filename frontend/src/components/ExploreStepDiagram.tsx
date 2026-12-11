import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from 'react'
import { select, zoom, zoomIdentity } from 'd3'
import type { ZoomBehavior, ZoomTransform } from 'd3'
import { formatArticleIdentifier } from '../lib/articlePairs'
import { canvasFont } from '../lib/chartTheme'
import { orderStepColumnsByBarycenter, stepNodeKey } from '../lib/navigationGraph'
import { ExploreNodeInspector } from './ExploreNodeInspector'
import { ExploreSessionInspector } from './ExploreSessionInspector'
import {
  distancesToTarget,
  navigationOpportunityMetrics,
  occurrenceRoute,
  type LinkGraph,
  type ShortestPathSubgraph,
} from '../lib/shortestPath'
import {
  centeredTransform,
  fitTransform,
  minimapGeometry,
  minimapPointToWorld,
  panTransform,
  readableInitialTransform,
  viewportRectInMinimap,
} from '../lib/navigationViewport'
import { articleLabel, parseArticleIds } from '../lib/sessionRecords'
import {
  COMPLETION_RATE_DOMAIN,
  DEFAULT_NODE_COLOR_PALETTE,
  edgeLegendSamples,
  edgeWidth,
  NODE_COLOR_MODE_OPTIONS,
  NODE_COLOR_PALETTE_OPTIONS,
  NODE_MISSING_COLOR,
  nodeColorFromFraction,
  nodeColorFraction,
  nodeColorLegend,
  readStoredNodeColorPalette,
  readableNodeLabelColors,
  storeNodeColorPalette,
} from '../lib/visualEncoding'
import type { NodeColorMode, NodeColorPalette } from '../lib/visualEncoding'
import type {
  ArticleOption,
  NavigationStepData,
  SessionRecord,
  SessionStatus,
  StepLinkStats,
  StepNodeStats,
} from '../types'

export interface SelectedOccurrence {
  key: string
  step: number
  articleId: number
}

interface ExploreStepDiagramProps {
  data: NavigationStepData
  options: ArticleOption[]
  records: SessionRecord[]
  startId: number | null
  targetId: number | null
  primarySessionId: string | null
  focusedArticleId: number | null
  statusFilter: SessionStatus[]
  outDegreeDomainMax: number
  minTransitionSessions: number
  onChangeMinTransitionSessions: (value: number) => void
  articleIdentifiers: string[]
  articleOutLinks: Array<string[] | null>
  articleCategories: Array<string[] | null>
  articleTextWordCount: Array<number | null>
  linkGraph: LinkGraph
  shortestSubgraph: ShortestPathSubgraph
  selectedOccurrences: SelectedOccurrence[]
  onChangeSelectedOccurrences: (occurrences: SelectedOccurrence[]) => void
  inspectedRouteSessionId: string | null
  onInspectRoute: (sessionId: string | null) => void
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

interface ShortestOverlayNode {
  key: string
  articleId: number
  step: number
  position: Position
  theoretical: boolean
}

interface ShortestOverlayEdge {
  from: ShortestOverlayNode
  to: ShortestOverlayNode
  observed: boolean
}

interface ShortestOverlay {
  nodes: ShortestOverlayNode[]
  edges: ShortestOverlayEdge[]
}

const COLUMN_WIDTH = 172
const ROW_HEIGHT = 40
const HEADER_HEIGHT = 40
const NODE_WIDTH = 134
const NODE_HEIGHT = 26
const MINIMAP_WIDTH = 480
const MINIMAP_HEIGHT = 220
const MIN_PANEL_HEIGHT = 480
const ROUTE_COLOR = '#0b7f86'

// Keep in sync with .step-node-label / .graph-node-label in styles.css (12px, weight 600).
const LABEL_FONT = canvasFont(12, 600)
const LABEL_WIDTH_SAFETY = 0.94
const NODE_PAD = 7
const ROLE_ICON_SIZE = 12
const COUNT_CHAR_WIDTH = 6.4
const BADGE_STEP = 9

let measureContext: CanvasRenderingContext2D | null | undefined
const labelCache = new Map<string, string>()

function textWidth(text: string): number {
  if (measureContext === undefined) {
    measureContext = typeof document === 'undefined'
      ? null
      : document.createElement('canvas').getContext('2d')
    if (measureContext) {
      measureContext.font = LABEL_FONT
    }
  }
  return measureContext ? measureContext.measureText(text).width : text.length * 6.4
}

/** Truncate to the pixel width actually available, not to a fixed character count. */
function fitLabel(text: string, maxWidth: number): string {
  const limit = maxWidth * LABEL_WIDTH_SAFETY
  const cacheKey = `${limit.toFixed(0)}|${text}`
  const cached = labelCache.get(cacheKey)
  if (cached !== undefined) {
    return cached
  }
  let result = text
  if (textWidth(text) > limit) {
    let low = 0
    let high = text.length
    while (low < high) {
      const mid = Math.ceil((low + high) / 2)
      if (textWidth(`${text.slice(0, mid).trimEnd()}…`) <= limit) {
        low = mid
      } else {
        high = mid - 1
      }
    }
    result = low > 0 ? `${text.slice(0, low).trimEnd()}…` : '…'
  }
  labelCache.set(cacheKey, result)
  return result
}

type NodeRole = 'start' | 'target'

/** Start = play mark, target = bullseye. Drawn around (0, 0). */
function RoleGlyph({ role }: { role: NodeRole }) {
  return role === 'start' ? (
    <>
      <circle r={5.6} fill="#2a7f62" stroke="#ffffff" strokeWidth={1} />
      <path d="M -1.7 -2.8 L 2.9 0 L -1.7 2.8 z" fill="#ffffff" />
    </>
  ) : (
    <>
      <circle r={5.6} fill="#ffffff" stroke="#a4431f" strokeWidth={1.5} />
      <circle r={2.4} fill="#a4431f" />
    </>
  )
}

function LegendRoleIcon({ role }: { role: NodeRole }) {
  return (
    <svg className="legend-role-icon" width={30} height={16} viewBox="0 0 30 16" aria-hidden="true">
      <rect x={1} y={1} width={28} height={14} rx={4} fill="#ffffff" stroke="#4a6b82" strokeWidth={1.4} />
      <g transform="translate(9 8)"><RoleGlyph role={role} /></g>
    </svg>
  )
}

function linkPath(link: StepLinkStats, positions: Map<string, Position>, offset = 0): string {
  const source = positions.get(link.fromKey)
  const target = positions.get(link.toKey)
  if (!source || !target) {
    return ''
  }
  let startX = source.x + source.width
  let startY = source.y + source.height / 2
  let endX = target.x
  let endY = target.y + target.height / 2
  if (offset !== 0) {
    const dx = endX - startX
    const dy = endY - startY
    const length = Math.hypot(dx, dy) || 1
    const nx = (-dy / length) * offset
    const ny = (dx / length) * offset
    startX += nx
    startY += ny
    endX += nx
    endY += ny
  }
  return `M ${startX.toFixed(1)} ${startY.toFixed(1)} L ${endX.toFixed(1)} ${endY.toFixed(1)}`
}

function currentZoomTransform(
  svg: SVGSVGElement,
  fallback: ZoomTransform,
): ZoomTransform {
  return (select(svg).property('__zoom') as ZoomTransform | undefined) ?? fallback
}

function formatFilteredSessionShare(sessionCount: number, totalSessions: number): string {
  const percentage = totalSessions > 0 ? (sessionCount / totalSessions) * 100 : 0
  return `${percentage.toFixed(1)}% of filtered sessions`
}

function completionFilterNotice(statusFilter: SessionStatus[]): string | null {
  if (statusFilter.length !== 1) {
    return null
  }
  return statusFilter[0] === 'finished'
    ? 'Status filter keeps finished sessions only, so completion is always 100%.'
    : 'Status filter keeps unfinished sessions only, so completion is always 0%.'
}

export function ExploreStepDiagram({
  data,
  options,
  records,
  startId,
  targetId,
  primarySessionId,
  focusedArticleId,
  statusFilter,
  outDegreeDomainMax,
  minTransitionSessions,
  onChangeMinTransitionSessions,
  articleIdentifiers,
  articleOutLinks,
  articleCategories,
  articleTextWordCount,
  linkGraph,
  shortestSubgraph,
  selectedOccurrences,
  onChangeSelectedOccurrences,
  inspectedRouteSessionId,
  onInspectRoute,
  onFocusArticle,
  onSelectSession,
  onSendSessionToCompare,
  onClearSelection,
}: ExploreStepDiagramProps) {
  const panelRef = useRef<HTMLElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null)
  const userNavigatedRef = useRef(false)
  const pairRef = useRef<string | null>(null)
  const minimapDraggingRef = useRef(false)
  const [size, setSize] = useState({ width: 960, height: 560 })
  const [panelHeight, setPanelHeight] = useState<number | null>(null)
  const [transform, setTransform] = useState<ZoomTransform>(zoomIdentity)
  const [highlightedSessionId, setHighlightedSessionId] = useState<string | null>(primarySessionId)
  const [hoveredNode, setHoveredNode] = useState<StepNodeStats | null>(null)
  const [hoveredLink, setHoveredLink] = useState<StepLinkStats | null>(null)
  const [tooltip, setTooltip] = useState<TooltipState | null>(null)
  const [showMinimap, setShowMinimap] = useState(true)
  const [showShortestRoutes, setShowShortestRoutes] = useState(false)
  const [showShortestRouteFromHere, setShowShortestRouteFromHere] = useState(false)
  const [showFinalNodesOnly, setShowFinalNodesOnly] = useState(false)
  const [panelHoveredDestinationId, setPanelHoveredDestinationId] = useState<string | null>(null)
  const [colorMode, setColorMode] = useState<NodeColorMode>('frequency')
  const [colorPalette, setColorPalette] = useState<NodeColorPalette>(() => (
    typeof window === 'undefined'
      ? DEFAULT_NODE_COLOR_PALETTE
      : readStoredNodeColorPalette(window.localStorage)
  ))

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }
    storeNodeColorPalette(window.localStorage, colorPalette)
  }, [colorPalette])

  const distances = useMemo(
    () => distancesToTarget(linkGraph, targetId),
    [linkGraph, targetId],
  )
  const navigationOpportunitiesByArticle = useMemo(
    () => linkGraph.outgoingTargets.map((_targets, articleId) => (
      navigationOpportunityMetrics(linkGraph, distances, articleId)
    )),
    [linkGraph, distances],
  )

  const finalNodeKeys = useMemo(() => {
    const nodesWithOutgoing = new Set(data.links.map((link) => link.fromKey))
    return new Set(data.nodes.filter((node) => !nodesWithOutgoing.has(node.key)).map((node) => node.key))
  }, [data.links, data.nodes])

  const maxNodeSessions = Math.max(1, ...data.nodes.map((node) => node.sessionCount))
  const maxLinkSessions = Math.max(1, ...data.links.map((link) => link.sessionCount))
  const distanceDomainMax = data.nodes.reduce((maximum, node) => {
    const distance = navigationOpportunitiesByArticle[node.articleId]?.remainingDistance
    return distance !== null && distance !== undefined ? Math.max(maximum, distance) : maximum
  }, 0)
  const distanceHasMissing = data.nodes.some((node) => {
    const distance = navigationOpportunitiesByArticle[node.articleId]?.remainingDistance
    return distance === null || distance === undefined
  })
  const outDegreeHasMissing = data.nodes.some((node) => {
    const outDegree = navigationOpportunitiesByArticle[node.articleId]?.outDegree
    return outDegree === null || outDegree === undefined
  })
  const availableProgressHasMissing = data.nodes.some((node) => {
    const progressShare = navigationOpportunitiesByArticle[node.articleId]?.progressShare
    return progressShare === null || progressShare === undefined
  })

  const colorDomainMax = colorMode === 'frequency'
    ? maxNodeSessions
    : colorMode === 'distance'
      ? distanceDomainMax
      : colorMode === 'outDegree'
        ? outDegreeDomainMax
        : COMPLETION_RATE_DOMAIN.max
  const colorHasMissing = colorMode === 'distance'
    ? distanceHasMissing
    : colorMode === 'outDegree'
      ? outDegreeHasMissing
      : colorMode === 'availableProgress'
        ? availableProgressHasMissing
        : false
  const completionFilterMessage = completionFilterNotice(statusFilter)
  const colorLegend = useMemo(
    () => nodeColorLegend(colorMode, colorDomainMax, colorHasMissing),
    [colorMode, colorDomainMax, colorHasMissing],
  )
  const colorLegendAria = [
    `Node color encodes ${colorLegend.title.toLowerCase()}`,
    colorLegend.mappingLabel,
    `domain ${colorLegend.minLabel} to ${colorLegend.maxLabel}`,
    colorLegend.unit === '%' ? '' : colorLegend.unit,
    colorLegend.missingLabel ? `Missing: ${colorLegend.missingLabel}` : '',
  ].filter(Boolean).join(', ')

  const nodeLegendGradient = useMemo(() => {
    const stops = Array.from({ length: 11 }, (_, index) => {
      const fraction = index / 10
      return `${nodeColorFromFraction(colorPalette, fraction)} ${(fraction * 100).toFixed(0)}%`
    })
    return `linear-gradient(to right, ${stops.join(', ')})`
  }, [colorPalette])
  const edgeSamples = useMemo(
    () => edgeLegendSamples(maxLinkSessions),
    [maxLinkSessions],
  )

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

  // Shortest possible route drawn inside the step-aligned graph: hop i sits in the column of

  const pairKey = `${startId ?? -1}:${targetId ?? -1}`
  // Twice the former size, but never more than ~40% of the canvas so it cannot swallow short viewports.
  const minimapWidth = Math.min(MINIMAP_WIDTH, Math.max(160, Math.round(size.width * 0.4)))
  const minimapHeight = Math.min(MINIMAP_HEIGHT, Math.max(80, Math.round(size.height * 0.4)))
  const minimap = useMemo(
    () => minimapGeometry(layout, minimapWidth, minimapHeight),
    [layout, minimapWidth, minimapHeight],
  )
  const minimapViewport = useMemo(
    () => (
      showMinimap
        ? viewportRectInMinimap(transform, size, layout, minimap)
        : null
    ),
    [showMinimap, transform, size, layout, minimap],
  )
  const recordById = useMemo(
    () => new Map(records.map((record) => [record.id, record])),
    [records],
  )

  const selectedNodeKey = selectedOccurrences.length > 0
    ? selectedOccurrences[selectedOccurrences.length - 1].key
    : null
  const selectedNodeSet = useMemo(
    () => new Set(selectedOccurrences.map((occurrence) => occurrence.key)),
    [selectedOccurrences],
  )
  const inspectedNode = useMemo(
    () => data.nodes.find((node) => node.key === selectedNodeKey) ?? null,
    [data.nodes, selectedNodeKey],
  )

  const singleSelection = selectedOccurrences.length === 1
  const singleArticleId = singleSelection ? selectedOccurrences[0].articleId : null
  const singleStep = singleSelection ? selectedOccurrences[0].step : null

  const observedOutgoingChoices = useMemo(() => {
    if (singleStep === null || singleArticleId === null) {
      return []
    }
    return data.links.filter(
      (link) => link.fromArticleId === singleArticleId && link.fromStep === singleStep
    )
  }, [data.links, singleStep, singleArticleId])

  const observedChoiceMap = useMemo(() => {
    const map = new Map<number, StepLinkStats>()
    for (const link of observedOutgoingChoices) {
      map.set(link.toArticleId, link)
    }
    return map
  }, [observedOutgoingChoices])

  const articleOutLinksForSelection = useMemo(() => {
    if (singleArticleId === null) {
      return null
    }
    return articleOutLinks[singleArticleId] ?? null
  }, [singleArticleId, articleOutLinks])

  const tableRows = useMemo(() => {
    if (singleArticleId === null || singleStep === null || articleOutLinksForSelection === null) {
      return []
    }
    const currentDistance = distances.distance?.[singleArticleId] ?? null
    const rows: Array<{
      targetIdentifier: string
      targetLabel: string
      targetDistance: number | null
      distanceChange: number | null
      finishedCount: number
      unfinishedCount: number
      totalObserved: number
    }> = []

    for (const targetIdentifier of articleOutLinksForSelection) {
      const targetId = linkGraph.idByIdentifier.get(targetIdentifier) ?? null
      const targetLabel = targetId === null
        ? formatArticleIdentifier(targetIdentifier)
        : articleLabel(options, targetId)
      const targetDistance = targetId === null
        ? null
        : distances.distance[targetId] ?? null
      const observedLink = targetId === null ? null : observedChoiceMap.get(targetId) ?? null

      let finishedCount = 0
      let unfinishedCount = 0
      let totalObserved = 0

      if (observedLink) {
        totalObserved = observedLink.sessionCount
        for (const sessionId of observedLink.sessionIds) {
          const record = recordById.get(sessionId)
          if (record && record.status === 'finished') {
            finishedCount += 1
          } else if (record) {
            unfinishedCount += 1
          }
        }
      }

      const distanceChange = targetDistance !== null && currentDistance !== null
        ? targetDistance - currentDistance
        : null

      rows.push({
        targetIdentifier,
        targetLabel,
        targetDistance,
        distanceChange,
        finishedCount,
        unfinishedCount,
        totalObserved,
      })
    }

    return rows
  }, [singleArticleId, singleStep, articleOutLinksForSelection, observedChoiceMap, recordById, options, distances, linkGraph])
  const inspectedSessionIds = useMemo(() => {
    if (selectedOccurrences.length === 0) {
      return []
    }
    const lists = selectedOccurrences
      .map((occurrence) => data.nodes.find((node) => node.key === occurrence.key)?.sessionIds ?? [])
    if (lists.length === 0) {
      return []
    }
    let current = new Set(lists[0])
    for (const ids of lists.slice(1)) {
      const next = new Set(ids)
      current = new Set([...current].filter((id) => next.has(id)))
      if (current.size === 0) return []
    }
    return [...current].sort()
  }, [selectedOccurrences, data.nodes])
  const inspectedSessionTitle = selectedOccurrences.length > 1
    ? `Sessions matching ${selectedOccurrences.length} selected occurrences`
    : inspectedNode
      ? `Sessions at ${articleLabel(options, inspectedNode.articleId)}, step ${inspectedNode.step}`
      : null
  const drawerOpen = selectedOccurrences.length > 0
  const inspectedSessionSet = useMemo(
    () => new Set(inspectedSessionIds),
    [inspectedSessionIds],
  )

  const activeRouteSessionId = inspectedRouteSessionId ?? (selectedOccurrences.length === 0 ? highlightedSessionId : null)
  const highlightedPath = useMemo(
    () => data.paths.find((path) => path.sessionId === activeRouteSessionId) ?? null,
    [data.paths, activeRouteSessionId],
  )
  const highlightedNodes = useMemo(
    () => new Set(highlightedPath?.nodeKeys ?? []),
    [highlightedPath],
  )
  const highlightedLinks = useMemo(
    () => new Set(highlightedPath?.linkKeys ?? []),
    [highlightedPath],
  )
  const highlightedPathComplete = highlightedPath?.isComplete ?? true
  const lastVisibleStep = data.columns.length > 0
    ? data.columns[data.columns.length - 1].step
    : 0

  const globalRoute = useMemo(
    () => startId === null
      ? null
      : occurrenceRoute(distances, startId, targetId),
    [distances, startId, targetId],
  )
  const shortestRouteFromHere = useMemo(
    () => inspectedNode === null
      ? null
      : occurrenceRoute(distances, inspectedNode.articleId, targetId),
    [distances, inspectedNode, targetId],
  )
  const hoveredDestinationIdentifier = panelHoveredDestinationId
    ?? (hoveredLink && inspectedNode && hoveredLink.fromKey === inspectedNode.key
      ? articleIdentifiers[hoveredLink.toArticleId] ?? null
      : null)
  const panelHighlightedDestinationId = panelHoveredDestinationId === null
    ? null
    : linkGraph.idByIdentifier.get(panelHoveredDestinationId) ?? null
  const sessionPathVisible = selectedNodeKey === null && highlightedPath !== null

  // Theoretical overall shortest routes placed on the observed step grid. Positions of
  // already observed occurrences are reused so toggling the overlay keeps the mental map.
  const shortestOverlay = useMemo<ShortestOverlay | null>(() => {
    if (!showShortestRoutes || shortestSubgraph.status !== 'ok') {
      return null
    }
    const observedHyperlinkKeys = new Set<string>()
    for (const link of data.links) {
      if (link.kind !== 'back') {
        observedHyperlinkKeys.add(`${link.fromStep}:${link.fromArticleId}>${link.toStep}:${link.toArticleId}`)
      }
    }
    const columnIndexByStep = new Map(
      layout.orderedColumns.map((column, index) => [column.step, index]),
    )
    const nodes: ShortestOverlayNode[] = []
    const nodeByKey = new Map<string, ShortestOverlayNode>()
    const steps = [...shortestSubgraph.nodesByStep.keys()].sort((left, right) => left - right)
    for (const step of steps) {
      const articleIds = shortestSubgraph.nodesByStep.get(step) ?? []
      const columnIndex = columnIndexByStep.get(step)
      const columnX = columnIndex !== undefined
        ? 32 + columnIndex * COLUMN_WIDTH
        : 32 + step * COLUMN_WIDTH
      let nextRow = columnIndex !== undefined
        ? layout.orderedColumns[columnIndex].nodeKeys.length
        : 0
      for (const articleId of articleIds) {
        const key = stepNodeKey(step, articleId)
        const existing = layout.positions.get(key)
        const position = existing ?? {
          x: columnX,
          y: HEADER_HEIGHT + nextRow * ROW_HEIGHT,
          width: NODE_WIDTH,
          height: NODE_HEIGHT,
        }
        if (!existing) {
          nextRow += 1
        }
        const overlayNode: ShortestOverlayNode = {
          key,
          articleId,
          step,
          position,
          theoretical: existing === undefined,
        }
        nodes.push(overlayNode)
        nodeByKey.set(key, overlayNode)
      }
    }
    const edges: ShortestOverlayEdge[] = []
    for (const edge of shortestSubgraph.edges) {
      const from = nodeByKey.get(stepNodeKey(edge.fromStep, edge.from))
      const to = nodeByKey.get(stepNodeKey(edge.toStep, edge.to))
      if (!from || !to) {
        continue
      }
      const observed = observedHyperlinkKeys.has(
        `${edge.fromStep}:${edge.from}>${edge.toStep}:${edge.to}`,
      )
      edges.push({ from, to, observed })
    }
    return { nodes, edges }
  }, [showShortestRoutes, shortestSubgraph, layout, data.links])

  const shortestEdgeKeySet = useMemo(() => {
    const set = new Set<string>()
    if (!showShortestRoutes || shortestSubgraph.status !== 'ok') {
      return set
    }
    for (const edge of shortestSubgraph.edges) {
      set.add(`${edge.fromStep}:${edge.from}>${edge.toStep}:${edge.to}`)
    }
    return set
  }, [showShortestRoutes, shortestSubgraph])

  function linkOnShortestRoute(link: StepLinkStats): boolean {
    return link.kind !== 'back'
      && shortestEdgeKeySet.has(`${link.fromStep}:${link.fromArticleId}>${link.toStep}:${link.toArticleId}`)
  }

  const shortestMemberNodeKeys = useMemo(() => {
    const set = new Set<string>()
    if (!showShortestRoutes || shortestSubgraph.status !== 'ok') {
      return set
    }
    for (const node of shortestOverlay?.nodes ?? []) {
      if (!node.theoretical) {
        set.add(node.key)
      }
    }
    return set
  }, [showShortestRoutes, shortestSubgraph, shortestOverlay])

  const hyperlinkPairKeys = useMemo(
    () => new Set(
      data.links
        .filter((link) => link.kind !== 'back')
        .map((link) => `${link.fromKey}>${link.toKey}`),
    ),
    [data.links],
  )

  // Aggregate action-type counts for the same article-to-article transition at a step,
  // so a mixed transition is not presented as exclusively forward or back.
  const transitionActionMix = useMemo(() => {
    const mix = new Map<string, { forward: number; revisit: number; back: number }>()
    for (const link of data.links) {
      const key = `${link.fromStep}:${link.fromArticleId}>${link.toStep}:${link.toArticleId}`
      const entry = mix.get(key) ?? { forward: 0, revisit: 0, back: 0 }
      entry[link.kind] += link.sessionCount
      mix.set(key, entry)
    }
    return mix
  }, [data.links])

  // Constructed route overlay for the "shortest route from here" inspector action.
  const routeOverlay = useMemo(() => {
    const route = showShortestRouteFromHere && inspectedNode && shortestRouteFromHere
      ? { articleIds: shortestRouteFromHere.articleIds, startStep: inspectedNode.step }
      : null
    if (!route || route.articleIds.length === 0) {
      return null
    }
    const hops: Array<{ articleId: number; step: number; position: Position; isGhost: boolean }> = []
    for (let index = 0; index < route.articleIds.length; index += 1) {
      const articleId = route.articleIds[index]
      const step = route.startStep + index
      const existing = layout.positions.get(stepNodeKey(step, articleId))
      if (existing) {
        hops.push({ articleId, step, position: existing, isGhost: false })
        continue
      }
      const columnIndex = layout.orderedColumns.findIndex((column) => column.step === step)
      if (columnIndex < 0) {
        break
      }
      hops.push({
        articleId,
        step,
        isGhost: true,
        position: {
          x: 32 + columnIndex * COLUMN_WIDTH,
          y: HEADER_HEIGHT + layout.orderedColumns[columnIndex].nodeKeys.length * ROW_HEIGHT,
          width: NODE_WIDTH,
          height: NODE_HEIGHT,
        },
      })
    }
    return hops.length > 0 ? { hops, firstStep: route.startStep } : null
  }, [showShortestRouteFromHere, inspectedNode, shortestRouteFromHere, layout])


  // Size the whole panel (toolbar + canvas + legend) to the space left below the filters,
  // so the canvas, minimap and legend are visible together without scrolling.
  useLayoutEffect(() => {
    const panel = panelRef.current
    if (!panel) {
      return
    }
    function update() {
      if (!panel) {
        return
      }
      const top = panel.getBoundingClientRect().top + window.scrollY
      const next = Math.max(MIN_PANEL_HEIGHT, Math.round(window.innerHeight - top - 12))
      setPanelHeight((current) => (current === next ? current : next))
    }
    update()
    window.addEventListener('resize', update)
    const observer = new ResizeObserver(update)
    observer.observe(document.body)
    return () => {
      window.removeEventListener('resize', update)
      observer.disconnect()
    }
  }, [])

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
      .scaleExtent([0.000001, 4])
      .on('zoom', (event) => {
        if (event.sourceEvent) {
          userNavigatedRef.current = true
        }
        setTransform(event.transform)
      })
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
    if (!svg || !behavior || size.width <= 0 || size.height <= 0) {
      return
    }
    const pairChanged = pairRef.current !== pairKey
    if (pairChanged) {
      userNavigatedRef.current = false
      pairRef.current = pairKey
    }
    if (pairChanged || !userNavigatedRef.current) {
      select(svg).call(behavior.transform, readableInitialTransform(layout, size.width, size.height))
    }
  }, [layout, size.width, size.height, pairKey])

  useEffect(() => {
    const valid = new Set(data.nodes.map((node) => node.key))
    const filtered = selectedOccurrences.filter((occurrence) => valid.has(occurrence.key))
    if (filtered.length !== selectedOccurrences.length) {
      onChangeSelectedOccurrences(filtered)
    }
    setHoveredNode(null)
    setHoveredLink(null)
    setTooltip(null)
    setPanelHoveredDestinationId(null)
  }, [data, selectedOccurrences, onChangeSelectedOccurrences])

  useEffect(() => {
    setHighlightedSessionId(primarySessionId)
  }, [primarySessionId])

  useEffect(() => {
    if (selectedNodeKey === null) {
      setShowShortestRouteFromHere(false)
    }
  }, [selectedNodeKey])

  function nodeEncodedValue(node: StepNodeStats): number | null {
    switch (colorMode) {
      case 'frequency':
        return node.sessionCount
      case 'distance':
        return navigationOpportunitiesByArticle[node.articleId]?.remainingDistance ?? null
      case 'outDegree':
        return navigationOpportunitiesByArticle[node.articleId]?.outDegree ?? null
      case 'completion':
        return node.completionRate
      case 'availableProgress':
        return navigationOpportunitiesByArticle[node.articleId]?.progressShare ?? null
    }
  }

  function nodeFill(node: StepNodeStats): string {
    const fraction = nodeColorFraction(colorMode, nodeEncodedValue(node), colorDomainMax)
    return nodeColorFromFraction(colorPalette, fraction)
  }

  function navigationOpportunityLines(node: StepNodeStats): string[] {
    const metrics = navigationOpportunitiesByArticle[node.articleId]
    const lines: string[] = []

    if (metrics && metrics.outDegree !== null) {
      lines.push(`Out-degree: ${metrics.outDegree} outgoing hyperlink${metrics.outDegree === 1 ? '' : 's'}`)
    } else {
      lines.push('Out-degree: unknown')
    }

    if (metrics && metrics.remainingDistance !== null) {
      lines.push(`Remaining shortest-path distance: ${metrics.remainingDistance} ${metrics.remainingDistance === 1 ? 'click' : 'clicks'}`)
    } else {
      lines.push('Remaining shortest-path distance: unreachable or unavailable')
    }

    if (!metrics || metrics.progressLinkCount === null || metrics.outDegree === null) {
      lines.push('Progress-making hyperlinks: unavailable')
    } else if (metrics.outDegree === 0) {
      lines.push('Progress-making hyperlinks: 0/0 (not applicable)')
    } else {
      const progressPercentage = metrics.progressShare === null ? null : metrics.progressShare * 100
      lines.push(
        `Progress-making hyperlinks: ${metrics.progressLinkCount}/${metrics.outDegree}`
        + (progressPercentage === null ? '' : ` (${progressPercentage.toFixed(1)}%)`),
      )
    }

    lines.push(
      !metrics || metrics.progressShare === null
        ? 'Available progress share: unavailable'
        : `Available progress share: ${(metrics.progressShare * 100).toFixed(1)}%`,
    )
    return lines
  }

  function nodeColorTooltipLines(node: StepNodeStats): string[] {
    switch (colorMode) {
      case 'frequency':
        return [
          `Color: Visit frequency — ${node.sessionCount.toLocaleString()} distinct sessions (square-root scaling)`,
        ]
      case 'distance': {
        const distance = nodeEncodedValue(node)
        return [
          distance === null
            ? 'Color: Distance to target — unreachable / unavailable (linear scaling)'
            : `Color: Distance to target — ${distance.toLocaleString()} steps (linear scaling)`,
        ]
      }
      case 'outDegree': {
        const outDegree = nodeEncodedValue(node)
        return [
          outDegree === null
            ? 'Color: Article out-degree — unknown (square-root scaling)'
            : `Color: Article out-degree — ${outDegree.toLocaleString()} outgoing links (square-root scaling)`,
        ]
      }
      case 'completion': {
        const lines = [
          `Color: Session completion rate — ${(node.completionRate * 100).toFixed(1)}% (${node.completionFinishedCount.toLocaleString()} / ${node.sessionCount.toLocaleString()} sessions; fixed 0–100% domain)`,
        ]
        if (completionFilterMessage) {
          lines.push(completionFilterMessage)
        }
        return lines
      }
      case 'availableProgress': {
        const progress = nodeEncodedValue(node)
        if (progress !== null) {
          return [
            `Color: Available progress share — ${(progress * 100).toFixed(1)}% of outgoing hyperlinks reduce remaining distance`,
          ]
        }
        return [
          'Color: Available progress share — unknown',
        ]
      }
    }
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
    if (hoveredLink) {
      return hoveredLink.fromKey === node.key || hoveredLink.toKey === node.key
    }
    if (hoveredNode) {
      return hoveredNode.key === node.key || hoveredNode.articleId === node.articleId
    }
    if (
      panelHighlightedDestinationId !== null
      && inspectedNode !== null
      && node.step === inspectedNode.step + 1
      && node.articleId === panelHighlightedDestinationId
    ) {
      return true
    }
    if (inspectedRouteSessionId && highlightedPath) {
      return highlightedNodes.has(node.key) || selectedNodeSet.has(node.key)
    }
    if (selectedOccurrences.length > 0) {
      if (selectedNodeSet.has(node.key)) return true
      return node.sessionIds.some((sessionId) => inspectedSessionSet.has(sessionId))
    }
    if (highlightedPath && highlightedNodes.has(node.key)) {
      return true
    }
    if (focusedArticleId !== null) {
      return node.articleId === focusedArticleId
    }
    if (showFinalNodesOnly) {
      return finalNodeKeys.has(node.key)
    }
    return true
  }

  function linkIsActive(link: StepLinkStats): boolean {
    if (hoveredLink) {
      return hoveredLink.key === link.key
    }
    if (hoveredNode) {
      return link.fromKey === hoveredNode.key || link.toKey === hoveredNode.key
    }
    if (inspectedRouteSessionId && highlightedPath) {
      return highlightedLinks.has(link.key)
    }
    if (selectedOccurrences.length > 0) {
      return link.sessionIds.some((sessionId) => inspectedSessionSet.has(sessionId))
    }
    if (highlightedPath && highlightedLinks.has(link.key)) {
      return true
    }
    if (focusedArticleId !== null) {
      return link.fromArticleId === focusedArticleId || link.toArticleId === focusedArticleId
    }
    if (showFinalNodesOnly) {
      return finalNodeKeys.has(link.fromKey) || finalNodeKeys.has(link.toKey)
    }
    return true
  }

  function selectOccurrence(step: number, articleId: number, additive: boolean) {
    const key = stepNodeKey(step, articleId)
    if (!data.nodes.some((node) => node.key === key)) return
    const exists = selectedOccurrences.some((occurrence) => occurrence.key === key)
    let next: SelectedOccurrence[]
    if (additive) {
      next = exists
        ? selectedOccurrences.filter((occurrence) => occurrence.key !== key)
        : [...selectedOccurrences, { key, step, articleId }]
    } else {
      next = exists && selectedOccurrences.length === 1 ? [] : [{ key, step, articleId }]
    }
    onChangeSelectedOccurrences(next)
    setPanelHoveredDestinationId(null)
    onInspectRoute(null)
    onFocusArticle(next.length > 0 ? articleId : null)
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
    setShowShortestRouteFromHere(false)
    setPanelHoveredDestinationId(null)
    onChangeSelectedOccurrences([])
    onInspectRoute(null)
    onFocusArticle(null)
    onClearSelection()
  }

  function zoomBy(factor: number) {
    const svg = svgRef.current
    const behavior = zoomRef.current
    if (!svg || !behavior) {
      return
    }
    userNavigatedRef.current = true
    select(svg).transition().duration(180).call(behavior.scaleBy, factor)
  }

  function fitView() {
    const svg = svgRef.current
    const behavior = zoomRef.current
    if (!svg || !behavior) {
      return
    }
    userNavigatedRef.current = true
    select(svg).transition().duration(220).call(behavior.transform, fitTransform(layout, size.width, size.height))
  }

  function resetView() {
    const svg = svgRef.current
    const behavior = zoomRef.current
    if (!svg || !behavior) {
      return
    }
    userNavigatedRef.current = true
    select(svg).transition().duration(220).call(behavior.transform, readableInitialTransform(layout, size.width, size.height))
  }

  function panBy(dx: number, dy: number) {
    const svg = svgRef.current
    const behavior = zoomRef.current
    if (!svg || !behavior) {
      return
    }
    userNavigatedRef.current = true
    const current = currentZoomTransform(svg, transform)
    select(svg).transition().duration(90).call(behavior.transform, panTransform(current, dx, dy))
  }

  function handleKeyDown(event: ReactKeyboardEvent<SVGSVGElement>) {
    if (event.defaultPrevented) {
      return
    }
    const panStep = 60
    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault()
        panBy(panStep, 0)
        break
      case 'ArrowRight':
        event.preventDefault()
        panBy(-panStep, 0)
        break
      case 'ArrowUp':
        event.preventDefault()
        panBy(0, panStep)
        break
      case 'ArrowDown':
        event.preventDefault()
        panBy(0, -panStep)
        break
      case '+':
      case '=':
        event.preventDefault()
        zoomBy(1.25)
        break
      case '-':
      case '_':
        event.preventDefault()
        zoomBy(1 / 1.25)
        break
      case 'f':
      case 'F':
        event.preventDefault()
        fitView()
        break
      case '0':
        event.preventDefault()
        resetView()
        break
      case 'Escape':
        event.preventDefault()
        clearSelection()
        break
      default:
        break
    }
  }

  function minimapCoordinatesFor(event: ReactPointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    return minimapPointToWorld(
      { x: event.clientX - rect.left, y: event.clientY - rect.top },
      minimap,
      layout,
    )
  }

  function navigateFromMinimap(
    event: ReactPointerEvent<SVGSVGElement>,
    duration: number,
  ) {
    const svg = svgRef.current
    const behavior = zoomRef.current
    if (!svg || !behavior) {
      return
    }
    userNavigatedRef.current = true
    const world = minimapCoordinatesFor(event)
    const current = currentZoomTransform(svg, transform)
    const next = centeredTransform(world, current.k, { width: size.width, height: size.height })
    select(svg).transition().duration(duration).call(behavior.transform, next)
  }

  function handleMinimapPointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    event.preventDefault()
    event.stopPropagation()
    minimapDraggingRef.current = true
    event.currentTarget.setPointerCapture(event.pointerId)
    navigateFromMinimap(event, 120)
  }

  function handleMinimapPointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (!minimapDraggingRef.current) {
      return
    }
    event.preventDefault()
    navigateFromMinimap(event, 0)
  }

  function handleMinimapPointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    if (!minimapDraggingRef.current) {
      return
    }
    minimapDraggingRef.current = false
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  return (
    <section
      ref={panelRef}
      className="panel graph-panel"
      aria-label="Step-aligned navigation diagram"
      style={panelHeight === null ? undefined : { height: panelHeight, display: 'flex', flexDirection: 'column' }}
    >
      <div className="graph-toolbar-row" role="toolbar" aria-label="Diagram controls" style={{ flexShrink: 0 }}>
        <label className="tb-field">
          <span>Color by</span>
          <select
            value={colorMode}
            onChange={(event) => setColorMode(event.target.value as NodeColorMode)}
            aria-label="Color nodes by"
          >
            {NODE_COLOR_MODE_OPTIONS.map((option) => (
              <option key={option.mode} value={option.mode}>{option.label}</option>
            ))}
          </select>
        </label>
        <label className="tb-field">
          <span>Scheme</span>
          <select
            value={colorPalette}
            onChange={(event) => setColorPalette(event.target.value as NodeColorPalette)}
            aria-label="Color scheme"
          >
            {NODE_COLOR_PALETTE_OPTIONS.map((option) => (
              <option key={option.palette} value={option.palette}>{option.label}</option>
            ))}
          </select>
        </label>
        <label
          className="tb-field"
          title="Hide transitions used by fewer sessions than this. Affects the diagram only; session counts stay the same."
        >
          <span>Min sessions per transition</span>
          <input
            type="number"
            aria-label="Minimum transition sessions"
            min={1}
            value={minTransitionSessions}
            onChange={(event) => onChangeMinTransitionSessions(
              Math.max(1, Number(event.target.value) || 1),
            )}
          />
        </label>

        <button
          type="button"
          className={showShortestRoutes ? 'secondary-button is-active' : 'secondary-button'}
          aria-pressed={showShortestRoutes}
          disabled={startId === null || targetId === null}
          onClick={() => {
            setShowShortestRoutes((current) => {
              const next = !current
              if (next) {
                setShowShortestRouteFromHere(false)
              }
              return next
            })
          }}
          title="Highlight all theoretical shortest routes between the selected start and target articles, using the original Wikipedia hyperlink graph"
        >
          {showShortestRoutes ? 'Hide shortest routes' : 'Show shortest routes'}
        </button>

        <button
          type="button"
          className={showFinalNodesOnly ? 'secondary-button is-active' : 'secondary-button'}
          aria-pressed={showFinalNodesOnly}
          onClick={() => setShowFinalNodesOnly((current) => !current)}
          title="Dim non-final nodes and highlight final nodes on the minimap"
        >
          {showFinalNodesOnly ? 'Hide final nodes' : 'Final nodes'}
        </button>

        <div className="tb-group">
          <button type="button" className="secondary-button" onClick={() => zoomBy(1.3)} aria-label="Zoom in">+</button>
          <button type="button" className="secondary-button" onClick={() => zoomBy(1 / 1.3)} aria-label="Zoom out">−</button>
          <button type="button" className="secondary-button" onClick={fitView} title="Fit the whole diagram into view">Fit</button>
          <button type="button" className="secondary-button" onClick={resetView} title="Reset to the readable initial viewport">Reset</button>
          <button type="button" className="text-button" onClick={clearSelection} title="Clear selection (Esc)">Clear</button>
        </div>
      </div>

      {showShortestRoutes ? (
        <>
          <span className="shortest-route-summary">
            {shortestSubgraph.pathCount?.toLocaleString() ?? '—'} shortest route{shortestSubgraph.pathCount !== 1n ? 's' : ''} · {shortestSubgraph.distance} click{shortestSubgraph.distance === 1 ? '' : 's'}
          </span>
          {shortestSubgraph.status === 'ok' && globalRoute && globalRoute.status === 'ok' ? (
            <details className="shortest-route-example" aria-label="Show one example route">
              <summary>Example route</summary>
              <ol className="shortest-route-example-sequence">
                {globalRoute.articleIds.map((articleId, index) => (
                  <li key={`${index}-${articleId}`}>
                    <span>{articleLabel(options, articleId)}</span>
                    {index < globalRoute.articleIds.length - 1 ? <span aria-hidden="true"> → </span> : null}
                  </li>
                ))}
              </ol>
            </details>
          ) : null}
        </>
      ) : null}

      <div className="step-diagram-workspace" style={panelHeight === null ? undefined : { flex: '1 1 0', minHeight: 0 }}>
      <div className="step-diagram-canvas" ref={containerRef} style={panelHeight === null ? undefined : { height: '100%', minHeight: 0 }}>
        <svg
          ref={svgRef}
          className="step-diagram-svg"
          width={size.width}
          height={size.height}
          viewBox={`0 0 ${size.width} ${size.height}`}
          role="img"
          tabIndex={0}
          aria-label="Step-aligned diagram of recorded navigation paths. Drag to pan, scroll to zoom, arrow keys to pan, plus and minus to zoom, F to fit, 0 to reset, Escape to clear selection."
          onKeyDown={handleKeyDown}
          onClick={() => {
            setHoveredNode(null)
            setHoveredLink(null)
            clearTooltip()
          }}
        >
          <defs>
            <marker id="step-arrow-forward" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="strokeWidth" markerWidth="1.2" markerHeight="1.2" orient="auto">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#4a6a80" />
            </marker>
            <marker id="step-arrow-revisit" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="strokeWidth" markerWidth="1.2" markerHeight="1.2" orient="auto">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#8a5a14" />
            </marker>
            <marker id="step-arrow-back" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="strokeWidth" markerWidth="1.2" markerHeight="1.2" orient="auto">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#74406f" />
            </marker>
            <marker id="step-arrow-shortest" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="strokeWidth" markerWidth="1.2" markerHeight="1.2" orient="auto">
              <path d="M 0 0 L 10 5 L 0 10 z" fill={ROUTE_COLOR} />
            </marker>
            <clipPath id="step-graph-clip">
              <rect x={0} y={HEADER_HEIGHT} width={size.width} height={Math.max(0, size.height - HEADER_HEIGHT)} />
            </clipPath>
          </defs>

          <g clipPath="url(#step-graph-clip)">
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
                </g>
              )
            })}

            {data.links.map((link) => {
              const active = linkIsActive(link)
              const isShortestObserved = linkOnShortestRoute(link)
              const offset = link.kind === 'back'
                && hyperlinkPairKeys.has(`${link.fromKey}>${link.toKey}`)
                ? 5
                : 0
              const path = linkPath(link, layout.positions, offset)
              if (!path) {
                return null
              }
              const width = edgeWidth(link.sessionCount, maxLinkSessions)
              const isHighlighted = sessionPathVisible && highlightedLinks.has(link.key)
              const isPanelHighlighted = panelHighlightedDestinationId !== null
                && inspectedNode !== null
                && link.fromKey === inspectedNode.key
                && link.toArticleId === panelHighlightedDestinationId
              const shortestMuted = showShortestRoutes
                && shortestSubgraph.status === 'ok'
                && !isShortestObserved
                && !isHighlighted
                && !isPanelHighlighted
              const marker = isShortestObserved
                ? 'shortest'
                : link.kind === 'back'
                  ? 'back'
                  : 'forward'
              const mix = transitionActionMix.get(
                `${link.fromStep}:${link.fromArticleId}>${link.toStep}:${link.toArticleId}`,
              )
              const mixLine = mix && (mix.forward + mix.revisit + mix.back) > 0
                ? `Action mix: ${mix.forward} forward, ${mix.revisit} revisit, ${mix.back} back sessions`
                : null
              return (
                <g
                  key={link.key}
                  className={`step-link is-${link.kind}${isShortestObserved ? ' is-shortest-observed' : ''}${shortestMuted ? ' is-shortest-muted' : ''}${isHighlighted ? ' is-highlighted' : ''}${isPanelHighlighted ? ' is-panel-highlighted' : ''}${active ? '' : ' is-dim'}`}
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
                          : 'Forward hyperlink click',
                        [
                          `${link.sessionCount.toLocaleString()} distinct sessions`
                            + ` (${formatFilteredSessionShare(link.sessionCount, data.totalSessions)})`,
                          `${link.traversalCount.toLocaleString()} recorded traversals`,
                          `Steps ${link.fromStep} → ${link.toStep}`,
                          ...(mixLine ? [mixLine] : []),
                          ...(isShortestObserved
                            ? ['On a theoretical shortest route (step-aligned)']
                            : []),
                        ],
                      )
                    }}
                    onMouseLeave={() => {
                      setHoveredLink(null)
                      clearTooltip()
                    }}
                    onClick={(event) => {
                      event.stopPropagation()
                      if (link.sessionIds[0]) {
                        selectSession(link.sessionIds[0])
                      }
                      onFocusArticle(link.toArticleId)
                    }}
                  />
                  {isHighlighted ? (
                    <path
                      className="step-link-highlight"
                      d={path}
                      strokeWidth={width + 4}
                    />
                  ) : null}
                  <path
                    className="step-link-line"
                    d={path}
                    strokeWidth={width}
                    markerEnd={`url(#step-arrow-${marker})`}
                  />
                </g>
              )
            })}

            {shortestOverlay ? (
              <g className="step-shortest-lines" pointerEvents="none">
                {shortestOverlay.edges.filter((edge) => !edge.observed).map((edge) => {
                  const from = edge.from.position
                  const to = edge.to.position
                  const d = `M ${(from.x + from.width).toFixed(1)} ${(from.y + from.height / 2).toFixed(1)} L ${to.x.toFixed(1)} ${(to.y + to.height / 2).toFixed(1)}`
                  return (
                    <g key={`shortest-edge-${edge.from.key}-${edge.to.key}`}>
                      <title>
                        {`Theoretical shortest-route hyperlink: ${articleLabel(options, edge.from.articleId)} → ${articleLabel(options, edge.to.articleId)}. Not observed in the current selection.`}
                      </title>
                      <path d={d} fill="none" stroke="#ffffff" strokeWidth={5} strokeLinecap="round" />
                      <path
                        className="step-shortest-theoretical-edge"
                        d={d}
                        fill="none"
                        stroke={ROUTE_COLOR}
                        strokeWidth={2.2}
                        strokeDasharray="7 4"
                        strokeLinecap="round"
                      />
                    </g>
                  )
                })}
              </g>
            ) : null}

            {routeOverlay ? (
              <g className="step-route-lines" pointerEvents="none">
                {routeOverlay.hops.slice(1).map((hop, index) => {
                  const from = routeOverlay.hops[index].position
                  const d = `M ${(from.x + from.width).toFixed(1)} ${(from.y + from.height / 2).toFixed(1)} L ${hop.position.x.toFixed(1)} ${(hop.position.y + hop.position.height / 2).toFixed(1)}`
                  return (
                    <g key={`route-line-${hop.step}`}>
                      <path d={d} fill="none" stroke="#ffffff" strokeWidth={8} strokeLinecap="round" />
                      <path d={d} fill="none" stroke={ROUTE_COLOR} strokeWidth={4} strokeLinecap="round" />
                    </g>
                  )
                })}
              </g>
            ) : null}

            {data.nodes.map((node) => {
              const position = layout.positions.get(node.key)
              if (!position) {
                return null
              }
              const active = nodeIsActive(node)
              const isStartOccurrence = node.step === 0 && node.articleId === startId
              const role: NodeRole | null = isStartOccurrence
                ? 'start'
                : node.articleId === targetId ? 'target' : null
              const countText = node.sessionCount > 1 ? String(node.sessionCount) : ''
              const badgeCount = (node.revisitCount > 0 ? 1 : 0) + (node.backArrivalCount > 0 ? 1 : 0)
              const rightReserve = NODE_PAD
                + (countText ? countText.length * COUNT_CHAR_WIDTH + 3 : 0)
                + badgeCount * BADGE_STEP
              const labelX = position.x + NODE_PAD + (role ? ROLE_ICON_SIZE + 4 : 0)
              const labelMaxWidth = position.x + position.width - rightReserve - labelX - 3
              const centerY = position.y + position.height / 2
              const fill = nodeFill(node)
              const labelColors = readableNodeLabelColors(fill)
              const colorLines = nodeColorTooltipLines(node)
              const isSessionHighlighted = sessionPathVisible && highlightedNodes.has(node.key)
              const shortestMuted = showShortestRoutes
                && shortestSubgraph.status === 'ok'
                && !shortestMemberNodeKeys.has(node.key)
                && !isSessionHighlighted
                && selectedNodeKey !== node.key
                && !isStartOccurrence
                && node.articleId !== targetId
                && !(focusedArticleId === node.articleId && selectedNodeKey === null)
              const revisitShare = node.sessionCount > 0
                ? (node.revisitCount / node.sessionCount) * 100
                : 0
              const classes = [
                'step-node',
                node.sessionCount > 1 ? 'is-shared' : '',
                node.revisitCount > 0 ? 'has-revisit' : '',
                node.backArrivalCount > 0 ? 'has-back' : '',
                isStartOccurrence ? 'is-start' : '',
                node.articleId === targetId ? 'is-target' : '',
                selectedNodeKey === node.key ? 'is-selected-occurrence' : '',
                panelHighlightedDestinationId !== null
                  && inspectedNode !== null
                  && node.step === inspectedNode.step + 1
                  && node.articleId === panelHighlightedDestinationId
                  ? 'is-panel-highlighted'
                  : '',
                focusedArticleId === node.articleId && selectedNodeKey === null ? 'is-focused' : '',
                isSessionHighlighted ? 'is-highlighted' : '',
                shortestMuted ? 'is-shortest-muted' : '',
                active ? '' : 'is-dim',
              ].filter(Boolean).join(' ')
              return (
                <g
                  key={node.key}
                  className={classes}
                  onClick={(event) => {
                    event.stopPropagation()
                    selectOccurrence(node.step, node.articleId, event.shiftKey || event.ctrlKey || event.metaKey)
                  }}
                  onMouseMove={(event) => {
                    setHoveredNode(node)
                    setHoveredLink(null)
                    showTooltip(
                      event,
                      articleLabel(options, node.articleId),
                      `Step ${node.step}`,
                      [
                        `${node.sessionCount.toLocaleString()} distinct sessions`
                          + ` (${formatFilteredSessionShare(node.sessionCount, data.totalSessions)})`,
                        `${node.visitCount.toLocaleString()} visits`,
                        `${node.arrivalKinds.forward} forward, ${node.revisitCount} revisit, ${node.backArrivalCount} back arrivals`,
                        node.revisitCount > 0
                          ? `${node.revisitCount.toLocaleString()} of ${node.sessionCount.toLocaleString()} sessions (${revisitShare.toFixed(1)}%) revisited this occurrence`
                          : 'No contributing session revisited this occurrence',
                        ...(showShortestRoutes && shortestMemberNodeKeys.has(node.key)
                          ? ['On a theoretical shortest route (step-aligned)']
                          : []),
                        ...navigationOpportunityLines(node),
                        ...colorLines,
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
                    fill={fill}
                  />
                  {role ? (
                    <g
                      className="step-node-role"
                      transform={`translate(${position.x + NODE_PAD + ROLE_ICON_SIZE / 2} ${centerY})`}
                      pointerEvents="none"
                    >
                      <title>{role === 'start' ? 'Start article (step 0)' : 'Target article'}</title>
                      <RoleGlyph role={role} />
                    </g>
                  ) : null}
                  <text
                    className="step-node-label"
                    x={labelX}
                    y={centerY}
                    dominantBaseline="central"
                    style={{ fill: labelColors.fill, stroke: labelColors.halo }}
                  >
                    {fitLabel(articleLabel(options, node.articleId), labelMaxWidth)}
                  </text>
                  {countText ? (
                    <text
                      className="step-node-count"
                      x={position.x + position.width - NODE_PAD}
                      y={centerY}
                      dominantBaseline="central"
                      textAnchor="end"
                      style={{ fill: labelColors.fill, stroke: labelColors.halo }}
                    >
                      {countText}
                    </text>
                  ) : null}
                  {badgeCount > 0 ? (
                    <g className="step-node-badges" pointerEvents="none">
                      {node.revisitCount > 0 ? (
                        <circle
                          className="step-node-badge is-revisit"
                          cx={position.x + position.width - rightReserve + NODE_PAD / 2 + 1}
                          cy={centerY}
                          r={3.2}
                        />
                      ) : null}
                      {node.backArrivalCount > 0 ? (
                        <polygon
                          className="step-node-badge is-back"
                          points={(() => {
                            const bx = position.x + position.width - rightReserve + NODE_PAD / 2 + 1
                              + (node.revisitCount > 0 ? BADGE_STEP : 0)
                            return `${bx - 3.6},${centerY} ${bx + 3},${centerY - 3.8} ${bx + 3},${centerY + 3.8}`
                          })()}
                        />
                      ) : null}
                    </g>
                  ) : null}
                </g>
              )
            })}

            {shortestOverlay ? (
              <g className="step-shortest-nodes" pointerEvents="none">
                {shortestOverlay.nodes.map((node) => {
                  const { position } = node
                  if (!node.theoretical) {
                    return (
                      <rect
                        key={`shortest-halo-${node.key}`}
                        className="step-shortest-halo"
                        x={position.x - 3}
                        y={position.y - 3}
                        width={position.width + 6}
                        height={position.height + 6}
                        rx={9}
                        fill="none"
                        stroke={ROUTE_COLOR}
                        strokeWidth={2.4}
                      />
                    )
                  }
                  return (
                    <g key={`shortest-theoretical-${node.key}`}>
                      <title>
                        {`Theoretical shortest-route article occurrence: ${articleLabel(options, node.articleId)} at step ${node.step}. No observed occurrence in the current selection.`}
                      </title>
                      <rect
                        x={position.x}
                        y={position.y}
                        width={position.width}
                        height={position.height}
                        rx={6}
                        fill="#f4f7f9"
                        stroke={ROUTE_COLOR}
                        strokeWidth={2}
                        strokeDasharray="4 3"
                      />
                      <text
                        className="step-node-label"
                        x={position.x + NODE_PAD}
                        y={position.y + position.height / 2}
                        dominantBaseline="central"
                        style={{ fill: '#28414f', stroke: 'rgba(255, 255, 255, 0.85)' }}
                      >
                        {fitLabel(articleLabel(options, node.articleId), position.width - NODE_PAD * 2)}
                      </text>
                    </g>
                  )
                })}
              </g>
            ) : null}

            {routeOverlay ? (
              <g className="step-route-nodes" pointerEvents="none">
                {routeOverlay.hops.map((hop, index) => {
                  const { position } = hop
                  return (
                    <g key={`route-node-${hop.step}`}>
                      {hop.isGhost ? (
                        <g>
                          <title>{`Shortest route, hop ${index}: no recorded session was at this article at step ${hop.step}`}</title>
                          <rect
                            x={position.x}
                            y={position.y}
                            width={position.width}
                            height={position.height}
                            rx={6}
                            fill="#ffffff"
                            stroke={ROUTE_COLOR}
                            strokeWidth={2}
                            strokeDasharray="4 3"
                          />
                          <text
                            className="step-route-label"
                            x={position.x + NODE_PAD}
                            y={position.y + position.height / 2}
                            dominantBaseline="central"
                            fill={ROUTE_COLOR}
                          >
                            {fitLabel(articleLabel(options, hop.articleId), position.width - NODE_PAD * 2)}
                          </text>
                        </g>
                      ) : (
                        <rect
                          x={position.x - 3}
                          y={position.y - 3}
                          width={position.width + 6}
                          height={position.height + 6}
                          rx={8}
                          fill="none"
                          stroke={ROUTE_COLOR}
                          strokeWidth={3}
                        />
                      )}
                      {index > 0 ? (
                        <g>
                          <circle cx={position.x} cy={position.y + position.height / 2} r={8} fill={ROUTE_COLOR} stroke="#ffffff" strokeWidth={1.5} />
                          <text
                            className="step-route-index"
                            x={position.x}
                            y={position.y + position.height / 2}
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill="#ffffff"
                          >
                            {index}
                          </text>
                        </g>
                      ) : null}
                    </g>
                  )
                })}
              </g>
            ) : null}
          </g>
          </g>
          <g className="step-header-layer" aria-hidden="true">
            <rect x={0} y={0} width={size.width} height={HEADER_HEIGHT} fill="#fbfdff" />
            {layout.orderedColumns.map((column, index) => {
              const x = 32 + index * COLUMN_WIDTH
              const sx = transform.applyX(x)
              const sLeft = transform.applyX(x - 14)
              if (sx < -60 || sx > size.width + 60) return null
              return (
                <g key={`header-${column.step}`}>
                  <line className="step-column-line" x1={sLeft} x2={sLeft} y1={HEADER_HEIGHT - 10} y2={HEADER_HEIGHT} />
                  <text className="step-column-label" x={sx} y={24}>Step {column.step}</text>
                </g>
              )
            })}
            <line x1={0} x2={size.width} y1={HEADER_HEIGHT - 0.5} y2={HEADER_HEIGHT - 0.5} stroke="#dde5ec" />
          </g>
        </svg>

        <div className={`step-minimap-wrap${showMinimap ? '' : ' is-collapsed'}`}>
            <button
              type="button"
              className="step-minimap-toggle"
              aria-expanded={showMinimap}
              onClick={() => setShowMinimap((current) => !current)}
              title={showMinimap ? 'Collapse the minimap' : 'Show the minimap'}
            >
              Map {showMinimap ? '▾' : '▸'}
            </button>
            {showMinimap ? (
            <svg
              className="step-minimap"
              width={minimap.width}
              height={minimap.height}
              viewBox={`0 0 ${minimap.width} ${minimap.height}`}
              role="img"
              aria-label="Overview minimap. Click or drag inside the minimap to move the visible area."
              onPointerDown={handleMinimapPointerDown}
              onPointerMove={handleMinimapPointerMove}
              onPointerUp={handleMinimapPointerUp}
              onPointerCancel={handleMinimapPointerUp}
            >
              <defs>
                <pattern id="minimap-final-stripes" patternUnits="userSpaceOnUse" width="4" height="4" patternTransform="rotate(45)">
                  <rect width="4" height="4" fill="#e6eaee" />
                  <line x1="0" y1="0" x2="0" y2="4" stroke="#6f6a86" strokeWidth="2" />
                </pattern>
              </defs>
              {data.nodes.map((node) => {
                const position = layout.positions.get(node.key)
                if (!position) {
                  return null
                }
                return (
                  <rect
                    key={node.key}
                    className={`step-minimap-node${node.step === 0 && node.articleId === startId ? ' is-start' : ''}${node.articleId === targetId ? ' is-target' : ''}${showFinalNodesOnly && finalNodeKeys.has(node.key) && !(node.step === 0 && node.articleId === startId) && node.articleId !== targetId ? ' is-final' : ''}`}
                    x={position.x * minimap.scale}
                    y={position.y * minimap.scale}
                    width={Math.max(1.5, position.width * minimap.scale)}
                    height={Math.max(1, position.height * minimap.scale)}
                    rx={0.8}
                  />
                )
              })}
              {minimapViewport ? (
                <rect
                  className="step-minimap-viewport"
                  x={minimapViewport.x}
                  y={minimapViewport.y}
                  width={Math.max(2, minimapViewport.width)}
                  height={Math.max(2, minimapViewport.height)}
                  rx={1.5}
                />
              ) : null}
            </svg>
            ) : null}
        </div>

        {tooltip ? (
          <div className="graph-tooltip" style={{ left: tooltip.left, top: tooltip.top }}>
            <strong>{tooltip.title}</strong>
            <span className="graph-tooltip-subtitle">{tooltip.subtitle}</span>
            {tooltip.lines.map((line, index) => <span key={`${index}-${line}`}>{line}</span>)}
          </div>
        ) : null}
      </div>

      {drawerOpen ? (
          <aside className="graph-drawer" aria-label="Selection details">
            <div className="graph-drawer-bar">
              <span>{selectedOccurrences.length > 1 ? `${selectedOccurrences.length} selected occurrences` : 'Selection'}</span>
              <div className="graph-drawer-bar-actions">
                <button type="button" className="text-button" onClick={clearSelection}>Clear all</button>
              </div>
            </div>

            {selectedOccurrences.length > 0 ? (
              <div className="selection-constraints" aria-label="Selected occurrence constraints">
                <p className="selection-constraints-hint">Matching sessions must pass through all selected occurrences (intersection). Click a node to replace; Ctrl/Cmd-click to add or remove.</p>
                <ul className="selection-constraint-list">
                  {selectedOccurrences.map((occurrence) => (
                    <li key={occurrence.key} className="selection-constraint-chip">
                      <span>{articleLabel(options, occurrence.articleId)} <small>step {occurrence.step}</small></span>
                      <button
                        type="button"
                        className="chip-remove"
                        aria-label={`Remove ${articleLabel(options, occurrence.articleId)} step ${occurrence.step}`}
                        onClick={() => onChangeSelectedOccurrences(selectedOccurrences.filter((item) => item.key !== occurrence.key))}
                      >x</button>
                    </li>
                  ))}
                </ul>
                <p className="selection-constraints-summary">
                  <strong>{inspectedSessionIds.length.toLocaleString()}</strong> matching session{inspectedSessionIds.length === 1 ? '' : 's'}
                  {inspectedRouteSessionId ? <span> . Inspecting 1 route</span> : null}
                </p>
              </div>
            ) : null}

            {inspectedRouteSessionId && recordById.get(inspectedRouteSessionId) ? (
              <div className="inspected-route-card">
                <div className="inspected-route-header">
                  <strong>Individual route</strong>
                  <button type="button" className="text-button" onClick={() => onInspectRoute(null)}>Back to matching routes</button>
                </div>
                {(() => {
                  const rec = recordById.get(inspectedRouteSessionId)!
                  const arts = parseArticleIds(rec.rawStepArticles)
                  return (
                    <>
                      <p className="inspected-route-seq">{arts.map((id) => articleLabel(options, id)).join(' -> ')}</p>
                      <dl className="node-context-metrics">
                        <div><dt>Outcome</dt><dd>{rec.status}</dd></div>
                        <div><dt>Actions</dt><dd>{rec.rawLength}</dd></div>
                        <div><dt>Back clicks</dt><dd>{rec.backClicks}</dd></div>
                        <div><dt>Revisits</dt><dd>{rec.effectiveRevisits}</dd></div>
                      </dl>
                      <p className="node-context-help">Action types are preserved in the graph: forward (solid neutral), back (purple dotted). Revisited articles are marked with an amber dot at the destination occurrence.</p>
                    </>
                  )
                })()}
              </div>
            ) : (
              <>
                {inspectedNode && selectedOccurrences.length === 1 ? (
                  <ExploreNodeInspector
                    node={inspectedNode}
                    options={options}
                    records={records}
                    totalFilteredSessions={data.totalSessions}
                    articleIdentifiers={articleIdentifiers}
                    articleOutLinks={articleOutLinks}
                    articleCategories={articleCategories}
                    articleTextWordCount={articleTextWordCount}
                    targetId={targetId}
                    distances={distances}
                    identifierToId={linkGraph.idByIdentifier}
                    shortestRouteFromHere={shortestRouteFromHere}
                    showShortestRouteFromHere={showShortestRouteFromHere}
                    onToggleShortestRouteFromHere={() => {
                      setShowShortestRouteFromHere((current) => {
                        const next = !current
                        if (next) {
                          setShowShortestRoutes(false)
                        }
                        return next
                      })
                    }}
                    hoveredDestinationIdentifier={hoveredDestinationIdentifier}
                    onHoverDestination={setPanelHoveredDestinationId}
                    onSelectDestination={(identifier) => {
                      const destinationId = linkGraph.idByIdentifier.get(identifier)
                      if (destinationId !== undefined) {
                        selectOccurrence(inspectedNode.step + 1, destinationId, true)
                      }
                    }}
                  />
                ) : null}
                {selectedOccurrences.length > 1 ? (
                  <p className="node-context-help">Multiple occurrences selected. Statistics below are computed over the matching-session subset only.</p>
                ) : null}
                <ExploreSessionInspector
                  title={inspectedSessionTitle}
                  sessionIds={inspectedSessionIds}
                  options={options}
                  recordsById={recordById}
                  highlightedSessionId={inspectedRouteSessionId ?? highlightedSessionId}
                  isOpen={true}
                  onToggle={() => {}}
                  onSelectSession={(sessionId) => { onInspectRoute(sessionId); selectSession(sessionId) }}
                  onSendSessionToCompare={onSendSessionToCompare}
                />
                {inspectedSessionIds.length === 0 && selectedOccurrences.length > 0 ? (
                  <p className="selection-empty">No sessions pass through all selected occurrences under the current filters.</p>
                ) : null}
                {singleSelection && (
                  <div className="hyperlink-table-section" style={{ overflow: 'auto', maxHeight: '400px' }}>
                    <h4 className="section-header">Available outgoing hyperlinks</h4>
                    {articleOutLinksForSelection === null ? (
                      <p className="node-context-help">Outgoing hyperlink data is unavailable.</p>
                    ) : (
                      <table className="hyperlink-table">
                        <thead>
                          <tr>
                            <th>Article</th>
                            <th>Remaining distance</th>
                            <th>Distance change</th>
                            <th>Finished</th>
                            <th>Unfinished</th>
                            <th>Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {tableRows.map((row) => (
                            <tr key={row.targetIdentifier}>
                              <td>{row.targetLabel}</td>
                              <td>
                                {row.targetDistance !== null
                                  ? `${row.targetDistance} ${row.targetDistance === 1 ? 'click' : 'clicks'}`
                                  : 'unreachable or unavailable'}
                              </td>
                              <td>
                                {row.distanceChange !== null
                                  ? `${row.distanceChange > 0 ? '+' : ''}${row.distanceChange} ${row.distanceChange === 1 ? 'click' : 'clicks'}`
                                  : 'unknown'}
                              </td>
                              <td>{row.finishedCount}</td>
                              <td>{row.unfinishedCount}</td>
                              <td>{row.totalObserved}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}
              </>
            )}
          </aside>
        ) : null}
      </div>

      
      <div className="graph-footer" style={{ flexShrink: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 16 }}>
        <div
          className="graph-legend"
          aria-label="Diagram legend"
          style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 16px', flex: '1 1 auto', whiteSpace: 'nowrap' }}
        >
          <div className="legend-row" style={{ display: 'contents' }}>
            <span><i className="legend-line legend-forward" /> Forward hyperlink</span>
            <span>
              <i className="legend-dot legend-revisit-node" /> Revisited article
            </span>
            <span>
              <i className="legend-line legend-back" />
              <svg width={9} height={10} viewBox="-4 -5 8 10" aria-hidden="true" style={{ verticalAlign: 'middle' }}>
                <polygon className="step-node-badge is-back" points="-3.6,0 3,-3.8 3,3.8" />
              </svg>
              {' '}Back click
            </span>
            <span><i className="legend-line legend-highlight" /> Selected session</span>
            {showShortestRoutes ? (
              <>
                <span><i className="legend-line legend-shortest-observed" /> Observed shortest-route transition</span>
                <span><i className="legend-line legend-shortest-theoretical" /> Theoretical-only transition</span>
                <span>
                  <svg width={22} height={14} viewBox="0 0 22 14" aria-hidden="true" style={{ verticalAlign: 'middle' }}>
                    <rect x={1.5} y={1.5} width={19} height={11} rx={3} fill="#f4f7f9" stroke={ROUTE_COLOR} strokeWidth={1.6} strokeDasharray="3 2" />
                  </svg>
                  {' '}Theoretical-only occurrence
                </span>
              </>
            ) : null}
            <span><LegendRoleIcon role="start" /> Start</span>
            <span><LegendRoleIcon role="target" /> Target</span>
            {showFinalNodesOnly ? (
              <span>
                <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true" style={{ verticalAlign: 'middle' }}>
                  <defs>
                    <pattern id="legend-final-stripes" patternUnits="userSpaceOnUse" width="4" height="4" patternTransform="rotate(45)">
                      <rect width="4" height="4" fill="#eef2f5" />
                      <line x1="0" y1="0" x2="0" y2="4" stroke="#6f6a86" strokeWidth="2" />
                    </pattern>
                  </defs>
                  <rect x="1" y="1" width="12" height="12" rx="2" fill="url(#legend-final-stripes)" stroke="#8a94a0" />
                </svg>
                {' '}Final node (no outgoing transitions)
              </span>
            ) : null}
          </div>
          <div className="legend-row" style={{ display: 'contents' }}>
            <span className="legend-edge-scale" aria-label="Continuous edge thickness by distinct sessions">
              <span className="legend-scale-title">Edge sessions (√)</span>
              {edgeSamples.map((sample) => (
                <span key={sample.count} className="legend-edge-sample">
                  <i style={{ borderTopWidth: `${sample.width.toFixed(2)}px` }} />
                  <small>{sample.count}</small>
                </span>
              ))}
            </span>
            <span className="legend-scale" aria-label={colorLegendAria}>
              <span className="legend-scale-title">
                {colorLegend.title}
                {' '}
                ({colorLegend.mapping === 'sqrt' ? '√' : 'linear'})
              </span>
              {colorLegend.domainMax > colorLegend.domainMin ? (
                <>
                  <small>{colorLegend.minLabel}</small>
                  <i className="legend-gradient" style={{ background: nodeLegendGradient }} />
                  <small>{colorLegend.maxLabel}</small>
                </>
              ) : (
                <>
                  <i
                    className="legend-gradient is-single"
                    style={{ background: nodeColorFromFraction(colorPalette, 0) }}
                  />
                  <small>
                    {colorLegend.minLabel}
                    {' '}
                    {colorLegend.unit}
                  </small>
                </>
              )}
              {colorLegend.missingLabel ? (
                <span className="legend-missing">
                  <i style={{ background: NODE_MISSING_COLOR }} />
                  <small>{colorLegend.missingLabel}</small>
                </span>
              ) : null}
            </span>
            {colorMode === 'completion' && completionFilterMessage ? (
              <span className="legend-filter-note">{completionFilterMessage}</span>
            ) : null}
          </div>
        </div>

        <div className="graph-status-line" aria-live="polite" style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>
          <span>
            {data.nodes.length.toLocaleString()} positions
            {' · '}
            {data.links.length.toLocaleString()} transitions
          </span>
          {lastVisibleStep < data.totalStepCount - 1 ? (
            <span>Steps 0–{lastVisibleStep} of 0–{data.totalStepCount - 1}</span>
          ) : null}
          {data.omittedLinkCount > 0 || data.omittedNodeCount > 0 ? (
            <span className="graph-status-omitted">
              Hidden by display filter: {data.omittedLinkCount.toLocaleString()} transitions,
              {' '}{data.omittedNodeCount.toLocaleString()} positions
            </span>
          ) : null}
          {highlightedPath ? (
            <span className={highlightedPathComplete ? 'graph-status-path' : 'graph-status-path is-warning'}>
              Session {highlightedPath.sessionId}
              {highlightedPathComplete ? '' : ' (partly hidden by display filter)'}
            </span>
          ) : null}
        </div>
      </div>
    </section>
  )
}