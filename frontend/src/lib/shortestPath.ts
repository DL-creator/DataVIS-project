export interface LinkGraph {
  forward: number[][]
  reverse: number[][]
  idByIdentifier: Map<string, number>
}

export interface TargetDistances {
  targetId: number | null
  distance: Array<number | null>
  next: Array<number | null>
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

  const forward: number[][] = articleIdentifiers.map((_identifier, sourceId) => {
    const links = articleOutLinks[sourceId] ?? null
    if (!links) {
      return []
    }
    const targets = new Set<number>()
    for (const identifier of links) {
      const targetId = idByIdentifier.get(identifier)
      if (targetId !== undefined && targetId !== sourceId) {
        targets.add(targetId)
      }
    }
    return [...targets].sort((left, right) => left - right)
  })

  const reverse: number[][] = articleIdentifiers.map(() => [])
  forward.forEach((targets, sourceId) => {
    for (const targetId of targets) {
      reverse[targetId].push(sourceId)
    }
  })

  return { forward, reverse, idByIdentifier }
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
