import assert from 'node:assert/strict'
import test from 'node:test'
import { buildMatrixData, matrixCellValue } from './matrixData.js'
import type { SessionRecord } from '../types.js'

function rec(
  id: string,
  status: 'finished' | 'unfinished',
  start: number,
  target: number,
  rawStepArticles: string,
  rawActionKinds: string,
  effectivePath: string,
): SessionRecord {
  return {
    id,
    status,
    start,
    target,
    targetKnown: target >= 0,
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
    rawLength: rawStepArticles.split(';').length,
    effectiveLength: effectivePath.split(';').length,
    backClicks: rawActionKinds.split('').filter((code) => code === 'b').length,
    rawRevisits: rawActionKinds.split('').filter((code) => code === 'r').length,
    effectiveRevisits: 0,
    revisitedArticles: '',
    endsWithBackClick: false,
    rawPath: effectivePath,
    effectivePath,
    rawStepArticles,
    rawStepDistances: [],
    rawActionKinds,
    pathDistances: [],
    effectiveRevisitFlags: '',
    backClickPositions: [],
  }
}

const articles = ['A', 'B', 'C', 'D']
const categories = [['subject.X'], ['subject.X'], ['subject.Y'], ['subject.Y']]
const outLinks = [
  ['B', 'C'],
  ['C'],
  [],
  null,
]

const records = [
  rec('s1', 'finished', 0, 2, '0;1;2;1', 'fffb', '0;1'),
  rec('s2', 'unfinished', 0, 3, '0;1;1', 'ffr', '0;1'),
]

const baseConfig = {
  mode: 'observed' as const,
  outcome: 'all' as const,
  action: 'all' as const,
  metric: 'sessions' as const,
  scale: 'linear' as const,
  ordering: 'alphabetical' as const,
  minTransition: 1,
  category: null,
}

test('observed transitions use reconstructed actions and count sessions/occurrences', () => {
  const data = buildMatrixData(records, articles, outLinks, categories, baseConfig)
  const ab = data.cellByKey.get('0:1')
  const bc = data.cellByKey.get('1:2')
  const back = data.cellByKey.get('2:1')
  const self = data.cellByKey.get('1:1')
  assert.ok(ab)
  assert.equal(ab.sessions, 2)
  assert.equal(ab.occurrences, 2)
  assert.ok(bc)
  assert.equal(bc.sessions, 1)
  assert.equal(bc.occurrences, 1)
  assert.ok(back)
  assert.equal(back.sessions, 1)
  assert.equal(back.occurrences, 1)
  assert.ok(self)
  assert.equal(self.sessions, 1)
  assert.equal(self.occurrences, 1)
})

test('outcome, min transition and action filters affect observed matrix', () => {
  const finished = buildMatrixData(records, articles, outLinks, categories, { ...baseConfig, outcome: 'finished' })
  assert.equal(finished.sessionCount, 1)
  assert.equal(finished.cellByKey.get('0:1')?.sessions, 1)
  assert.equal(finished.cellByKey.get('1:1'), undefined)

  const min2 = buildMatrixData(records, articles, outLinks, categories, { ...baseConfig, minTransition: 2 })
  assert.deepEqual(min2.cells.map((cell) => cell.key), ['0:1'])

  const backOnly = buildMatrixData(records, articles, outLinks, categories, { ...baseConfig, action: 'back' })
  assert.deepEqual(backOnly.cells.map((cell) => cell.key).sort(), ['2:1'])
})

test('start-target matrix uses intended target and includes unfinished sessions', () => {
  const data = buildMatrixData(records, articles, outLinks, categories, { ...baseConfig, mode: 'startTarget' })
  assert.deepEqual(data.cells.map((cell) => cell.key).sort(), ['0:2', '0:3'])
  assert.equal(data.cellByKey.get('0:3')?.sessions, 1)
})

test('structural matrix is based on hyperlinks and tracks missing sources', () => {
  const data = buildMatrixData(records, articles, outLinks, categories, { ...baseConfig, mode: 'structural', metric: 'sessions' })
  assert.deepEqual(data.cells.map((cell) => cell.key).sort(), ['0:1', '0:2', '1:2'])
  assert.deepEqual(data.missingSourceIds, [3])
  assert.equal(matrixCellValue(data.cellByKey.get('0:1')!, 'sessions', 'structural'), 1)
})

test('orderings and log-safe zero handling are deterministic', () => {
  const alphabetical = buildMatrixData(records, articles, outLinks, categories, { ...baseConfig, ordering: 'alphabetical' })
  const incoming = buildMatrixData(records, articles, outLinks, categories, { ...baseConfig, ordering: 'incoming' })
  assert.deepEqual(alphabetical.order, [0, 1, 2, 3])
  assert.equal(incoming.order[0], 1)
  assert.equal(matrixCellValue({ ...alphabetical.cellByKey.get('0:1')!, sessions: 0, occurrences: 0, proportion: 0 }, 'sessions', 'observed'), 0)
})
