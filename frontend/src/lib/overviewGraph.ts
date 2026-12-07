import type { GraphEdgeKind, SessionRecord } from '../types.js'
import { parseArticleIds } from './sessionRecords.js'

export type OverviewScope =
  | 'global'
  | 'direct'
  | 'start_from'
  | 'targeting'
  | 'visiting'

export type Direction = 'out' | 'in' | 'both'
export type OutcomeFilter = 'all' | 'finished' | 'unfinished'
export type TransitionMetric = 'sessions' | 'occurrences'

export interface OverviewConfig {
  scope: OverviewScope
  selectedArticleId: number | null
  direction: Direction
  outcome: OutcomeFilter
  minTransition: number
  transitionMetric: TransitionMetric
  maxNodes: number
  neighborhoodDepth: number
}

export interface OverviewNode {
  articleId: number
  visitCount: number
  sessionCount: number
  startCount: number
  targetCount: number
  backtrackCount: number
  revisitCount: number
  unfinishedEndpointCount: number
  inDegree: number
  outDegree: number
  inStructural: number
  outStructural: number
}

export interface OverviewEdge {
  key: string
  source: number
  target: number
  occurrences: number
  sessionCount: number
}

export interface OverviewGraph {
  nodes: OverviewNode[]
  edges: OverviewEdge[]
  sessionCount: number
  totalNodesBeforeReduction: number
  totalEdgesBeforeReduction: number
  reductionNote: string
}

export interface ArticleRankingRow {
  articleId: number
  intermediateVisits: number
  totalVisits: number
  uniqueSessions: number
  backtrackCount: number
  backtrackRate: number
  revisitCount: number
  revisitRate: number
  startCount: number
  targetCount: number
  unfinishedEndpointCount: number
}

interface EdgeAgg { occurrences: number; sessions: Set<string> }
interface NodeAgg {
  visitCount: number; sessions: Set<string>; startCount: number; targetCount: number;
  backtrackCount: number; revisitCount: number; unfinishedEndpointCount: number;
}

export function reconstructTransitions(record: SessionRecord): { fromId: number; toId: number; kind: GraphEdgeKind }[] {
  const articles = parseArticleIds(record.rawStepArticles)
  const kinds = record.rawActionKinds.split('')
  const history: number[] = []
  const events: { fromId: number; toId: number; kind: GraphEdgeKind }[] = []
  for (let i = 0; i < kinds.length; i += 1) {
    const code = kinds[i]
    const observed = articles[i]
    if (code === 'b') {
      const fromId = history[history.length - 1] ?? record.start
      const toId = Number.isFinite(observed) && observed >= 0 ? observed : fromId
      events.push({ fromId, toId, kind: 'back' })
      if (history.length > 1) history.pop()
      continue
    }
    if (!Number.isFinite(observed) || observed < 0) continue
    if (history.length === 0) { history.push(observed); continue }
    const fromId = history[history.length - 1]
    events.push({ fromId, toId: observed, kind: code === 'r' ? 'revisit' : 'forward' })
    history.push(observed)
  }
  return events
}

function effectivePathIds(record: SessionRecord): number[] {
  return parseArticleIds(record.effectivePath).filter((id) => id >= 0)
}

function sessionMatchesScope(record: SessionRecord, config: OverviewConfig): boolean {
  const id = config.selectedArticleId
  if (config.scope === 'global' || config.scope === 'direct' || id === null) return true
  if (config.scope === 'start_from') return record.start === id
  if (config.scope === 'targeting') return record.targetKnown && record.target === id
  // visiting
  const path = effectivePathIds(record)
  if (!path.includes(id)) return false
  return true
}

export function filterOverviewRecords(records: SessionRecord[], config: OverviewConfig): SessionRecord[] {
  return records.filter((r) => {
    if (config.outcome === 'finished' && r.status !== 'finished') return false
    if (config.outcome === 'unfinished' && r.status !== 'unfinished') return false
    return sessionMatchesScope(r, config)
  })
}

export function buildOverviewGraph(
  records: SessionRecord[],
  config: OverviewConfig,
  articleOutDegree: Array<number | null>,
): OverviewGraph {
  const scoped = filterOverviewRecords(records, config)
  const nodes = new Map<number, NodeAgg>()
  const edges = new Map<string, EdgeAgg>()

  function ensure(id: number): NodeAgg {
    let n = nodes.get(id)
    if (!n) {
      n = { visitCount: 0, sessions: new Set(), startCount: 0, targetCount: 0, backtrackCount: 0, revisitCount: 0, unfinishedEndpointCount: 0 }
      nodes.set(id, n)
    }
    return n
  }

  for (const record of scoped) {
    const path = effectivePathIds(record)
    const seenInSession = new Set<number>()
    for (let i = 0; i < path.length; i += 1) {
      const id = path[i]
      const n = ensure(id)
      n.visitCount += 1
      n.sessions.add(record.id)
      seenInSession.add(id)
      if (i === 0) n.startCount += 1
      if (i === path.length - 1) {
        n.targetCount += 1
        if (record.status === 'unfinished') n.unfinishedEndpointCount += 1
      }
    }
    // backtrack/revisit counts from reconstructed events (actual behavior)
    const events = reconstructTransitions(record)
    for (const ev of events) {
      ensure(ev.fromId)
      ensure(ev.toId)
      if (ev.kind === 'back') ensure(ev.fromId).backtrackCount += 1
      if (ev.kind === 'revisit') ensure(ev.toId).revisitCount += 1
      const key = `${ev.fromId}->${ev.toId}`
      let e = edges.get(key)
      if (!e) { e = { occurrences: 0, sessions: new Set() }; edges.set(key, e) }
      e.occurrences += 1
      e.sessions.add(record.id)
    }
    // ensure start/target present even if path odd
    if (record.start >= 0) ensure(record.start).sessions.add(record.id)
    if (record.target >= 0) ensure(record.target).sessions.add(record.id)
    void seenInSession
  }

  const allEdges: OverviewEdge[] = [...edges.entries()].map(([key, e]) => {
    const [s, t] = key.split('->').map(Number)
    return { key, source: s, target: t, occurrences: e.occurrences, sessionCount: e.sessions.size }
  })

  const min = Math.max(1, config.minTransition)
  const metricValue = (e: OverviewEdge) => config.transitionMetric === 'occurrences' ? e.occurrences : e.sessionCount
  let filteredEdges = allEdges.filter((e) => metricValue(e) >= min)

  // direct neighborhood scope: operate on graph relationships around selected article
  if (config.scope === 'direct' && config.selectedArticleId !== null) {
    const center = config.selectedArticleId
    filteredEdges = filteredEdges.filter((e) => {
      if (config.direction === 'out') return e.source === center
      if (config.direction === 'in') return e.target === center
      return e.source === center || e.target === center
    })
  }

  // neighborhood expansion: include nodes reachable within N hops from the selected article
  if (config.scope === 'direct' && config.selectedArticleId !== null && config.neighborhoodDepth > 1) {
    const center = config.selectedArticleId
    const depth = config.neighborhoodDepth
    // Build adjacency from filtered edges (respecting direction)
    const adjacency = new Map<number, Set<number>>() // source -> targets
    const reverseAdjacency = new Map<number, Set<number>>() // target -> sources
    for (const e of filteredEdges) {
      if (config.direction === 'out' || config.direction === 'both') {
        if (!adjacency.has(e.source)) adjacency.set(e.source, new Set())
        adjacency.get(e.source)!.add(e.target)
      }
      if (config.direction === 'in' || config.direction === 'both') {
        if (!reverseAdjacency.has(e.target)) reverseAdjacency.set(e.target, new Set())
        reverseAdjacency.get(e.target)!.add(e.source)
      }
    }
    // BFS to find nodes within `depth` hops from center
    const reached = new Set<number>([center])
    let frontier = new Set<number>([center])
    for (let hop = 1; hop < depth; hop += 1) {
      const nextFrontier = new Set<number>()
      for (const id of frontier) {
        // Outgoing neighbors
        if (adjacency.has(id)) {
          for (const neighbor of adjacency.get(id)!) {
            if (!reached.has(neighbor)) {
              reached.add(neighbor)
              nextFrontier.add(neighbor)
            }
          }
        }
        // Incoming neighbors
        if (reverseAdjacency.has(id)) {
          for (const neighbor of reverseAdjacency.get(id)!) {
            if (!reached.has(neighbor)) {
              reached.add(neighbor)
              nextFrontier.add(neighbor)
            }
          }
        }
      }
      frontier = nextFrontier
      if (frontier.size === 0) break
    }
    // Re-filter edges to keep only those within reached set
    filteredEdges = filteredEdges.filter((e) => reached.has(e.source) && reached.has(e.target))
  }

  // node selection by importance (sessionCount) then cap
  const nodeImportance = new Map<number, number>()
  for (const n of nodes.entries()) nodeImportance.set(n[0], n[1].sessions.size)
  // ensure nodes touched by filtered edges are considered; also isolated nodes with visits
  const edgeNodeIds = new Set<number>()
  for (const e of filteredEdges) { edgeNodeIds.add(e.source); edgeNodeIds.add(e.target) }

  let candidateIds = [...nodes.keys()].filter((id) => edgeNodeIds.has(id) || nodeImportance.get(id)! > 0)
  candidateIds.sort((a, b) => (nodeImportance.get(b)! - nodeImportance.get(a)!) || (nodes.get(b)!.visitCount - nodes.get(a)!.visitCount) || a - b)

  const required = new Set<number>()
  if (config.selectedArticleId !== null && config.selectedArticleId >= 0) required.add(config.selectedArticleId)

  const maxNodes = config.maxNodes > 0 ? config.maxNodes : candidateIds.length + required.size
  const kept = new Set<number>(required)
  // Add top candidates respecting the maxNodes limit (including required articles)
  for (const id of candidateIds) {
    if (kept.size >= maxNodes) break
    kept.add(id)
  }
  // In direct mode, also keep neighbors from filtered edges, but respect maxNodes
  if (config.scope === 'direct' && config.selectedArticleId !== null) {
    const center = config.selectedArticleId
    // First ensure the center is kept, then add neighbors
    const neighborEdges = filteredEdges.filter((e) => e.source === center || e.target === center)
    for (const e of neighborEdges) {
      if (kept.size >= maxNodes) break
      kept.add(e.source)
      kept.add(e.target)
    }
  }

  const finalEdges = filteredEdges.filter((e) => kept.has(e.source) && kept.has(e.target))
  // drop isolated nodes except required
  const connected = new Set<number>()
  for (const e of finalEdges) { connected.add(e.source); connected.add(e.target) }
  for (const id of required) connected.add(id)
  const finalNodeIds = [...kept].filter((id) => connected.has(id) || required.has(id))

  const inDeg = new Map<number, number>()
  const outDeg = new Map<number, number>()
  for (const e of finalEdges) {
    outDeg.set(e.source, (outDeg.get(e.source) ?? 0) + 1)
    inDeg.set(e.target, (inDeg.get(e.target) ?? 0) + 1)
  }

  const finalNodes: OverviewNode[] = finalNodeIds.map((id) => {
    const n = nodes.get(id)!
    return {
      articleId: id,
      visitCount: n.visitCount,
      sessionCount: n.sessions.size,
      startCount: n.startCount,
      targetCount: n.targetCount,
      backtrackCount: n.backtrackCount,
      revisitCount: n.revisitCount,
      unfinishedEndpointCount: n.unfinishedEndpointCount,
      inDegree: inDeg.get(id) ?? 0,
      outDegree: outDeg.get(id) ?? 0,
      inStructural: 0,
      outStructural: typeof articleOutDegree[id] === 'number' ? (articleOutDegree[id] as number) : 0,
    }
  }).sort((a, b) => b.sessionCount - a.sessionCount || b.visitCount - a.visitCount || a.articleId - b.articleId)

  const noteParts: string[] = []
  noteParts.push(`min ${config.transitionMetric === 'occurrences' ? 'occurrences' : 'sessions'} >= ${min}`)
  if (config.maxNodes > 0) noteParts.push(`top ${config.maxNodes} nodes by unique sessions`)
  if (config.scope === 'direct') {
    noteParts.push(`direct ${config.direction} neighborhood`)
    if (config.neighborhoodDepth > 1) noteParts.push(`expanded ${config.neighborhoodDepth} hops`)
  }

  return {
    nodes: finalNodes,
    edges: finalEdges,
    sessionCount: scoped.length,
    totalNodesBeforeReduction: nodes.size,
    totalEdgesBeforeReduction: allEdges.length,
    reductionNote: noteParts.join('; '),
  }
}

export function buildArticleRanking(
  records: SessionRecord[],
  config: OverviewConfig,
): ArticleRankingRow[] {
  const scoped = filterOverviewRecords(records, config)
  const map = new Map<number, { visitCount: number; sessions: Set<string>; startCount: number; targetCount: number; backtrackCount: number; revisitCount: number; unfinishedEndpointCount: number; intermediateVisits: number }>()
  function ensure(id: number) {
    let n = map.get(id)
    if (!n) { n = { visitCount: 0, sessions: new Set(), startCount: 0, targetCount: 0, backtrackCount: 0, revisitCount: 0, unfinishedEndpointCount: 0, intermediateVisits: 0 }; map.set(id, n) }
    return n
  }
  for (const record of scoped) {
    const path = effectivePathIds(record)
    for (let i = 0; i < path.length; i += 1) {
      const id = path[i]
      const n = ensure(id)
      n.visitCount += 1
      n.sessions.add(record.id)
      if (i === 0) n.startCount += 1
      if (i === path.length - 1) {
        n.targetCount += 1
        if (record.status === 'unfinished') n.unfinishedEndpointCount += 1
      } else if (i > 0) {
        n.intermediateVisits += 1
      }
    }
    const events = reconstructTransitions(record)
    for (const ev of events) {
      if (ev.kind === 'back') ensure(ev.fromId).backtrackCount += 1
      if (ev.kind === 'revisit') ensure(ev.toId).revisitCount += 1
    }
  }
  return [...map.entries()].map(([articleId, n]) => {
    const denom = n.visitCount || 1
    return {
      articleId,
      intermediateVisits: n.intermediateVisits,
      totalVisits: n.visitCount,
      uniqueSessions: n.sessions.size,
      backtrackCount: n.backtrackCount,
      backtrackRate: n.backtrackCount / denom,
      revisitCount: n.revisitCount,
      revisitRate: n.revisitCount / denom,
      startCount: n.startCount,
      targetCount: n.targetCount,
      unfinishedEndpointCount: n.unfinishedEndpointCount,
    }
  })
}

export function edgeMetricValue(edge: OverviewEdge, metric: TransitionMetric): number {
  return metric === 'occurrences' ? edge.occurrences : edge.sessionCount
}
