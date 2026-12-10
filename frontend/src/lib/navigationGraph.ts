import type {
  NavigationGraphConfig,
  NavigationGraphData,
  NavigationStepConfig,
  NavigationStepData,
  GraphEdgeKind,
  GraphEdgeStats,
  GraphNodeStats,
  GraphSessionEvent,
  GraphSessionRoute,
  PairCount,
  SessionRecord,
  StepColumn,
  StepLinkStats,
  StepNodeStats,
  StepPath,
  ShortestRouteInfo,
  ShortestRouteReference,
} from '../types.js'
import { parseArticleIds } from './sessionRecords.js'

export function graphEdgeKey(kind: GraphEdgeKind, fromId: number, toId: number): string {
  return `${kind}:${fromId}:${toId}`
}

export function reconstructSessionEvents(record: SessionRecord): GraphSessionEvent[] {
  const articles = parseArticleIds(record.rawStepArticles)
  const kinds = record.rawActionKinds.split('')
  const history: number[] = []
  const events: GraphSessionEvent[] = []

  for (let index = 0; index < kinds.length; index += 1) {
    const kindCode = kinds[index]
    const observedId = articles[index]

    if (kindCode === 'b') {
      const fromId = history[history.length - 1] ?? record.start
      const toId = Number.isFinite(observedId) && observedId >= 0 ? observedId : fromId
      events.push({ fromId, toId, kind: 'back', actionIndex: index })
      if (history.length > 1) {
        history.pop()
      }
      continue
    }

    if (!Number.isFinite(observedId) || observedId < 0) {
      continue
    }
    if (history.length === 0) {
      history.push(observedId)
      continue
    }

    const fromId = history[history.length - 1]
    events.push({
      fromId,
      toId: observedId,
      kind: kindCode === 'r' ? 'revisit' : 'forward',
      actionIndex: index,
    })
    history.push(observedId)
  }

  return events
}

export function buildNavigationGraph(
  records: SessionRecord[],
  config: NavigationGraphConfig,
): NavigationGraphData {
  const nodes = new Map<number, {
    stats: GraphNodeStats
    revisitSessions: Set<string>
    backFromSessions: Set<string>
    backToSessions: Set<string>
  }>()
  const edges = new Map<string, { stats: GraphEdgeStats; sessions: Set<string> }>()
  const sessionRoutes: GraphSessionRoute[] = []

  function ensureNode(articleId: number): {
    stats: GraphNodeStats
    revisitSessions: Set<string>
    backFromSessions: Set<string>
    backToSessions: Set<string>
  } {
    const existing = nodes.get(articleId)
    if (existing) {
      return existing
    }
    const created = {
      stats: {
        articleId,
        sessionCount: 0,
        visitCount: 0,
        revisitSessionCount: 0,
        backFromSessionCount: 0,
        backToSessionCount: 0,
        sessionIds: [] as string[],
      },
      revisitSessions: new Set<string>(),
      backFromSessions: new Set<string>(),
      backToSessions: new Set<string>(),
    }
    nodes.set(articleId, created)
    return created
  }

  for (const record of records) {
    const pathIds = parseArticleIds(record.effectivePath)
    const revisitFlags = record.effectiveRevisitFlags.split('')
    for (let index = 0; index < pathIds.length; index += 1) {
      const articleId = pathIds[index]
      if (articleId < 0) {
        continue
      }
      const entry = ensureNode(articleId)
      entry.stats.sessionIds.push(record.id)
      entry.stats.visitCount += 1
      if (revisitFlags[index] === '1') {
        entry.revisitSessions.add(record.id)
      }
    }

    const events = reconstructSessionEvents(record)
    sessionRoutes.push({ sessionId: record.id, events })
    for (const event of events) {
      const source = ensureNode(event.fromId)
      const target = ensureNode(event.toId)
      source.stats.sessionIds.push(record.id)
      target.stats.sessionIds.push(record.id)
      if (event.kind === 'revisit') {
        target.revisitSessions.add(record.id)
      }
      if (event.kind === 'back') {
        source.backFromSessions.add(record.id)
        target.backToSessions.add(record.id)
      }

      const key = graphEdgeKey(event.kind, event.fromId, event.toId)
      const edge = edges.get(key) ?? {
        stats: {
          key,
          fromId: event.fromId,
          toId: event.toId,
          kind: event.kind,
          sessionCount: 0,
          traversalCount: 0,
          sessionIds: [] as string[],
        },
        sessions: new Set<string>(),
      }
      edge.stats.traversalCount += 1
      if (!edge.sessions.has(record.id)) {
        edge.sessions.add(record.id)
        edge.stats.sessionIds.push(record.id)
        edge.stats.sessionCount = edge.sessions.size
      }
      edges.set(key, edge)
    }
  }

  const allNodes: GraphNodeStats[] = [...nodes.values()]
    .map((entry) => ({
      ...entry.stats,
      sessionIds: [...new Set(entry.stats.sessionIds)].sort(),
      sessionCount: new Set(entry.stats.sessionIds).size,
      revisitSessionCount: entry.revisitSessions.size,
      backFromSessionCount: entry.backFromSessions.size,
      backToSessionCount: entry.backToSessions.size,
    }))
    .sort((left, right) => (
      right.sessionCount - left.sessionCount || left.articleId - right.articleId
    ))

  const allEdges: GraphEdgeStats[] = [...edges.values()]
    .map((entry) => entry.stats)
    .sort((left, right) => (
      right.sessionCount - left.sessionCount
      || right.traversalCount - left.traversalCount
      || left.key.localeCompare(right.key)
    ))

  const minimumSessions = Math.max(1, config.minTransitionSessions)
  const frequentEdges = allEdges.filter((edge) => edge.sessionCount >= minimumSessions)
  const requiredIds = new Set(config.requiredArticleIds.filter((id) => id >= 0))
  const frequentNodes = allNodes.filter(
    (node) => node.sessionCount >= minimumSessions || requiredIds.has(node.articleId),
  )
  const visibleIds = new Set(requiredIds)
  for (const node of frequentNodes) {
    if (config.maxNodes > 0 && visibleIds.size >= config.maxNodes) {
      break
    }
    visibleIds.add(node.articleId)
  }
  const limitedNodes = frequentNodes.filter((node) => visibleIds.has(node.articleId))
  const connectedIds = new Set<number>([config.startId, config.targetId])
  for (const edge of frequentEdges) {
    if (visibleIds.has(edge.fromId) && visibleIds.has(edge.toId)) {
      connectedIds.add(edge.fromId)
      connectedIds.add(edge.toId)
    }
  }
  for (const articleId of requiredIds) {
    connectedIds.add(articleId)
  }
  const visibleNodes = limitedNodes.filter((node) => connectedIds.has(node.articleId))
  const visibleNodeIds = new Set(visibleNodes.map((node) => node.articleId))
  const visibleEdges = frequentEdges.filter(
    (edge) => visibleNodeIds.has(edge.fromId) && visibleNodeIds.has(edge.toId),
  )
  const routes = sessionRoutes
    .map((route) => ({
      sessionId: route.sessionId,
      events: route.events.filter((event) => (
        visibleNodeIds.has(event.fromId) && visibleNodeIds.has(event.toId)
      )),
    }))
    .filter((route) => route.events.length > 0)
  const startId = records[0]?.start ?? -1
  const targetId = records[0]?.target ?? -1

  return {
    nodes: visibleNodes,
    edges: visibleEdges,
    routes,
    sessionCount: records.length,
    startId,
    targetId,
    totalNodeCount: allNodes.length,
    totalEdgeCount: allEdges.length,
    omittedByFrequencyCount: allEdges.length - frequentEdges.length,
    omittedByFrequencyNodeCount: allNodes.length - frequentNodes.length,
    omittedByLimitNodeCount: frequentNodes.length - limitedNodes.length,
    omittedIsolatedNodeCount: limitedNodes.length - visibleNodes.length,
    omittedByLimitEdgeCount: frequentEdges.length - visibleEdges.length,
  }
}

export function stepNodeKey(step: number, articleId: number): string {
  return `${step}:${articleId}`
}

export function stepLinkKey(
  fromStep: number,
  fromId: number,
  toStep: number,
  toId: number,
  kind: GraphEdgeKind,
): string {
  return `${fromStep}:${fromId}>${toStep}:${toId}:${kind}`
}

interface AdjacentStepLink {
  leftIndex: number
  rightIndex: number
  leftKey: string
  rightKey: string
}

export function orderStepColumnsByBarycenter(
  columns: StepColumn[],
  links: StepLinkStats[],
  sweeps = 8,
): StepColumn[] {
  const columnIndexByStep = new Map(columns.map((column, index) => [column.step, index]))
  const neighbors = new Map<string, Map<string, number>>()
  const adjacentLinks: AdjacentStepLink[] = []

  function addNeighbor(key: string, neighborKey: string): void {
    const map = neighbors.get(key) ?? new Map<string, number>()
    map.set(neighborKey, (map.get(neighborKey) ?? 0) + 1)
    neighbors.set(key, map)
  }

  for (const link of links) {
    const fromIndex = columnIndexByStep.get(link.fromStep)
    const toIndex = columnIndexByStep.get(link.toStep)
    if (fromIndex === undefined || toIndex === undefined || Math.abs(fromIndex - toIndex) !== 1) {
      continue
    }
    const leftIsSource = fromIndex < toIndex
    adjacentLinks.push({
      leftIndex: Math.min(fromIndex, toIndex),
      rightIndex: Math.max(fromIndex, toIndex),
      leftKey: leftIsSource ? link.fromKey : link.toKey,
      rightKey: leftIsSource ? link.toKey : link.fromKey,
    })
    addNeighbor(link.fromKey, link.toKey)
    addNeighbor(link.toKey, link.fromKey)
  }

  function crossingCount(orders: string[][]): number {
    const pairsByColumns = new Map<string, AdjacentStepLink[]>()
    for (const link of adjacentLinks) {
      const key = `${link.leftIndex}:${link.rightIndex}`
      const group = pairsByColumns.get(key) ?? []
      group.push(link)
      pairsByColumns.set(key, group)
    }

    let crossings = 0
    for (const group of pairsByColumns.values()) {
      const leftRows = new Map(orders[group[0].leftIndex].map((key, index) => [key, index]))
      const rightRows = new Map(orders[group[0].rightIndex].map((key, index) => [key, index]))
      const targets = group
        .map((link) => ({
          left: leftRows.get(link.leftKey),
          right: rightRows.get(link.rightKey),
        }))
        .filter((pair): pair is { left: number; right: number } => (
          pair.left !== undefined && pair.right !== undefined
        ))
        .sort((left, right) => left.left - right.left)
        .map((pair) => pair.right)

      for (let index = 0; index < targets.length; index += 1) {
        for (let next = index + 1; next < targets.length; next += 1) {
          if (targets[index] > targets[next]) {
            crossings += 1
          }
        }
      }
    }
    return crossings
  }

  let orders = columns.map((column) => [...column.nodeKeys])
  let bestOrders = orders.map((order) => [...order])
  let bestCrossings = crossingCount(orders)

  for (let sweep = 0; sweep < sweeps; sweep += 1) {
    const forward = sweep % 2 === 0
    const sequence = orders
      .map((_, index) => index)
      .slice(forward ? 1 : 0, forward ? undefined : -1)
    if (!forward) {
      sequence.reverse()
    }

    for (const index of sequence) {
      const neighborIndex = forward ? index - 1 : index + 1
      const neighborRows = new Map(orders[neighborIndex].map((key, row) => [key, row]))
      const ordered = orders[index].map((key, currentRow) => {
        const adjacent = neighbors.get(key)
        let sum = 0
        let weight = 0
        if (adjacent) {
          for (const [neighborKey, neighborWeight] of adjacent) {
            const row = neighborRows.get(neighborKey)
            if (row === undefined) {
              continue
            }
            sum += row * neighborWeight
            weight += neighborWeight
          }
        }
        return { key, currentRow, value: weight > 0 ? sum / weight : currentRow }
      })
      ordered.sort((left, right) => left.value - right.value || left.currentRow - right.currentRow)
      orders[index] = ordered.map((item) => item.key)
    }

    const crossings = crossingCount(orders)
    if (crossings < bestCrossings) {
      bestCrossings = crossings
      bestOrders = orders.map((order) => [...order])
    }
  }

  return columns.map((column, index) => ({
    ...column,
    nodeKeys: [...bestOrders[index]],
  }))
}

interface MutableStepNode extends StepNodeStats {
  sessionIdSet: Set<string>
  finishedSessionIdSet: Set<string>
}

interface MutableStepLink extends StepLinkStats {
  sessionIdSet: Set<string>
}

function emptyArrivalKinds(): Record<GraphEdgeKind, number> {
  return { forward: 0, revisit: 0, back: 0 }
}

export function buildNavigationStepData(
  records: SessionRecord[],
  config: NavigationStepConfig,
): NavigationStepData {
  const nodes = new Map<string, MutableStepNode>()
  const links = new Map<string, MutableStepLink>()
  const requiredArticleIds = new Set(config.requiredArticleIds.filter((id) => id >= 0))
  const maxSteps = config.maxSteps !== null && config.maxSteps > 0
    ? Math.floor(config.maxSteps)
    : Number.POSITIVE_INFINITY
  let totalStepCount = 0

  function ensureNode(step: number, articleId: number): MutableStepNode {
    const key = stepNodeKey(step, articleId)
    const existing = nodes.get(key)
    if (existing) {
      return existing
    }
    const created: MutableStepNode = {
      key,
      step,
      articleId,
      sessionCount: 0,
      visitCount: 0,
      revisitCount: 0,
      backArrivalCount: 0,
      sessionIds: [],
      arrivalKinds: emptyArrivalKinds(),
      outDegree: config.outDegreeByArticle?.[articleId] ?? null,
      distanceToTarget: null,
      completionFinishedCount: 0,
      completionRate: 0,
      sessionIdSet: new Set<string>(),
      finishedSessionIdSet: new Set<string>(),
    }
    nodes.set(key, created)
    return created
  }

  for (const record of records) {
    const articles = parseArticleIds(record.rawStepArticles)
    if (articles.length === 0) {
      continue
    }
    totalStepCount = Math.max(totalStepCount, articles.length)
    const rawDistances = Array.isArray(record.rawStepDistances) ? record.rawStepDistances : []
    const eventsByStep = new Map<number, GraphSessionEvent>()
    for (const event of reconstructSessionEvents(record)) {
      eventsByStep.set(event.actionIndex, event)
    }

    for (let step = 0; step < articles.length; step += 1) {
      if (step >= maxSteps) {
        break
      }
      const articleId = articles[step]
      if (articleId < 0) {
        continue
      }
      const node = ensureNode(step, articleId)
      node.visitCount += 1
      node.sessionIdSet.add(record.id)
      if (record.status === 'finished') {
        node.finishedSessionIdSet.add(record.id)
      }
      const distance = rawDistances[step]
      if (
        typeof distance === 'number'
        && Number.isFinite(distance)
        && node.distanceToTarget === null
      ) {
        node.distanceToTarget = distance
      }
      const kind = step === 0 ? null : eventsByStep.get(step)?.kind
      if (kind) {
        node.arrivalKinds[kind] += 1
      }
    }

    for (const event of eventsByStep.values()) {
      const fromStep = event.actionIndex - 1
      if (fromStep < 0 || event.actionIndex >= maxSteps) {
        continue
      }
      const key = stepLinkKey(fromStep, event.fromId, event.actionIndex, event.toId, event.kind)
      const link = links.get(key) ?? {
        key,
        fromKey: stepNodeKey(fromStep, event.fromId),
        toKey: stepNodeKey(event.actionIndex, event.toId),
        fromStep,
        toStep: event.actionIndex,
        fromArticleId: event.fromId,
        toArticleId: event.toId,
        kind: event.kind,
        sessionCount: 0,
        traversalCount: 0,
        sessionIds: [] as string[],
        sessionIdSet: new Set<string>(),
      }
      link.traversalCount += 1
      link.sessionIdSet.add(record.id)
      links.set(key, link)
    }
  }

  const minimumSessions = Math.max(1, config.minTransitionSessions)
  const supportedLinks = [...links.values()]
    .filter((link) => link.sessionIdSet.size >= minimumSessions)

  const keptNodeKeys = new Set<string>()
  for (const link of supportedLinks) {
    keptNodeKeys.add(link.fromKey)
    keptNodeKeys.add(link.toKey)
  }
  for (const node of nodes.values()) {
    if (requiredArticleIds.has(node.articleId)) {
      keptNodeKeys.add(node.key)
    }
  }

  const nodesByStep = new Map<number, MutableStepNode[]>()
  for (const node of nodes.values()) {
    if (!keptNodeKeys.has(node.key)) {
      continue
    }
    const group = nodesByStep.get(node.step) ?? []
    group.push(node)
    nodesByStep.set(node.step, group)
  }

  const visibleNodes: MutableStepNode[] = []
  for (const [, group] of [...nodesByStep.entries()].sort((left, right) => left[0] - right[0])) {
    visibleNodes.push(...group)
  }

  const visibleNodeKeys = new Set(visibleNodes.map((node) => node.key))
  const visibleLinks: MutableStepLink[] = supportedLinks
    .filter((link) => visibleNodeKeys.has(link.fromKey) && visibleNodeKeys.has(link.toKey))
  const visibleLinkKeys = new Set(visibleLinks.map((link) => link.key))

  const pathsBySession = new Map<string, StepPath>()
  for (const record of records) {
    const articles = parseArticleIds(record.rawStepArticles)
    if (articles.length === 0) {
      continue
    }
    const eventsByStep = new Map<number, GraphSessionEvent>()
    for (const event of reconstructSessionEvents(record)) {
      eventsByStep.set(event.actionIndex, event)
    }
    let currentNodes: string[] = []
    let currentLinks: string[] = []
    let sessionComplete = true

    function finishSegment() {
      if (currentNodes.length > 1 && currentLinks.length === currentNodes.length - 1) {
        const existing = pathsBySession.get(record.id)
        if (existing) {
          existing.nodeKeys.push(...currentNodes)
          existing.linkKeys.push(...currentLinks)
          existing.isComplete = false
        } else {
          pathsBySession.set(record.id, {
            sessionId: record.id,
            nodeKeys: [...currentNodes],
            linkKeys: [...currentLinks],
            isComplete: false,
          })
        }
      }
      currentNodes = []
      currentLinks = []
    }

    for (let step = 0; step < articles.length; step += 1) {
      if (step >= maxSteps) {
        if (articles.length > maxSteps) {
          sessionComplete = false
        }
        finishSegment()
        break
      }
      const articleId = articles[step]
      const key = stepNodeKey(step, articleId)
      if (articleId < 0 || !visibleNodeKeys.has(key)) {
        sessionComplete = false
        finishSegment()
        continue
      }
      if (currentNodes.length === 0) {
        currentNodes = [key]
        continue
      }
      const previousArticleId = articles[step - 1]
      const kind = eventsByStep.get(step)?.kind ?? 'forward'
      const linkKey = stepLinkKey(step - 1, previousArticleId, step, articleId, kind)
      if (!visibleLinkKeys.has(linkKey)) {
        sessionComplete = false
        finishSegment()
        currentNodes = [key]
        continue
      }
      currentLinks.push(linkKey)
      currentNodes.push(key)
    }
    finishSegment()

    const recordedPath = pathsBySession.get(record.id)
    if (recordedPath) {
      recordedPath.isComplete = sessionComplete
    }
  }

  const columns: StepColumn[] = [...nodesByStep.keys()]
    .filter((step) => visibleNodes.some((node) => node.step === step))
    .sort((left, right) => left - right)
    .map((step) => ({
      step,
      nodeKeys: visibleNodes
        .filter((node) => node.step === step)
        .map((node) => node.key),
    }))

  return {
    columns,
    nodes: visibleNodes.map((node) => {
      const totalSessions = node.sessionIdSet.size
      const finishedSessions = node.finishedSessionIdSet.size
      return {
        key: node.key,
        step: node.step,
        articleId: node.articleId,
        sessionCount: totalSessions,
        visitCount: node.visitCount,
        revisitCount: node.arrivalKinds.revisit,
        backArrivalCount: node.arrivalKinds.back,
        sessionIds: [...node.sessionIdSet].sort(),
        arrivalKinds: node.arrivalKinds,
        outDegree: node.outDegree,
        distanceToTarget: node.distanceToTarget,
        completionFinishedCount: finishedSessions,
        completionRate: totalSessions > 0 ? finishedSessions / totalSessions : 0,
      }
    }),
    links: visibleLinks.map((link) => ({
      key: link.key,
      fromKey: link.fromKey,
      toKey: link.toKey,
      fromStep: link.fromStep,
      toStep: link.toStep,
      fromArticleId: link.fromArticleId,
      toArticleId: link.toArticleId,
      kind: link.kind,
      sessionCount: link.sessionIdSet.size,
      traversalCount: link.traversalCount,
      sessionIds: [...link.sessionIdSet].sort(),
    })),
    paths: [...pathsBySession.values()].sort((left, right) => left.sessionId.localeCompare(right.sessionId)),
    totalSessions: records.length,
    totalStepCount,
    omittedLinkCount: links.size - visibleLinks.length,
    omittedNodeCount: nodes.size - visibleNodes.length,
  }
}

export function sessionIdsForArticle(graph: NavigationGraphData, articleId: number): string[] {
  return graph.nodes.find((node) => node.articleId === articleId)?.sessionIds ?? []
}

export function sessionIdsForEdge(_graph: NavigationGraphData, edge: GraphEdgeStats): string[] {
  return edge.sessionIds
}

export function shortestRouteInfo(
  route: ShortestRouteReference | null,
  pairCount: PairCount | null,
): ShortestRouteInfo {
  if (!route) {
    return {
      status: 'missing',
      articleIds: [],
      edgeKeys: [],
      distance: null,
      note: 'No shortest-route reference was exported for this pair.',
    }
  }

  const articleIds = route.articleIds
  const edgeKeys: string[] = []
  for (let index = 1; index < articleIds.length; index += 1) {
    edgeKeys.push(graphEdgeKey('forward', articleIds[index - 1], articleIds[index]))
  }

  if (route.verification === 'unreachable' || route.distance === null || articleIds.length === 0) {
    return {
      status: 'unreachable',
      articleIds,
      edgeKeys,
      distance: route.distance,
      note: 'The directed hyperlink graph has no route from start to target.',
    }
  }

  const lengthMatchesMatrix = articleIds.length - 1 === route.distance
  const lengthMatchesPair = pairCount === null || pairCount.initialDistance === route.distance
  const endpointsMatch = (
    (pairCount === null || (articleIds[0] === pairCount.start && articleIds[articleIds.length - 1] === pairCount.target))
    && articleIds[0] === route.start
    && articleIds[articleIds.length - 1] === route.target
  )
  const valid = route.verification === 'verified' && lengthMatchesMatrix && lengthMatchesPair && endpointsMatch

  return {
    status: valid ? 'verified' : 'mismatch',
    articleIds,
    edgeKeys,
    distance: route.distance,
    note: valid
      ? 'BFS length matches the exported shortest-distance matrix. Other shortest routes may exist.'
      : 'Route reference does not agree with the exported pair metadata; treat it as unverified.',
  }
}
