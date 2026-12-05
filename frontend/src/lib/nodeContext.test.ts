import assert from 'node:assert/strict'
import test from 'node:test'
import type { SessionRecord, StepNodeStats } from '../types.js'
import { summarizeNodeContext } from './nodeContext.js'

function makeRecord(
  id: string,
  rawStepArticles: string,
  rawActionKinds: string,
): SessionRecord {
  const path = rawStepArticles.split(';')
  return {
    id,
    status: 'finished',
    start: 0,
    target: Number(path[path.length - 1]),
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
    rawLength: rawActionKinds.length,
    effectiveLength: path.length,
    backClicks: rawActionKinds.split('').filter((kind) => kind === 'b').length,
    rawRevisits: 0,
    effectiveRevisits: 0,
    revisitedArticles: '',
    endsWithBackClick: rawActionKinds.endsWith('b'),
    rawPath: rawStepArticles,
    effectivePath: rawStepArticles,
    rawStepArticles,
    rawStepDistances: [],
    rawActionKinds,
    pathDistances: [],
    effectiveRevisitFlags: '',
    backClickPositions: [],
  }
}

const node: StepNodeStats = {
  key: '1:1',
  step: 1,
  articleId: 1,
  sessionCount: 5,
  visitCount: 5,
  revisitCount: 0,
  backArrivalCount: 1,
  sessionIds: ['click-1', 'click-2', 'unlisted', 'back', 'end'],
  arrivalKinds: { forward: 4, revisit: 0, back: 1 },
  outDegree: 2,
  distanceToTarget: 1,
  completionFinishedCount: 4,
  completionRate: 0.8,
}

test('outgoing choices separate hyperlink frequency, back actions, and terminal visits', () => {
  const records = [
    makeRecord('click-1', '0;1;2', 'fff'),
    makeRecord('click-2', '0;1;2', 'fff'),
    makeRecord('unlisted', '0;1;3', 'fff'),
    makeRecord('back', '0;1;0', 'ffb'),
    makeRecord('end', '0;1', 'ff'),
  ]

  const summary = summarizeNodeContext(
    node,
    records,
    ['A', 'B', 'C', 'D'],
    ['C', 'E'],
  )

  assert.equal(summary.availableDestinationCount, 2)
  assert.equal(summary.observedDestinationCount, 2)
  assert.equal(summary.observedAvailableDestinationCount, 1)
  assert.equal(summary.hyperlinkChoiceCount, 3)
  assert.equal(summary.validHyperlinkChoiceCount, 2)
  assert.equal(summary.unexpectedHyperlinkChoiceCount, 1)
  assert.equal(summary.topThreeChoiceCount, 2)
  assert.equal(summary.availableUnobservedDestinationCount, 1)
  assert.equal(summary.backActionCount, 1)
  assert.equal(summary.backSessionCount, 1)
  assert.equal(summary.endedSessionCount, 1)
  assert.deepEqual(
    summary.choices.map(({ destinationIdentifier, actionCount, available }) => (
      [destinationIdentifier, actionCount, available]
    )),
    [['C', 2, true], ['D', 1, false]],
  )
})

test('unknown available links are not misreported as unavailable', () => {
  const summary = summarizeNodeContext(
    node,
    [makeRecord('click-1', '0;1;2', 'fff')],
    ['A', 'B', 'C'],
    null,
  )

  assert.equal(summary.availableDestinationCount, null)
  assert.equal(summary.choices[0].available, null)
  assert.equal(summary.availableUnobservedDestinationCount, null)
})
