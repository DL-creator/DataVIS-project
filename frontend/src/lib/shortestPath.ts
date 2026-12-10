export interface LinkGraph {
  forward: number[][]
  reverse: number[][]
  outgoingTargets: Array<Array<number | null> | null>
  idByIdentifier: Map<string, number>
}

export interface TargetDistances {
  targetId: number | null
  distance: Array<number | null>
  next: Array<number | null>
}

export interface NavigationOpportunityMetrics {
  outDegree: number | null
  remainingDistance: number | null
  progressLinkCount: number | null
  progressShare: number | null
}

export type DistanceClassification =
  | 'closer'
  | 'same'
  | 'further'
  | 'unreachable'
  | 'unknown'

/**
 * Build a directed adjacency list from the original Wikispeedia link graph.
 * Destinations that are not part of the exported article dictionary are ignored,
 * because they cannot be resolved to an article id.
 */
export function buildLinkGraph(
  articleIdentifiers: string[],
  articleOutLinks: Array<string[] | null>,
): LinkGraph {
  const idByIdentifier = new Map<string, number>()
  articleIdentifiers.forEach((identifier, id) => {
    idByIdentifier.set(identifier, id)
  })

  const outgoingTargets: Array<Array<number | null> | null> = articleIdentifiers.map((_identifier, sourceId) => {
    const links = articleOutLinks[sourceId] ?? null
    if (links === null) {
      return null
    }
    return [...new Set(links)].map((identifier) => idByIdentifier.get(identifier) ?? null)
  })

  const forward: number[][] = outgoingTargets.map((targets, sourceId) => {
    const resolvedTargets = new Set<number>()
    for (const targetId of targets ?? []) {
      if (targetId !== null && targetId !== sourceId) {
        resolvedTargets.add(targetId)
      }
    }
    return [...resolvedTargets].sort((left, right) => left - right)
  })

  const reverse: number[][] = articleIdentifiers.map(() => [])
  forward.forEach((targets, sourceId) => {
    for (const targetId of targets) {
      reverse[targetId].push(sourceId)
    }
  })

  return { forward, reverse, outgoingTargets, idByIdentifier }
}

/**
 * Run one reverse breadth-first search from the target. The resulting `next`
 * array points from every reachable article to its next hop toward the target,
 * so a single traversal also yields a valid shortest route from any article.
 */
export function distancesToTarget(
  graph: LinkGraph,
  targetId: number | null,
): TargetDistances {
  const distance: Array<number | null> = graph.forward.map(() => null)
  const next: Array<number | null> = graph.forward.map(() => null)
  if (targetId === null || targetId < 0 || targetId >= graph.forward.length) {
    return { targetId: null, distance, next }
  }

  distance[targetId] = 0
  const queue: number[] = [targetId]
  let head = 0
  while (head < queue.length) {
    const current = queue[head]
    head += 1
    const currentDistance = distance[current] ?? 0
    for (const predecessor of graph.reverse[current]) {
      if (distance[predecessor] !== null) {
        continue
      }
      distance[predecessor] = currentDistance + 1
      next[predecessor] = current
      queue.push(predecessor)
    }
  }

  return { targetId, distance, next }
}

export function navigationOpportunityMetrics(
  graph: LinkGraph,
  distances: TargetDistances,
  sourceId: number,
): NavigationOpportunityMetrics {
  const outgoingTargets = graph.outgoingTargets[sourceId] ?? null
  const remainingDistance = distances.distance[sourceId] ?? null
  const outDegree = outgoingTargets?.length ?? null

  if (outgoingTargets === null || remainingDistance === null) {
    return { outDegree, remainingDistance, progressLinkCount: null, progressShare: null }
  }
  if (outgoingTargets.length === 0) {
    return { outDegree, remainingDistance, progressLinkCount: 0, progressShare: null }
  }

  const progressLinkCount = outgoingTargets.filter((targetId) => {
    if (targetId === null) {
      return false
    }
    const targetDistance = distances.distance[targetId] ?? null
    return targetDistance !== null && targetDistance < remainingDistance
  }).length

  return {
    outDegree,
    remainingDistance,
    progressLinkCount,
    progressShare: progressLinkCount / outgoingTargets.length,
  }
}

export function shortestPathFrom(
  distances: TargetDistances,
  sourceId: number,
): number[] | null {
  if (
    sourceId < 0
    || sourceId >= distances.distance.length
    || distances.distance[sourceId] === null
  ) {
    return null
  }

  const path: number[] = [sourceId]
  let current = sourceId
  const guard = distances.distance.length + 1
  for (let step = 0; step < guard; step += 1) {
    const hop = distances.next[current]
    if (hop === null) {
      break
    }
    path.push(hop)
    current = hop
    if (current === distances.targetId) {
      return path
    }
  }
  return path[path.length - 1] === distances.targetId ? path : null
}

export function classifyDistance(
  sourceDistance: number | null,
  destinationDistance: number | null,
): DistanceClassification {
  if (destinationDistance === null) {
    return 'unreachable'
  }
  if (sourceDistance === null) {
    return 'unknown'
  }
  if (destinationDistance < sourceDistance) {
    return 'closer'
  }
  if (destinationDistance === sourceDistance) {
    return 'same'
  }
  return 'further'
}

export interface SourceDistances {
  sourceId: number | null
  distance: Array<number | null>
}

/**
 * Run one forward breadth-first search from the source. Used together with the
 * reverse distances to decide which directed hyperlinks can lie on a shortest
 * route from the source to the target.
 */
export function distancesFromSource(
  graph: LinkGraph,
  sourceId: number | null,
): SourceDistances {
  const distance: Array<number | null> = graph.forward.map(() => null)
  if (sourceId === null || sourceId < 0 || sourceId >= graph.forward.length) {
    return { sourceId: null, distance }
  }

  distance[sourceId] = 0
  const queue: number[] = [sourceId]
  let head = 0
  while (head < queue.length) {
    const current = queue[head]
    head += 1
    const currentDistance = distance[current] ?? 0
    for (const neighbour of graph.forward[current]) {
      if (distance[neighbour] !== null) {
        continue
      }
      distance[neighbour] = currentDistance + 1
      queue.push(neighbour)
    }
  }

  return { sourceId, distance }
}

export interface ShortestPathEdge {
  from: number
  to: number
  fromStep: number
  toStep: number
}

export type ShortestPathSubgraphStatus = 'ok' | 'target' | 'unreachable' | 'unknown'

export interface ShortestPathSubgraph {
  status: ShortestPathSubgraphStatus
  distance: number | null
  /** Article ids grouped by their shortest distance (theoretical step) from the source. */
  nodesByStep: Map<number, number[]>
  /** Every directed hyperlink that lies on at least one shortest route. */
  edges: ShortestPathEdge[]
  /** All article ids that occur on at least one shortest route. */
  nodeIds: number[]
  /** Number of distinct shortest routes, counted over the subgraph's DAG. */
  pathCount: bigint | null
}

function emptyShortestSubgraph(
  status: ShortestPathSubgraphStatus,
  distance: number | null = null,
): ShortestPathSubgraph {
  return {
    status,
    distance,
    nodesByStep: new Map<number, number[]>(),
    edges: [],
    nodeIds: [],
    pathCount: status === 'target' ? 1n : null,
  }
}

/**
 * Build the layered shortest-path subgraph rather than enumerating complete
 * paths. A directed edge (u, v) belongs to a shortest route when
 *   d(s, u) + 1 + d(v, t) = d(s, t).
 * Distances are measured on the original directed hyperlink graph, so the
 * result is independent of the currently filtered observed navigation graph.
 */
export function buildShortestPathSubgraph(
  graph: LinkGraph,
  sourceId: number | null,
  targetId: number | null,
): ShortestPathSubgraph {
  if (
    sourceId === null || targetId === null
    || sourceId < 0 || targetId < 0
    || sourceId >= graph.forward.length || targetId >= graph.forward.length
  ) {
    return emptyShortestSubgraph('unknown')
  }
  if (sourceId === targetId) {
    const only = emptyShortestSubgraph('target', 0)
    only.nodesByStep.set(0, [sourceId])
    only.nodeIds = [sourceId]
    return only
  }

  const toTarget = distancesToTarget(graph, targetId)
  const distance = toTarget.distance[sourceId]
  if (distance === null) {
    return emptyShortestSubgraph('unreachable')
  }
  const fromSource = distancesFromSource(graph, sourceId)

  const nodeSet = new Set<number>()
  const nodesByStep = new Map<number, number[]>()
  for (let id = 0; id < graph.forward.length; id += 1) {
    const from = fromSource.distance[id]
    const to = toTarget.distance[id]
    if (from === null || to === null || from + to !== distance) {
      continue
    }
    nodeSet.add(id)
    const group = nodesByStep.get(from) ?? []
    group.push(id)
    nodesByStep.set(from, group)
  }

  const edges: ShortestPathEdge[] = []
  for (const id of nodeSet) {
    const from = fromSource.distance[id]
    if (from === null) {
      continue
    }
    for (const neighbour of graph.forward[id]) {
      if (!nodeSet.has(neighbour)) {
        continue
      }
      const to = toTarget.distance[neighbour]
      if (to === null || from + 1 + to !== distance) {
        continue
      }
      edges.push({ from: id, to: neighbour, fromStep: from, toStep: from + 1 })
    }
  }

  // Count distinct shortest routes with a dynamic programme over the layered DAG.
  const edgesBySource = new Map<number, ShortestPathEdge[]>()
  for (const edge of edges) {
    const group = edgesBySource.get(edge.from) ?? []
    group.push(edge)
    edgesBySource.set(edge.from, group)
  }
  const orderedIds = [...nodeSet].sort(
    (left, right) => (fromSource.distance[left] ?? 0) - (fromSource.distance[right] ?? 0),
  )
  const counts = new Map<number, bigint>()
  counts.set(sourceId, 1n)
  for (const id of orderedIds) {
    const current = counts.get(id)
    if (!current) {
      continue
    }
    for (const edge of edgesBySource.get(id) ?? []) {
      counts.set(edge.to, (counts.get(edge.to) ?? 0n) + current)
    }
  }

  for (const ids of nodesByStep.values()) {
    ids.sort((left, right) => left - right)
  }

  return {
    status: 'ok',
    distance,
    nodesByStep,
    edges,
    nodeIds: [...nodeSet].sort((left, right) => left - right),
    pathCount: counts.get(targetId) ?? null,
  }
}

export type OccurrenceRouteStatus = 'ok' | 'target' | 'unreachable' | 'unknown'

export interface OccurrenceRoute {
  status: OccurrenceRouteStatus
  articleIds: number[]
  distance: number | null
}

export function occurrenceRoute(
  distances: TargetDistances,
  sourceId: number,
  targetId: number | null,
): OccurrenceRoute {
  if (targetId === null) {
    return { status: 'unknown', articleIds: [], distance: null }
  }
  if (sourceId === targetId) {
    return { status: 'target', articleIds: [sourceId], distance: 0 }
  }
  const distance = distances.distance[sourceId] ?? null
  if (distance === null) {
    return { status: 'unreachable', articleIds: [], distance: null }
  }
  const articleIds = shortestPathFrom(distances, sourceId)
  if (!articleIds) {
    return { status: 'unreachable', articleIds: [], distance: null }
  }
  return { status: 'ok', articleIds, distance: articleIds.length - 1 }
}
