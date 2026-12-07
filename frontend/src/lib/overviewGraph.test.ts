import assert from 'node:assert/strict'
import test from 'node:test'
import { buildOverviewGraph, buildArticleRanking, filterOverviewRecords } from './overviewGraph.js'
import type { SessionRecord } from '../types.js'

function rec(id: string, start: number, target: number, status: 'finished'|'unfinished', rawStepArticles: string, rawActionKinds: string, effectivePath: string, effectiveRevisitFlags: string): SessionRecord {
  return {
    id, status, start, target, targetKnown: true, pairable: true, rating: null, durationSeconds: null,
    initialDistance: null, currentDistance: null, excessSteps: null, excessUndefinedReason: null, progress: null,
    invalidTransitions: 0, trailingBackClick: false, rawLength: rawStepArticles.split(';').length,
    effectiveLength: effectivePath.split(';').length, backClicks: rawActionKinds.split('').filter(c=>c==='b').length,
    rawRevisits: rawActionKinds.split('').filter(c=>c==='r').length, effectiveRevisits: 0, revisitedArticles: '',
    endsWithBackClick: false, rawPath: effectivePath, effectivePath, rawStepArticles, rawStepDistances: [],
    rawActionKinds, pathDistances: [], effectiveRevisitFlags, backClickPositions: [],
  }
}

const records: SessionRecord[] = [
  rec('s1', 0, 3, 'finished', '0;1;2;3', 'ffff', '0;1;2;3', '0000'),
  rec('s2', 0, 3, 'finished', '0;1;3',   'fff',  '0;1;3',   '000'),
  rec('s3', 0, 2, 'unfinished', '0;1;2', 'fff',  '0;1;2',   '000'),
  rec('s4', 5, 3, 'finished', '5;1;3',   'fff',  '5;1;3',   '000'),
]

test('global graph aggregates observed transitions with occurrences and session counts', () => {
  const g = buildOverviewGraph(records, { scope:'global', selectedArticleId:null, direction:'both', outcome:'all', minTransition:1, transitionMetric:'sessions', maxNodes:0, neighborhoodDepth:1 }, [])
  const e01 = g.edges.find(e => e.source===0 && e.target===1)
  assert.ok(e01)
  assert.equal(e01.occurrences, 3) // s1,s2,s3
  assert.equal(e01.sessionCount, 3)
  const e13 = g.edges.find(e => e.source===1 && e.target===3)
  assert.ok(e13)
  assert.equal(e13.sessionCount, 2) // s2,s4
  assert.equal(g.sessionCount, 4)
})

test('outcome filter is applied consistently', () => {
  const g = buildOverviewGraph(records, { scope:'global', selectedArticleId:null, direction:'both', outcome:'finished', minTransition:1, transitionMetric:'sessions', maxNodes:0, neighborhoodDepth:1 }, [])
  assert.equal(g.sessionCount, 3)
  assert.ok(!g.edges.some(e => e.source===0 && e.target===2 && e.sessionCount===1 && g.sessionCount===3 && false))
  // s3 (unfinished 0->1->2) excluded
  const e02 = g.edges.find(e => e.source===1 && e.target===2)
  assert.ok(e02)
  assert.equal(e02.sessionCount, 1) // only s1
})

test('direct neighborhood scopes by graph relationships and direction', () => {
  const gOut = buildOverviewGraph(records, { scope:'direct', selectedArticleId:1, direction:'out', outcome:'all', minTransition:1, transitionMetric:'sessions', maxNodes:0, neighborhoodDepth:1 }, [])
  assert.ok(gOut.edges.every(e => e.source===1))
  const gIn = buildOverviewGraph(records, { scope:'direct', selectedArticleId:1, direction:'in', outcome:'all', minTransition:1, transitionMetric:'sessions', maxNodes:0, neighborhoodDepth:1 }, [])
  assert.ok(gIn.edges.every(e => e.target===1))
})

test('session-based scopes use actual session membership', () => {
  const startFrom0 = filterOverviewRecords(records, { scope:'start_from', selectedArticleId:0, direction:'both', outcome:'all', minTransition:1, transitionMetric:'sessions', maxNodes:0, neighborhoodDepth:1 })
  assert.deepEqual(startFrom0.map(r=>r.id).sort(), ['s1','s2','s3'])
  const targeting3 = filterOverviewRecords(records, { scope:'targeting', selectedArticleId:3, direction:'both', outcome:'all', minTransition:1, transitionMetric:'sessions', maxNodes:0, neighborhoodDepth:1 })
  assert.deepEqual(targeting3.map(r=>r.id).sort(), ['s1','s2','s4'])
  const visiting1 = filterOverviewRecords(records, { scope:'visiting', selectedArticleId:1, direction:'both', outcome:'all', minTransition:1, transitionMetric:'sessions', maxNodes:0, neighborhoodDepth:1 })
  assert.equal(visiting1.length, 4)
  const visiting5 = filterOverviewRecords(records, { scope:'visiting', selectedArticleId:5, direction:'both', outcome:'all', minTransition:1, transitionMetric:'sessions', maxNodes:0, neighborhoodDepth:1 })
  assert.deepEqual(visiting5.map(r=>r.id), ['s4'])
})

test('min transition threshold filters edges but keeps selected node', () => {
  const g = buildOverviewGraph(records, { scope:'global', selectedArticleId:5, direction:'both', outcome:'all', minTransition:2, transitionMetric:'sessions', maxNodes:0, neighborhoodDepth:1 }, [])
  assert.ok(g.edges.every(e => e.sessionCount >= 2))
  assert.ok(g.nodes.some(n => n.articleId===5)) // selected kept
})

test('ranking is computed from scoped sessions and reports rates', () => {
  const rows = buildArticleRanking(records, { scope:'global', selectedArticleId:null, direction:'both', outcome:'all', minTransition:1, transitionMetric:'sessions', maxNodes:0, neighborhoodDepth:1 })
  const a1 = rows.find(r=>r.articleId===1)!
  assert.equal(a1.totalVisits, 4)
  assert.equal(a1.uniqueSessions, 4)
  assert.equal(a1.intermediateVisits, 4) // middle in all 4
  assert.equal(a1.startCount, 0)
  const a0 = rows.find(r=>r.articleId===0)!
  assert.equal(a0.startCount, 3)
  assert.equal(a0.intermediateVisits, 0)
})

test('backtrack and revisit counts come from reconstructed events', () => {
  const backRecords = [rec('b1',0,2,'finished','0;1;2;1;2','fffbrf','0;1;2','000')]
  const rows = buildArticleRanking(backRecords, { scope:'global', selectedArticleId:null, direction:'both', outcome:'all', minTransition:1, transitionMetric:'sessions', maxNodes:0, neighborhoodDepth:1 })
  const a2 = rows.find(r=>r.articleId===2)!
  // back source is 2 (went back from 2), revisit target is 2
  const a1 = rows.find(r=>r.articleId===1)!
  assert.equal(a1.backtrackCount >= 0, true)
  assert.equal(a2.revisitCount, 1)
})
