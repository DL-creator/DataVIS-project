import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEFAULT_EXPLORE_FILTERS,
  summarizeArticleSupport,
  buildSessionActionCells,
  filterSessionRecords,
  countSessionStatuses,
  groupSessionsByRawPath,
  countHiddenSessions,
  findPairCount,
  sortSessionGroups,
  findPairSummary,
  findShortestRoute,
  countSessionsWithTransition,
} from './exploreSessions.js'
import type { SessionRecord } from '../types.js'

function makeRecord(
  id: string,
  status: 'finished' | 'unfinished',
  rawPath: string,
  overrides: Partial<SessionRecord> = {},
): SessionRecord {
  return {
    id,
    status,
    start: 0,
    target: 2,
    targetKnown: true,
    pairable: true,
    rating: null,
    durationSeconds: null,
    initialDistance: 2,
    currentDistance: null,
    excessSteps: null,
    excessUndefinedReason: null,
    progress: null,
    invalidTransitions: 0,
    trailingBackClick: false,
    rawLength: rawPath.split(';').length,
    effectiveLength: 2,
    backClicks: 0,
    rawRevisits: 0,
    effectiveRevisits: 0,
    revisitedArticles: '',
    endsWithBackClick: false,
    rawPath,
    effectivePath: '0;2',
    rawStepArticles: '0;2',
    rawStepDistances: [2, 0],
    rawActionKinds: 'ff',
    pathDistances: [2, 0],
    effectiveRevisitFlags: '00',
    backClickPositions: [],
    ...overrides,
  }
}

const records = [
  makeRecord('finished:0', 'finished', '0;1;2', {
    rawStepArticles: '0;1;2',
    rawStepDistances: [2, 1, 0],
    rawActionKinds: 'fff',
    effectivePath: '0;1;2',
    pathDistances: [2, 1, 0],
  }),
  makeRecord('finished:1', 'finished', '0;1;2', {
    rawStepArticles: '0;1;2',
    rawStepDistances: [2, 1, 0],
    rawActionKinds: 'fff',
    effectivePath: '0;1;2',
    pathDistances: [2, 1, 0],
  }),
  makeRecord('unfinished:0', 'unfinished', '0;1;-1;2', {
    rawStepArticles: '0;1;1;2',
    rawStepDistances: [2, 1, 1, 0],
    rawActionKinds: 'ffbf',
    effectivePath: '0;1;2',
    pathDistances: [2, 1, 0],
    backClicks: 1,
    backClickPositions: [2],
  }),
]

test('filters are conjunctive and expose filtered status counts', () => {
  assert.equal(filterSessionRecords(records, DEFAULT_EXPLORE_FILTERS).length, 3)

  const noBacktracking = filterSessionRecords(records, {
    ...DEFAULT_EXPLORE_FILTERS,
    backtracking: 'without',
  })
  assert.deepEqual(noBacktracking.map((record) => record.id), ['finished:0', 'finished:1'])
  assert.deepEqual(countSessionStatuses(noBacktracking), {
    total: 2,
    finished: 2,
    unfinished: 0,
  })

  const shortFinished = filterSessionRecords(records, {
    ...DEFAULT_EXPLORE_FILTERS,
    statuses: ['finished'],
    maxSteps: 1,
  })
  assert.deepEqual(shortFinished, [])

  const atLeastOneBackClick = filterSessionRecords(records, {
    ...DEFAULT_EXPLORE_FILTERS,
    minBackClicks: 1,
  })
  assert.deepEqual(atLeastOneBackClick.map((record) => record.id), ['unfinished:0'])
})

test('revisit filter selects sessions by reconstructed revisits', () => {
  const withRevisit = makeRecord('finished:2', 'finished', '0;1;2', {
    rawStepArticles: '0;1;1;2',
    rawActionKinds: 'ffrf',
    effectiveRevisits: 1,
    revisitedArticles: '1',
  })
  const sample = [...records, withRevisit]

  assert.deepEqual(
    filterSessionRecords(sample, { ...DEFAULT_EXPLORE_FILTERS, revisits: 'with' }).map((record) => record.id),
    ['finished:2'],
  )
  assert.deepEqual(
    filterSessionRecords(sample, { ...DEFAULT_EXPLORE_FILTERS, revisits: 'without' }).map((record) => record.id),
    ['finished:0', 'finished:1', 'unfinished:0'],
  )
  assert.deepEqual(
    filterSessionRecords(sample, { ...DEFAULT_EXPLORE_FILTERS, minRevisits: 1 }).map((record) => record.id),
    ['finished:2'],
  )
})

test('amount filters support bounded back clicks and revisits', () => {
  const twoBackClicks = makeRecord('unfinished:1', 'unfinished', '0;1;-1;2;-1;2', {
    backClicks: 2,
  })
  const oneRevisit = makeRecord('finished:2', 'finished', '0;1;1;2', {
    rawStepArticles: '0;1;1;2',
    rawActionKinds: 'ffrf',
    effectiveRevisits: 1,
  })
  const twoRevisits = makeRecord('finished:3', 'finished', '0;1;1;1;2', {
    rawStepArticles: '0;1;1;1;2',
    rawActionKinds: 'ffrrf',
    effectiveRevisits: 2,
  })
  const sample = [...records, twoBackClicks, oneRevisit, twoRevisits]

  assert.deepEqual(
    filterSessionRecords(sample, { ...DEFAULT_EXPLORE_FILTERS, maxBackClicks: 0 }).map((record) => record.id),
    ['finished:0', 'finished:1', 'finished:2', 'finished:3'],
  )
  assert.deepEqual(
    filterSessionRecords(sample, {
      ...DEFAULT_EXPLORE_FILTERS,
      minBackClicks: 1,
      maxBackClicks: 1,
    }).map((record) => record.id),
    ['unfinished:0'],
  )
  assert.deepEqual(
    filterSessionRecords(sample, { ...DEFAULT_EXPLORE_FILTERS, maxRevisits: 0 }).map((record) => record.id),
    ['finished:0', 'finished:1', 'unfinished:0', 'unfinished:1'],
  )
  assert.deepEqual(
    filterSessionRecords(sample, {
      ...DEFAULT_EXPLORE_FILTERS,
      minRevisits: 1,
      maxRevisits: 1,
    }).map((record) => record.id),
    ['finished:2'],
  )
})

test('step interval filters sessions by their step count', () => {
  const fourStep = makeRecord('finished:2', 'finished', '0;1;2;3', {
    rawStepArticles: '0;1;2;3',
  })
  const sample = [...records, fourStep]

  assert.deepEqual(
    filterSessionRecords(sample, { ...DEFAULT_EXPLORE_FILTERS, minSteps: 3, maxSteps: 3 }).map((record) => record.id),
    ['finished:0', 'finished:1'],
  )
  assert.deepEqual(
    filterSessionRecords(sample, { ...DEFAULT_EXPLORE_FILTERS, minSteps: 4 }).map((record) => record.id),
    ['unfinished:0', 'finished:2'],
  )
})

test('identical sequences are grouped and hidden sessions are counted', () => {
  const groups = groupSessionsByRawPath(records, 1)

  assert.equal(groups.length, 1)
  assert.equal(groups[0].sessionCount, 2)
  assert.deepEqual(groups[0].sessionIds, ['finished:0', 'finished:1'])
  assert.equal(countHiddenSessions(groups, records.length), 1)
})

test('sequence groups can be sorted by support, length, or session id', () => {
  const groups = groupSessionsByRawPath(records, Number.POSITIVE_INFINITY)

  assert.equal(sortSessionGroups(groups, 'support')[0].sessionIds[0], 'finished:0')
  assert.equal(sortSessionGroups(groups, 'shortest')[0].sessionIds[0], 'finished:0')
  assert.equal(sortSessionGroups(groups, 'sessionId')[0].sessionIds[0], 'finished:0')
})

test('sequence cells preserve action kind, current article, and distance', () => {
  const cells = buildSessionActionCells(records[2], 5)

  assert.equal(cells.length, 5)
  assert.deepEqual(cells[2], {
    index: 2,
    kind: 'back',
    articleId: 1,
    revisit: false,
    distance: 1,
  })
  assert.equal(cells[4], null)
})

test('article and transition support are computed from filtered records', () => {
  assert.deepEqual(summarizeArticleSupport(records, 1), { sessionCount: 3, occurrenceCount: 3 })
  assert.equal(countSessionsWithTransition(records, 1, 2, 'forward'), 3)
  assert.equal(countSessionsWithTransition(records, 1, 1, 'back'), 1)
  assert.equal(countSessionsWithTransition(records, 1, 2, 'back'), 0)
})

test('pair metadata lookup returns the matching export entries', () => {
  const pairCounts = [{
    key: '0-2',
    start: 0,
    target: 2,
    totalCount: 3,
    finishedCount: 2,
    unfinishedCount: 1,
    initialDistance: 2,
  }]
  const summaries = [{
    ...pairCounts[0],
    uniqueSequenceCount: 2,
    commonArticles: [],
    commonTransitions: [],
    branchPoints: [],
    repeatedVisits: [],
    omittedArticleCount: 0,
    omittedTransitionCount: 0,
    omittedBranchCount: 0,
  }]
  const routes = [{
    ...pairCounts[0],
    distance: 2,
    articleIds: [0, 1, 2],
    verification: 'verified' as const,
    uniqueness: null,
  }]

  assert.equal(findPairCount(pairCounts, 0, 2)?.totalCount, 3)
  assert.ok(findPairSummary(summaries, 0, 2))
  assert.deepEqual(findShortestRoute(routes, 0, 2)?.articleIds, [0, 1, 2])
  assert.equal(findPairCount(pairCounts, 0, null), null)
})
