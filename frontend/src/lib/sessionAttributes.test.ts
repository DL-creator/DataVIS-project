import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildBinnedPair,
  buildHistogram,
  buildSessionAttributeData,
  computeAttributeDomain,
  computeSplatterThreshold,
  createAttributeAxis,
  filterRecordsByIds,
  filterRecordsByOutcome,
  formatAttributeValue,
  makeAttributeAxis,
  sessionsInRegion,
  SESSION_ATTRIBUTE_BY_KEY,
} from './sessionAttributes.js'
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
    rating: '3',
    durationSeconds: 120,
    initialDistance: 2,
    currentDistance: null,
    excessSteps: 0,
    excessUndefinedReason: null,
    progress: null,
    invalidTransitions: 0,
    trailingBackClick: false,
    rawLength: 3,
    effectiveLength: 3,
    backClicks: 0,
    rawRevisits: 0,
    effectiveRevisits: 0,
    revisitedArticles: '',
    endsWithBackClick: false,
    rawPath: '0;1;2',
    effectivePath: '0;1;2',
    rawStepArticles: '0;1;2',
    rawStepDistances: [2, 1, 0],
    rawActionKinds: 'fff',
    pathDistances: [2, 1, 0],
    effectiveRevisitFlags: '000',
    backClickPositions: [],
    ...overrides,
  }
}

const records = [
  makeRecord('a'),
  makeRecord('b', {
    durationSeconds: 60,
    rawLength: 6,
    effectiveLength: 6,
    backClicks: 2,
    effectiveRevisits: 1,
    rawActionKinds: 'ffffbb',
  }),
  makeRecord('c', {
    status: 'unfinished',
    durationSeconds: null,
    initialDistance: 3,
    excessSteps: null,
    excessUndefinedReason: 'unfinished session',
    rawLength: 1,
    effectiveLength: 1,
  }),
  makeRecord('d', {
    rawLength: 4,
    effectiveLength: 4,
    backClicks: 1,
    effectiveRevisits: 2,
    rawActionKinds: 'fff b',
  }),
]

test('attribute definitions derive navigation measures without counting the landing page', () => {
  const data = buildSessionAttributeData(records)
  assert.equal(data.columns.actions.values[0], 2)
  assert.equal(data.columns.forwardClicks.values[1], 3)
  assert.equal(data.columns.backClicks.values[1], 2)
  assert.equal(data.columns.uniqueArticles.values[1], 5)
  assert.equal(data.columns.revisits.values[1], 1)
  assert.equal(data.columns.duration.values[1], 60)
})

test('rates return null when the denominator is zero and never substitute zero', () => {
  const data = buildSessionAttributeData(records)
  const emptyEffectiveRecord = makeRecord('empty-effective', {
    rawLength: 1,
    effectiveLength: 0,
    effectiveRevisits: 0,
    excessSteps: null,
    excessUndefinedReason: 'no effective path',
  })
  const emptyEffective = buildSessionAttributeData([emptyEffectiveRecord])

  assert.ok(Number.isNaN(data.columns.backRate.values[2]))
  assert.equal(data.columns.backRate.values[1], 2 / 5)
  assert.equal(data.columns.revisitRate.values[2], 0)
  assert.equal(data.columns.revisitRate.values[0], 0)
  assert.ok(Number.isNaN(emptyEffective.columns.revisitRate.values[0]))
  assert.ok(Number.isNaN(data.columns.excessSteps.values[2]))
  assert.equal(data.columns.excessSteps.values[0], 0)
  assert.equal(data.columns.excessSteps.missing, 1)
})

test('outcome and id filtering preserve record order', () => {
  assert.deepEqual(filterRecordsByOutcome(records, 'finished').map((record) => record.id), ['a', 'b', 'd'])
  assert.deepEqual(filterRecordsByOutcome(records, 'unfinished').map((record) => record.id), ['c'])
  assert.deepEqual(
    filterRecordsByIds(records, new Set(['d', 'a'])).map((record) => record.id),
    ['a', 'd'],
  )
})

test('quantile domains clip heavy tails while full range keeps the maximum', () => {
  const tail = Array.from({ length: 100 }, (_, index) => makeRecord(`s${index}`, {
    durationSeconds: index === 99 ? 10_000 : index,
  }))
  const data = buildSessionAttributeData(tail)
  const clipped = computeAttributeDomain(data.columns.duration, { quantile: 0.9 })
  const full = computeAttributeDomain(data.columns.duration, { fullRange: true })

  assert.equal(clipped.clipped, true)
  assert.ok(clipped.max < 10_000)
  assert.equal(clipped.clippedHigh, 10)
  assert.equal(clipped.clippedLow, 0)
  assert.equal(full.clipped, false)
  assert.equal(full.max, 10_000)
  assert.equal(full.clippedHigh, 0)
})

test('integer attributes use unit bins and clamp values to the axis', () => {
  const data = buildSessionAttributeData(records)
  const definition = SESSION_ATTRIBUTE_BY_KEY.backClicks
  const axis = makeAttributeAxis(definition, 0, 3, 24)

  assert.equal(axis.integer, true)
  assert.equal(axis.binWidth, 1)
  assert.equal(axis.binCount, 3)
  assert.equal(buildHistogram(data.columns.backClicks, axis).counts.reduce((sum, value) => sum + value, 0), 4)
})

test('binned pairs skip missing values and count valid sessions once', () => {
  const data = buildSessionAttributeData(records)
  const domain = (min: number, max: number) => ({ min, max, dataMin: min, dataMax: max, clipped: false, quantile: 0.98, clippedLow: 0, clippedHigh: 0 })
  const xAxis = createAttributeAxis(data.columns.actions, domain(0, 6), 8)
  const yAxis = createAttributeAxis(data.columns.backClicks, domain(0, 3), 8)
  const pair = buildBinnedPair(data, 'actions', 'backClicks', xAxis, yAxis)

  assert.equal(pair.valid, 4)
  assert.equal(pair.missingX, 0)
  assert.equal(pair.missingY, 0)
  assert.equal(pair.missingEither, 0)
  assert.equal(pair.counts.reduce((sum, value) => sum + value, 0), 4)

  const missingPair = buildBinnedPair(data, 'actions', 'excessSteps', xAxis, createAttributeAxis(data.columns.excessSteps, domain(0, 2), 4))
  assert.equal(missingPair.valid, 3)
  assert.equal(missingPair.missingY, 1)
  assert.equal(missingPair.missingEither, 1)
})

test('region selection returns every session inside the value rectangle', () => {
  const data = buildSessionAttributeData(records)
  const indexes = sessionsInRegion(data, 'actions', 'backClicks', 1, 5, 1, 2)
  assert.deepEqual(indexes, [1, 3])
})

test('splatter threshold keeps at least one observation per sparse bin', () => {
  const data = buildSessionAttributeData(records)
  const domain = (min: number, max: number) => ({ min, max, dataMin: min, dataMax: max, clipped: false, quantile: 0.98, clippedLow: 0, clippedHigh: 0 })
  const xAxis = createAttributeAxis(data.columns.actions, domain(0, 6), 8)
  const yAxis = createAttributeAxis(data.columns.backClicks, domain(0, 3), 8)
  const pair = buildBinnedPair(data, 'actions', 'backClicks', xAxis, yAxis)
  const threshold = computeSplatterThreshold(pair)
  assert.ok(threshold >= 2)
})

test('attribute values are formatted with units and missing labels', () => {
  assert.equal(formatAttributeValue(SESSION_ATTRIBUTE_BY_KEY.actions, 12), '12')
  assert.equal(formatAttributeValue(SESSION_ATTRIBUTE_BY_KEY.backRate, 0.25), '25.0%')
  assert.equal(formatAttributeValue(SESSION_ATTRIBUTE_BY_KEY.duration, 125), '2m 5s')
  assert.equal(formatAttributeValue(SESSION_ATTRIBUTE_BY_KEY.duration, null), 'Not available')
})

