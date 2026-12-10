import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildNavigationGraph,
  buildNavigationStepData,
  graphEdgeKey,
  orderStepColumnsByBarycenter,
  reconstructSessionEvents,
  sessionIdsForArticle,
  sessionIdsForEdge,
  shortestRouteInfo,
  stepLinkKey,
  stepNodeKey,
} from './navigationGraph.js'
import type {
  PairCount,
  SessionRecord,
  ShortestRouteReference,
  StepLinkStats,
} from '../types.js'

function makeRecord(
  id: string,
  rawPath: string,
  rawStepArticles: string,
  rawActionKinds: string,
  effectivePath: string,
  effectiveRevisitFlags: string,
  overrides: Partial<SessionRecord> = {},
): SessionRecord {
  return {
    id,
    status: 'finished',
    start: Number(rawPath.split(';')[0]),
    target: Number(rawPath.split(';').at(-1)),
    targetKnown: true,
    pairable: true,
    rating: null,
    durationSeconds: null,
    initialDistance: null,
    currentDistance: null,
    excessSteps: null,
    excessUndefinedReason: null,
    progress: null,
    invalidTransitions: 0,
    trailingBackClick: false,
    rawLength: rawPath.split(';').length,
    effectiveLength: effectivePath.split(';').length,
    backClicks: 0,
    rawRevisits: 0,
    effectiveRevisits: 0,
    revisitedArticles: '',
    endsWithBackClick: false,
    rawPath,
    effectivePath,
    rawStepArticles,
    rawStepDistances: [],
    rawActionKinds,
    pathDistances: [],
    effectiveRevisitFlags,
    backClickPositions: [],
    ...overrides,
  }
}

const backAndRevisit = makeRecord(
  'finished:1',
  '0;1;2;<;1;3',
  '0;1;2;1;1;3',
  'fffbrf',
  '0;1;1;3',
  '0010',
  { backClicks: 1, backClickPositions: [3] },
)

test('back clicks are reconstructed from the history stack without inventing links', () => {
  const events = reconstructSessionEvents(backAndRevisit)

  assert.deepEqual(events.map((event) => [event.kind, event.fromId, event.toId]), [
    ['forward', 0, 1],
    ['forward', 1, 2],
    ['back', 2, 1],
    ['revisit', 1, 1],
    ['forward', 1, 3],
  ])
})

test('graph frequencies count distinct sessions and traversals separately', () => {
  const records = [
    makeRecord('finished:0', '0;1;2;3', '0;1;2;3', 'ffff', '0;1;2;3', '0000'),
    backAndRevisit,
  ]
  const graph = buildNavigationGraph(records, {
    minTransitionSessions: 1,
    maxNodes: 0,
    startId: 0,
    targetId: 3,
    requiredArticleIds: [0, 3],
  })

  const forward = graph.edges.find((edge) => edge.key === graphEdgeKey('forward', 1, 2))
  const back = graph.edges.find((edge) => edge.key === graphEdgeKey('back', 2, 1))
  assert.equal(forward?.sessionCount, 2)
  assert.equal(forward?.traversalCount, 2)
  assert.deepEqual(forward?.sessionIds, ['finished:0', 'finished:1'])
  assert.equal(back?.sessionCount, 1)
  assert.equal(back?.traversalCount, 1)

  const articleOne = graph.nodes.find((node) => node.articleId === 1)
  assert.equal(articleOne?.sessionCount, 2)
  assert.equal(articleOne?.revisitSessionCount, 1)
  assert.equal(articleOne?.backFromSessionCount, 0)
  assert.equal(articleOne?.backToSessionCount, 1)
  assert.equal(graph.nodes.find((node) => node.articleId === 2)?.backFromSessionCount, 1)
  assert.deepEqual(sessionIdsForArticle(graph, 2), ['finished:0', 'finished:1'])
  assert.deepEqual(sessionIdsForEdge(graph, back!), ['finished:1'])
})

test('graph keeps one complete event route per filtered session', () => {
  const records = [
    makeRecord('finished:0', '0;1;2;3', '0;1;2;3', 'ffff', '0;1;2;3', '0000'),
    backAndRevisit,
  ]
  const graph = buildNavigationGraph(records, {
    minTransitionSessions: 1,
    maxNodes: 0,
    startId: 0,
    targetId: 3,
    requiredArticleIds: [0, 3],
  })

  assert.equal(graph.routes.length, 2)
  assert.deepEqual(
    graph.routes.find((route) => route.sessionId === 'finished:0')?.events
      .map((event) => [event.kind, event.fromId, event.toId]),
    [['forward', 0, 1], ['forward', 1, 2], ['forward', 2, 3]],
  )
  assert.deepEqual(
    graph.routes.find((route) => route.sessionId === 'finished:1')?.events,
    reconstructSessionEvents(backAndRevisit),
  )
})

test('step data preserves raw order and marks back and revisit occurrences', () => {
  const records = [
    makeRecord('finished:0', '0;1;2;3', '0;1;2;3', 'ffff', '0;1;2;3', '0000'),
    backAndRevisit,
  ]
  const data = buildNavigationStepData(records, {
    minTransitionSessions: 1,
    maxSteps: null,
    requiredArticleIds: [0, 3],
  })

  assert.deepEqual(data.columns.map((column) => column.step), [0, 1, 2, 3, 4, 5])
  assert.equal(
    data.nodes.find((node) => node.key === stepNodeKey(3, 1))?.backArrivalCount,
    1,
  )
  assert.equal(
    data.nodes.find((node) => node.key === stepNodeKey(4, 1))?.revisitCount,
    1,
  )
  assert.equal(
    data.links.find((link) => link.key === stepLinkKey(2, 2, 3, 1, 'back'))?.sessionCount,
    1,
  )
  assert.equal(data.paths.length, 2)
  assert.deepEqual(data.paths.find((path) => path.sessionId === 'finished:1')?.linkKeys.length, 5)
})

test('step data aggregates repeated transitions across sessions', () => {
  const records = [
    makeRecord('finished:0', '0;1;2;3', '0;1;2;3', 'ffff', '0;1;2;3', '0000'),
    makeRecord('finished:1', '0;1;2;3', '0;1;2;3', 'ffff', '0;1;2;3', '0000'),
  ]
  const data = buildNavigationStepData(records, {
    minTransitionSessions: 2,
    maxSteps: null,
    requiredArticleIds: [0, 3],
  })

  assert.equal(data.links.length, 3)
  assert.ok(data.links.every((link) => link.sessionCount === 2))
  assert.equal(data.nodes.find((node) => node.key === stepNodeKey(1, 1))?.sessionCount, 2)
  assert.equal(data.paths.length, 2)
})

test('frequency and node limits report omissions while preserving required articles', () => {
  const records = [
    makeRecord('finished:0', '0;1;2;3', '0;1;2;3', 'ffff', '0;1;2;3', '0000'),
    makeRecord('finished:1', '0;1;2;3', '0;1;2;3', 'ffff', '0;1;2;3', '0000'),
    makeRecord('finished:2', '0;4;5;3', '0;4;5;3', 'ffff', '0;4;5;3', '0000'),
  ]
  const graph = buildNavigationGraph(records, {
    minTransitionSessions: 2,
    maxNodes: 4,
    startId: 0,
    targetId: 3,
    requiredArticleIds: [0, 3],
  })

  assert.equal(graph.totalNodeCount, 6)
  assert.equal(graph.totalEdgeCount, 6)
  assert.equal(graph.omittedByFrequencyCount, 3)
  assert.equal(graph.omittedByFrequencyNodeCount, 2)
  assert.equal(graph.omittedByLimitNodeCount, 0)
  assert.equal(graph.omittedIsolatedNodeCount, 0)
  assert.deepEqual(graph.nodes.map((node) => node.articleId).sort((a, b) => a - b), [0, 1, 2, 3])
  assert.ok(graph.edges.every((edge) => edge.sessionCount >= 2))
})

function makePairCount(initialDistance: number): PairCount {
  return {
    key: '0-3',
    start: 0,
    target: 3,
    totalCount: 8,
    finishedCount: 5,
    unfinishedCount: 3,
    initialDistance,
  }
}

function makeRoute(articleIds: number[], verification: 'verified' | 'unreachable'): ShortestRouteReference {
  return {
    key: '0-3',
    start: 0,
    target: 3,
    distance: verification === 'verified' ? articleIds.length - 1 : null,
    articleIds,
    verification,
    uniqueness: null,
  }
}

test('articles left without visible edges are reported and hidden', () => {
  const records = [
    makeRecord('finished:0', '0;1;9;2', '0;1;9;2', 'ffff', '0;1;9;2', '0000'),
    makeRecord('finished:1', '0;1;2;9', '0;1;2;9', 'ffff', '0;1;2;9', '0000'),
    makeRecord('finished:2', '0;9;1;2', '0;9;1;2', 'ffff', '0;9;1;2', '0000'),
  ]
  const graph = buildNavigationGraph(records, {
    minTransitionSessions: 2,
    maxNodes: 0,
    startId: 0,
    targetId: 2,
    requiredArticleIds: [0, 2],
  })

  assert.equal(graph.nodes.some((node) => node.articleId === 9), false)
  assert.equal(graph.omittedIsolatedNodeCount, 1)
})

test('shortest route reference is validated against the exported distance', () => {
  const route = makeRoute([0, 1, 3], 'verified')
  const validated = shortestRouteInfo(route, makePairCount(2))

  assert.equal(validated.status, 'verified')
  assert.deepEqual(validated.edgeKeys, [graphEdgeKey('forward', 0, 1), graphEdgeKey('forward', 1, 3)])
  assert.match(validated.note, /Other shortest routes may exist/)

  const mismatch = shortestRouteInfo(route, makePairCount(3))
  assert.equal(mismatch.status, 'mismatch')
})

test('missing and unreachable shortest routes are reported explicitly', () => {
  assert.equal(shortestRouteInfo(null, makePairCount(2)).status, 'missing')
  assert.equal(shortestRouteInfo(makeRoute([], 'unreachable'), makePairCount(2)).status, 'unreachable')
})

function makeStepLink(fromKey: string, toKey: string): StepLinkStats {
  const [fromStep, fromArticleId] = fromKey.split(':').map(Number)
  const [toStep, toArticleId] = toKey.split(':').map(Number)
  return {
    key: `${fromKey}>${toKey}`,
    fromKey,
    toKey,
    fromStep,
    toStep,
    fromArticleId,
    toArticleId,
    kind: 'forward',
    sessionCount: 1,
    traversalCount: 1,
    sessionIds: ['barycenter:0'],
  }
}

test('barycenter ordering reduces crossings between adjacent step columns', () => {
  const columns = [
    { step: 0, nodeKeys: ['0:1', '0:2'] },
    { step: 1, nodeKeys: ['1:1', '1:2'] },
  ]
  const links = [
    makeStepLink('0:1', '1:2'),
    makeStepLink('0:2', '1:1'),
  ]

  const ordered = orderStepColumnsByBarycenter(columns, links)

  assert.deepEqual(ordered[1].nodeKeys, ['1:2', '1:1'])
})

test('step data limits displayed steps while preserving the total step count', () => {
  const records = [
    makeRecord('finished:0', '0;1;2;3', '0;1;2;3', 'ffff', '0;1;2;3', '0000'),
    backAndRevisit,
  ]
  const data = buildNavigationStepData(records, {
    minTransitionSessions: 1,
    maxSteps: 2,
    requiredArticleIds: [0, 3],
  })

  assert.deepEqual(data.columns.map((column) => column.step), [0, 1])
  assert.equal(data.totalStepCount, 6)
  assert.ok(data.nodes.every((node) => node.step < 2))
  assert.ok(data.links.every((link) => link.toStep < 2))
})

test('minimum transition display filter leaves retained session statistics unchanged', () => {
  const records = [
    makeRecord('finished:0', '0;1;2;3', '0;1;2;3', 'ffff', '0;1;2;3', '0000'),
    makeRecord('finished:1', '0;1;2;3', '0;1;2;3', 'ffff', '0;1;2;3', '0000'),
    makeRecord('finished:2', '0;4;5;6', '0;4;5;6', 'ffff', '0;4;5;6', '0000'),
  ]
  const base = buildNavigationStepData(records, {
    minTransitionSessions: 1,
    maxSteps: null,
    requiredArticleIds: [0, 3],
  })
  const displayFiltered = buildNavigationStepData(records, {
    minTransitionSessions: 2,
    maxSteps: null,
    requiredArticleIds: [0, 3],
  })

  assert.equal(displayFiltered.totalSessions, base.totalSessions)
  assert.equal(
    displayFiltered.nodes.find((node) => node.key === stepNodeKey(1, 1))?.sessionCount,
    base.nodes.find((node) => node.key === stepNodeKey(1, 1))?.sessionCount,
  )
  assert.ok(displayFiltered.omittedLinkCount > 0)
  assert.ok(displayFiltered.omittedNodeCount > 0)
  assert.ok(displayFiltered.links.every((link) => link.sessionCount >= 2))
})

test('session paths record whether display filtering hid any recorded position', () => {
  const records = [
    makeRecord('finished:0', '0;1;2;3', '0;1;2;3', 'ffff', '0;1;2;3', '0000'),
    makeRecord('finished:1', '0;1;4;5', '0;1;4;5', 'ffff', '0;1;4;5', '0000'),
  ]
  const complete = buildNavigationStepData(records, {
    minTransitionSessions: 1,
    maxSteps: null,
    requiredArticleIds: [0, 3],
  })
  assert.equal(
    complete.paths.find((path) => path.sessionId === 'finished:0')?.isComplete,
    true,
  )

  const partial = buildNavigationStepData(records, {
    minTransitionSessions: 2,
    maxSteps: null,
    requiredArticleIds: [0, 3],
  })
  const partialPath = partial.paths.find((path) => path.sessionId === 'finished:0')
  assert.equal(partialPath?.isComplete, false)
  assert.deepEqual(partialPath?.nodeKeys, [stepNodeKey(0, 0), stepNodeKey(1, 1)])
})

test('step truncation marks session paths as incomplete', () => {
  const data = buildNavigationStepData([
    makeRecord('finished:0', '0;1;2;3', '0;1;2;3', 'ffff', '0;1;2;3', '0000'),
  ], {
    minTransitionSessions: 1,
    maxSteps: 2,
    requiredArticleIds: [0, 3],
  })

  assert.equal(data.paths.find((path) => path.sessionId === 'finished:0')?.isComplete, false)
})

test('step nodes expose out-degree, distance to target, and completion counts', () => {
  const records = [
    makeRecord('finished:0', '0;1;2', '0;1;2', 'fff', '0;1;2', '000', {
      rawStepDistances: [2, 1, 0],
    }),
    makeRecord('unfinished:0', '0;1;3', '0;1;3', 'fff', '0;1;3', '000', {
      status: 'unfinished',
      target: 3,
      rawStepDistances: [2, 1, 0],
    }),
  ]
  const data = buildNavigationStepData(records, {
    minTransitionSessions: 1,
    maxSteps: null,
    requiredArticleIds: [0, 2],
    outDegreeByArticle: [null, 0, 5, 12],
  })

  const shared = data.nodes.find((node) => node.key === stepNodeKey(1, 1))
  assert.equal(shared?.outDegree, 0)
  assert.equal(shared?.distanceToTarget, 1)
  assert.equal(shared?.completionFinishedCount, 1)
  assert.equal(shared?.sessionCount, 2)
  assert.equal(shared?.completionRate, 0.5)

  const finishedOnly = data.nodes.find((node) => node.key === stepNodeKey(2, 2))
  assert.equal(finishedOnly?.completionRate, 1)
  assert.equal(finishedOnly?.completionFinishedCount, 1)

  const unfinishedOnly = data.nodes.find((node) => node.key === stepNodeKey(2, 3))
  assert.equal(unfinishedOnly?.completionRate, 0)
  assert.equal(unfinishedOnly?.completionFinishedCount, 0)
  assert.equal(unfinishedOnly?.sessionCount, 1)

  const unknownOutDegree = data.nodes.find((node) => node.key === stepNodeKey(0, 0))
  assert.equal(unknownOutDegree?.outDegree, null)
  assert.equal(unknownOutDegree?.distanceToTarget, 2)
})

test('missing distances stay null while valid zero distances are preserved', () => {
  const records = [
    makeRecord('finished:0', '0;1;2', '0;1;2', 'fff', '0;1;2', '000', {
      rawStepDistances: [null, 0, 0],
    }),
  ]
  const data = buildNavigationStepData(records, {
    minTransitionSessions: 1,
    maxSteps: null,
    requiredArticleIds: [0],
  })

  assert.equal(data.nodes.find((node) => node.key === stepNodeKey(0, 0))?.distanceToTarget, null)
  assert.equal(data.nodes.find((node) => node.key === stepNodeKey(1, 1))?.distanceToTarget, 0)
  assert.equal(data.nodes.find((node) => node.key === stepNodeKey(2, 2))?.distanceToTarget, 0)
})

test('adding colour attributes leaves step layout and link structure unchanged', () => {
  const records = [
    makeRecord('finished:0', '0;1;2;3', '0;1;2;3', 'ffff', '0;1;2;3', '0000', {
      rawStepDistances: [3, 2, 1, 0],
    }),
    makeRecord('finished:1', '0;2;1;3', '0;2;1;3', 'ffff', '0;2;1;3', '0000', {
      rawStepDistances: [3, 2, 1, 0],
    }),
  ]
  const base = buildNavigationStepData(records, {
    minTransitionSessions: 1,
    maxSteps: null,
    requiredArticleIds: [0, 3],
  })
  const withAttributes = buildNavigationStepData(records, {
    minTransitionSessions: 1,
    maxSteps: null,
    requiredArticleIds: [0, 3],
    outDegreeByArticle: [10, 20, 30, 40],
  })

  assert.deepEqual(withAttributes.columns, base.columns)
  assert.deepEqual(
    withAttributes.nodes.map((node) => node.key),
    base.nodes.map((node) => node.key),
  )
  assert.deepEqual(
    withAttributes.links.map((link) => link.key),
    base.links.map((link) => link.key),
  )
  assert.equal(withAttributes.paths.length, base.paths.length)
})

test('same article at different steps keeps occurrence-specific session membership', () => {
  const records = [
    makeRecord('finished:0', '0;1;2;3', '0;1;2;3', 'ffff', '0;1;2;3', '0000'),
    makeRecord('finished:1', '0;2;1;3', '0;2;1;3', 'ffff', '0;2;1;3', '0000'),
  ]
  const data = buildNavigationStepData(records, {
    minTransitionSessions: 1,
    maxSteps: null,
    requiredArticleIds: [0, 3],
  })

  const stepOne = data.nodes.find((node) => node.key === stepNodeKey(1, 1))
  const stepTwo = data.nodes.find((node) => node.key === stepNodeKey(2, 1))
  assert.deepEqual(stepOne?.sessionIds, ['finished:0'])
  assert.deepEqual(stepTwo?.sessionIds, ['finished:1'])
  assert.equal(stepOne?.articleId, stepTwo?.articleId)
})
