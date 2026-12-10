import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildLinkGraph,
  classifyDistance,
  distancesToTarget,
  navigationOpportunityMetrics,
  occurrenceRoute,
  shortestPathFrom,
} from './shortestPath.js'

const identifiers = ['Start', 'A', 'B', 'Target', 'Island']
const outLinks: Array<string[] | null> = [
  ['A', 'B'],
  ['Target'],
  ['Target'],
  [],
  [],
]
const graph = buildLinkGraph(identifiers, outLinks)

test('link graph resolves identifiers into directed adjacency', () => {
  assert.deepEqual(graph.forward, [[1, 2], [3], [3], [], []])
  assert.deepEqual(graph.reverse, [[], [0], [0], [1, 2], []])
})

test('reverse BFS yields shortest distances and one valid route', () => {
  const distances = distancesToTarget(graph, 3)

  assert.deepEqual(distances.distance, [2, 1, 1, 0, null])
  assert.deepEqual(shortestPathFrom(distances, 0), [0, 1, 3])
  assert.deepEqual(shortestPathFrom(distances, 3), [3])
  assert.equal(shortestPathFrom(distances, 4), null)
})

test('navigation opportunities resolve article identifiers against the directed graph', () => {
  const opportunityGraph = buildLinkGraph(
    ['Earth', 'Intermediate', 'DeadEnd', 'Viking', 'Isolated', 'UnknownLinks'],
    [
      ['Intermediate', 'DeadEnd', 'MissingTarget', 'DeadEnd'],
      ['Viking'],
      [],
      [],
      ['DeadEnd'],
      null,
    ],
  )
  const distances = distancesToTarget(opportunityGraph, 3)

  assert.equal(distances.distance[0], 2)
  assert.deepEqual(navigationOpportunityMetrics(opportunityGraph, distances, 0), {
    outDegree: 3,
    remainingDistance: 2,
    progressLinkCount: 1,
    progressShare: 1 / 3,
  })
})

test('navigation opportunities preserve zero, unreachable, and unavailable values', () => {
  const opportunityGraph = buildLinkGraph(
    ['Target', 'Unreachable', 'UnknownLinks', 'DeadEnd', 'TargetWithLinks'],
    [[], ['DeadEnd'], null, [], ['DeadEnd']],
  )
  const distances = distancesToTarget(opportunityGraph, 0)

  assert.deepEqual(navigationOpportunityMetrics(opportunityGraph, distances, 0), {
    outDegree: 0,
    remainingDistance: 0,
    progressLinkCount: 0,
    progressShare: null,
  })
  assert.deepEqual(navigationOpportunityMetrics(opportunityGraph, distances, 1), {
    outDegree: 1,
    remainingDistance: null,
    progressLinkCount: null,
    progressShare: null,
  })
  assert.deepEqual(navigationOpportunityMetrics(opportunityGraph, distances, 2), {
    outDegree: null,
    remainingDistance: null,
    progressLinkCount: null,
    progressShare: null,
  })

  const targetWithLinksDistances = distancesToTarget(opportunityGraph, 4)
  assert.deepEqual(navigationOpportunityMetrics(opportunityGraph, targetWithLinksDistances, 4), {
    outDegree: 1,
    remainingDistance: 0,
    progressLinkCount: 0,
    progressShare: 0,
  })
})

test('unreachable and missing targets are reported without inventing links', () => {
  const distances = distancesToTarget(graph, 4)

  assert.deepEqual(distances.distance, [null, null, null, null, 0])
  assert.equal(shortestPathFrom(distances, 0), null)

  const unknown = distancesToTarget(graph, null)
  assert.equal(unknown.targetId, null)
  assert.ok(unknown.distance.every((value) => value === null))
})

test('destination distance classification describes the effect of a choice', () => {
  assert.equal(classifyDistance(2, 1), 'closer')
  assert.equal(classifyDistance(2, 2), 'same')
  assert.equal(classifyDistance(2, 3), 'further')
  assert.equal(classifyDistance(2, null), 'unreachable')
  assert.equal(classifyDistance(null, 1), 'unknown')
})

test('occurrence route starts at the selected article and reaches the target', () => {
  const distances = distancesToTarget(graph, 3)
  assert.deepEqual(occurrenceRoute(distances, 0, 3), {
    status: 'ok',
    articleIds: [0, 1, 3],
    distance: 2,
  })
  assert.deepEqual(occurrenceRoute(distances, 3, 3), {
    status: 'target',
    articleIds: [3],
    distance: 0,
  })
  assert.equal(occurrenceRoute(distances, 4, 3).status, 'unreachable')
})
