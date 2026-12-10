import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildLane,
  compareRecords,
  rawTransitions,
  suggestComparisonRecord,
} from './sessionComparison.js'
import type { SessionRecord } from '../types.js'

function makeRecord(
  id: string,
  overrides: Partial<SessionRecord> = {},
): SessionRecord {
  return {
    id,
    status: 'finished',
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
    rawLength: 2,
    effectiveLength: 2,
    backClicks: 0,
    rawRevisits: 0,
    effectiveRevisits: 0,
    revisitedArticles: '',
    endsWithBackClick: false,
    rawPath: '0;2',
    effectivePath: '0;2',
    rawStepArticles: '1;2',
    rawStepDistances: [1, 0],
    rawActionKinds: 'ff',
    pathDistances: [2, 0],
    effectiveRevisitFlags: '00',
    backClickPositions: [],
    ...overrides,
  }
}

test('buildLane preserves action kind, article, distance, and revisit flags', () => {
  const record = makeRecord('finished:1', {
    rawActionKinds: 'frb',
    rawStepArticles: '1;1;-1',
    rawStepDistances: [1, 1, 2],
  })

  assert.deepEqual(buildLane(record, 4), [
    { index: 0, kind: 'forward', articleId: 1, distance: 1, revisit: false },
    { index: 1, kind: 'revisit', articleId: 1, distance: 1, revisit: true },
    { index: 2, kind: 'back', articleId: null, distance: 2, revisit: false },
    null,
  ])
})

test('rawTransitions skips back actions and uses preceding article', () => {
  const record = makeRecord('finished:1', {
    rawActionKinds: 'frf',
    rawStepArticles: '1;1;2',
  })

  assert.deepEqual(rawTransitions(record), [
    { fromId: 0, toId: 1, kind: 'forward' },
    { fromId: 1, toId: 1, kind: 'revisit' },
    { fromId: 1, toId: 2, kind: 'forward' },
  ])
})

test('compareRecords reports shared and unique actions plus first divergence', () => {
  const primary = makeRecord('finished:1', {
    effectivePath: '0;1;2',
    rawActionKinds: 'frf',
    rawStepArticles: '1;1;2',
  })
  const comparison = makeRecord('unfinished:2', {
    status: 'unfinished',
    effectivePath: '0;2',
    rawActionKinds: 'fbf',
    rawStepArticles: '1;-1;2',
  })

  const result = compareRecords(primary, comparison)

  assert.equal(result.columnCount, 3)
  assert.deepEqual(result.sharedArticles, [0, 2])
  assert.deepEqual(result.primaryOnlyArticles, [1])
  assert.deepEqual(result.comparisonOnlyArticles, [])
  assert.equal(result.sharedTransitions.length, 1)
  assert.equal(result.primaryOnlyTransitions.length, 2)
  assert.equal(result.comparisonOnlyTransitions.length, 0)
  assert.equal(result.firstDivergence, 1)
})

test('suggestComparisonRecord prefers the strongest same-pair contrast', () => {
  const primary = makeRecord('finished:1', {
    backClicks: 0,
    effectiveLength: 2,
    excessSteps: 0,
  })
  const similar = makeRecord('finished:2', {
    backClicks: 0,
    effectiveLength: 2,
    excessSteps: 0,
  })
  const contrast = makeRecord('finished:3', {
    backClicks: 3,
    effectiveLength: 6,
    excessSteps: 4,
  })

  assert.equal(suggestComparisonRecord([primary, similar, contrast], primary.id)?.id, contrast.id)
  assert.equal(suggestComparisonRecord([primary, similar, contrast], null), null)
})
