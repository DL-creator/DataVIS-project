import assert from 'node:assert/strict'
import test from 'node:test'
import { buildPatternHeatmap, filterPatternRecords } from './patternHeatmap.js'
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
    excessSteps: 0,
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
    rawPath: '0;1;2',
    effectivePath: '0;1;2',
    rawStepArticles: '1;2',
    rawStepDistances: [1, 0],
    rawActionKinds: 'ff',
    pathDistances: [2, 0],
    effectiveRevisitFlags: '00',
    backClickPositions: [],
    ...overrides,
  }
}

const records = [
  makeRecord('a'),
  makeRecord('b'),
  makeRecord('c', {
    status: 'unfinished',
    backClicks: 1,
    effectiveRevisits: 1,
    rawStepArticles: '1;0;2',
    rawLength: 3,
    excessSteps: 1,
  }),
  makeRecord('d', {
    backClicks: 2,
    rawStepArticles: '1;2;1;2',
    rawLength: 4,
    initialDistance: 3,
    excessSteps: 1,
  }),
]

function cellAt(cells: ReturnType<typeof buildPatternHeatmap>['cells'], x: number, y: number) {
  return cells.find((cell) => cell.x === x && cell.y === y)
}

test('heatmap uses exact integer axes and counts matching sessions', () => {
  const heatmap = buildPatternHeatmap(records, 'steps-back', 'all')

  assert.deepEqual(heatmap.xValues, [0, 1, 2])
  assert.deepEqual(heatmap.yValues, [2, 3, 4])
  assert.equal(heatmap.xLabel, 'Back clicks')
  assert.equal(heatmap.yLabel, 'Navigation steps')
  assert.deepEqual(cellAt(heatmap.cells, 0, 2)?.sessionIds, ['a', 'b'])
  assert.equal(cellAt(heatmap.cells, 0, 2)?.count, 2)
  assert.equal(cellAt(heatmap.cells, 1, 3)?.percentage, 100)
  assert.equal(heatmap.maxCount, 2)
  assert.equal(heatmap.invalidCount, 0)
})

test('outcome filter removes non-matching sessions before counting', () => {
  assert.equal(filterPatternRecords(records, 'finished').length, 3)

  const heatmap = buildPatternHeatmap(records, 'steps-back', 'finished')

  assert.deepEqual(heatmap.xValues, [0, 1, 2])
  assert.deepEqual(heatmap.yValues, [2, 3, 4])
  assert.equal(heatmap.validCount, 3)
  assert.equal(cellAt(heatmap.cells, 1, 3), undefined)
})

test('start and target filters are optional and conjunctive', () => {
  const scopedRecords = [
    makeRecord('a', { start: 1, target: 3 }),
    makeRecord('b', { start: 1, target: 4 }),
    makeRecord('c', { start: 2, target: 3 }),
  ]

  assert.equal(filterPatternRecords(scopedRecords, 'all').length, 3)
  assert.equal(filterPatternRecords(scopedRecords, 'all', 1).length, 2)
  assert.equal(filterPatternRecords(scopedRecords, 'all', null, 3).length, 2)
  assert.equal(filterPatternRecords(scopedRecords, 'all', 1, 4).length, 1)
  assert.equal(filterPatternRecords(scopedRecords, 'finished', 2, 4).length, 0)
})

test('revisits relationship uses reconstructed effective revisits', () => {
  const heatmap = buildPatternHeatmap(records, 'steps-revisits', 'all')

  assert.equal(heatmap.xLabel, 'Revisits')
  assert.equal(cellAt(heatmap.cells, 1, 3)?.sessionIds[0], 'c')
})

test('distance relationships exclude sessions without valid shortest-path metrics', () => {
  const withInvalid = [
    ...records,
    makeRecord('no-distance', { initialDistance: null }),
    makeRecord('no-excess', { excessSteps: null, excessUndefinedReason: 'path unavailable' }),
    makeRecord('unknown-target', { targetKnown: false, initialDistance: 2 }),
  ]

  const stepsDistance = buildPatternHeatmap(withInvalid, 'steps-distance', 'all')
  assert.equal(stepsDistance.validCount, 5)
  assert.equal(stepsDistance.invalidCount, 2)
  assert.equal(cellAt(stepsDistance.cells, 2, 2)?.count, 3)

  const excessDistance = buildPatternHeatmap(withInvalid, 'excess-distance', 'all')
  assert.equal(excessDistance.validCount, 4)
  assert.equal(excessDistance.invalidCount, 3)
  assert.equal(excessDistance.yLabel, 'Excess steps')
  assert.equal(cellAt(excessDistance.cells, 2, 0)?.count, 2)
})

test('row-normalized percentages recalculate from the current row total', () => {
  const rowRecords = [
    makeRecord('a'),
    makeRecord('b'),
    makeRecord('c', { backClicks: 1 }),
  ]

  const heatmap = buildPatternHeatmap(rowRecords, 'steps-back', 'all')

  assert.equal(cellAt(heatmap.cells, 0, 2)?.rowTotal, 3)
  assert.equal(cellAt(heatmap.cells, 0, 2)?.count, 2)
  assert.ok(Math.abs((cellAt(heatmap.cells, 0, 2)?.percentage ?? 0) - 200 / 3) < 0.001)
  assert.ok(Math.abs((cellAt(heatmap.cells, 1, 2)?.percentage ?? 0) - 100 / 3) < 0.001)
  assert.ok(heatmap.maxPercentage > 66 && heatmap.maxPercentage < 67)
})

test('gaps in exact axes remain zero-frequency cells rather than invalid sessions', () => {
  const heatmap = buildPatternHeatmap(records, 'steps-back', 'all')

  assert.ok(heatmap.xValues.includes(1))
  assert.equal(cellAt(heatmap.cells, 1, 2), undefined)
  assert.equal(heatmap.invalidCount, 0)
})
