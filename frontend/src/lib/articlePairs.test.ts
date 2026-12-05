import assert from 'node:assert/strict'
import test from 'node:test'
import {
  formatArticleIdentifier,
  buildPairCountLookup,
  countSessionsByPair,
  countSessionsForPair,
  createArticleOptions,
  findArticleId,
  observedArticleOptions,
  prioritizeTargetOptions,
  chooseDefaultPair,
  searchArticles,
  filterSessionsByPair,
  buildSuggestedPairs,
} from './articlePairs.js'
import type { DetourSession, PairCount } from '../types.js'

function makeSession(id: number, start: number, target: number): DetourSession {
  return {
    id,
    status: 'finished',
    start,
    target,
    rating: 'NULL',
    durationSeconds: null,
    initialDistance: 2,
    excessSteps: 1,
    rawPath: '0;1;2',
    effectivePath: '0;1;2',
    rawStepArticles: '0;1;2',
    rawStepDistances: [2, 1, 0],
    rawActionKinds: 'fff',
    pathDistances: [2, 1, 0],
    effectiveRevisitFlags: '000',
    backClickPositions: [],
    backClicks: 0,
    rawRevisits: 0,
    effectiveRevisits: 0,
    revisitedArticles: '',
    endsWithBackClick: false,
  }
}

const identifiers = ['Bird', 'Great_white_shark', 'Batman', 'Wood', 'Other_%28band%29']
const options = createArticleOptions(identifiers)

test('article labels decode identifiers and replace underscores', () => {
  assert.equal(formatArticleIdentifier('Great_white_shark'), 'Great white shark')
  assert.equal(formatArticleIdentifier('Other_%28band%29'), 'Other (band)')
})

test('article search matches decoded labels and raw identifiers', () => {
  assert.deepEqual(
    searchArticles(options, 'great white').map((option) => option.id),
    [1],
  )
  assert.deepEqual(
    searchArticles(options, 'WOOD').map((option) => option.id),
    [3],
  )
  assert.equal(findArticleId(options, 'Batman'), 2)
  assert.equal(findArticleId(options, 'Missing'), null)
})

test('exported pair counts use total session counts', () => {
  const index = buildPairCountLookup([
    {
      key: '0-1',
      start: 0,
      target: 1,
      totalCount: 12,
      finishedCount: 8,
      unfinishedCount: 4,
      initialDistance: 2,
    },
  ])

  assert.equal(countSessionsForPair(index, 0, 1), 12)
})

test('pair counts and session lookup use the combined pair key', () => {
  const sessions = [
    makeSession(1, 0, 1),
    makeSession(2, 0, 1),
    makeSession(3, 2, 3),
  ]
  const counts = countSessionsByPair(sessions)

  assert.equal(countSessionsForPair(counts, 0, 1), 2)
  assert.equal(countSessionsForPair(counts, null, 1), 0)
  assert.deepEqual(filterSessionsByPair(sessions, 2, 3).map((session) => session.id), [3])
})

test('suggested pairs use observed counts and skip unavailable articles', () => {
  const counts = countSessionsByPair([
    makeSession(1, 0, 1),
    makeSession(2, 2, 3),
  ])

  const suggestions = buildSuggestedPairs(options, counts)

  assert.equal(suggestions.find((pair) => pair.startIdentifier === 'Bird')?.sessionCount, 1)
  assert.equal(suggestions.find((pair) => pair.startIdentifier === 'Batman')?.sessionCount, 1)
  assert.ok(suggestions.every((pair) => pair.sessionCount > 0))
})

test('default pair prefers a configured example, then the largest observed pair', () => {
  const counts = countSessionsByPair([
    makeSession(1, 2, 3),
    makeSession(2, 0, 1),
    makeSession(3, 0, 1),
  ])

  const configured = chooseDefaultPair(options, counts)
  assert.deepEqual(configured, {
    startId: 0,
    targetId: 1,
    sessionCount: 2,
    source: 'default',
  })

  const withoutConfigured = countSessionsByPair([
    makeSession(1, 0, 4),
    makeSession(2, 0, 4),
  ])
  const fallback = chooseDefaultPair(options, withoutConfigured)
  assert.deepEqual(fallback, {
    startId: 0,
    targetId: 4,
    sessionCount: 2,
    source: 'largest',
  })
})

test('target options prioritize observed targets for the chosen start', () => {
  const pairCounts: PairCount[] = [
    { key: '0-2', start: 0, target: 2, totalCount: 12, finishedCount: 8, unfinishedCount: 4, initialDistance: 2 },
    { key: '0-1', start: 0, target: 1, totalCount: 30, finishedCount: 20, unfinishedCount: 10, initialDistance: 1 },
    { key: '0-0', start: 0, target: 0, totalCount: 5, finishedCount: 3, unfinishedCount: 2, initialDistance: 0 },
    { key: '1-3', start: 1, target: 3, totalCount: 40, finishedCount: 20, unfinishedCount: 20, initialDistance: 1 },
  ]

  assert.deepEqual(
    prioritizeTargetOptions(options, pairCounts, 0).map((option) => option.id),
    [1, 2, 0, 3, 4],
  )
  assert.deepEqual(prioritizeTargetOptions(options, pairCounts, null), options)
})

test('article dropdowns only offer articles with observed sessions', () => {
  const pairCounts: PairCount[] = [
    { key: '0-1', start: 0, target: 1, totalCount: 30, finishedCount: 20, unfinishedCount: 10, initialDistance: 1 },
    { key: '0-2', start: 0, target: 2, totalCount: 12, finishedCount: 8, unfinishedCount: 4, initialDistance: 2 },
    { key: '1-3', start: 1, target: 3, totalCount: 40, finishedCount: 20, unfinishedCount: 20, initialDistance: 1 },
    { key: '0-0', start: 0, target: 0, totalCount: 5, finishedCount: 3, unfinishedCount: 2, initialDistance: 0 },
  ]

  assert.deepEqual(
    observedArticleOptions(options, pairCounts, 'start', null).map((option) => option.id),
    [0, 1],
  )
  assert.deepEqual(
    observedArticleOptions(options, pairCounts, 'start', 1).map((option) => option.id),
    [0],
  )
  assert.deepEqual(
    observedArticleOptions(options, pairCounts, 'target', null).map((option) => option.id),
    [3, 1, 2],
  )
  assert.deepEqual(
    observedArticleOptions(options, pairCounts, 'target', 0).map((option) => option.id),
    [1, 2],
  )
})
