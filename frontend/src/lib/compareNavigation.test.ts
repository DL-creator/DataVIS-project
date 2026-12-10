import assert from 'node:assert/strict'
import test from 'node:test'
import { buildSequentialComparison } from './compareNavigation.js'
import type { SessionRecord } from '../types.js'

function makeRecord(): SessionRecord {
  return {
    id: 'finished:1',
    status: 'finished',
    start: 0,
    target: 3,
    targetKnown: true,
    pairable: true,
    rating: null,
    durationSeconds: null,
    initialDistance: 1,
    currentDistance: 0,
    excessSteps: 0,
    excessUndefinedReason: null,
    progress: 1,
    invalidTransitions: 0,
    trailingBackClick: false,
    rawLength: 4,
    effectiveLength: 2,
    backClicks: 1,
    rawRevisits: 0,
    effectiveRevisits: 0,
    revisitedArticles: '',
    endsWithBackClick: false,
    rawPath: '0;3;-1;3',
    effectivePath: '0;3',
    rawStepArticles: '0;3;0;3',
    rawStepDistances: [1, 0, 1, 0],
    rawActionKinds: 'ffbf',
    stepOpportunityShares: [null, 0.5, null, 0.5],
    pathDistances: [1, 0],
    effectiveRevisitFlags: '00',
    backClickPositions: [2],
  }
}

test('Compare aggregates original-graph opportunity shares only for forward decisions', () => {
  const result = buildSequentialComparison(
    [makeRecord()],
    [],
    [2, 1, 0, 0],
    [0, 0, 0, 0],
    [null, null, null, null],
    3,
  )

  assert.equal(result.series.availableProgressShare.a[1].mean, 0.5)
  assert.equal(result.series.availableProgressShare.a[2].mean, null)
  assert.equal(result.series.availableProgressShare.a[3].mean, 0.5)
  assert.deepEqual(result.opportunityChoice[1], {
    step: 1,
    countA: 1,
    countB: 0,
    availableA: 0.5,
    observedA: 1,
    availableB: null,
    observedB: null,
  })
})
