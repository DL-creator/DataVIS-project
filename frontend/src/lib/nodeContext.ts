import type { SessionRecord, StepNodeStats } from '../types.js'
import { reconstructSessionEvents } from './navigationGraph.js'

export interface NodeOutgoingChoice {
  destinationIdentifier: string
  actionCount: number
  sessionIds: string[]
  available: boolean | null
}

export interface NodeContextSummary {
  availableDestinationCount: number | null
  observedDestinationCount: number
  observedAvailableDestinationCount: number
  hyperlinkChoiceCount: number
  validHyperlinkChoiceCount: number
  unexpectedHyperlinkChoiceCount: number
  backActionCount: number
  backSessionCount: number
  endedSessionCount: number
  unclassifiedActionCount: number
  topThreeChoiceCount: number
  availableUnobservedDestinationCount: number | null
  choices: NodeOutgoingChoice[]
}

export function summarizeNodeContext(
  node: StepNodeStats,
  records: SessionRecord[],
  articleIdentifiers: string[],
  availableDestinations: string[] | null,
): NodeContextSummary {
  const recordById = new Map(records.map((record) => [record.id, record]))
  const availableSet = availableDestinations === null
    ? null
    : new Set(availableDestinations)
  const choices = new Map<string, {
    actionCount: number
    sessionIds: Set<string>
    available: boolean | null
  }>()
  const backSessionIds = new Set<string>()
  let hyperlinkChoiceCount = 0
  let validHyperlinkChoiceCount = 0
  let unexpectedHyperlinkChoiceCount = 0
  let backActionCount = 0
  let endedSessionCount = 0
  let unclassifiedActionCount = 0

  for (const sessionId of node.sessionIds) {
    const record = recordById.get(sessionId)
    if (!record) {
      continue
    }

    const nextActionIndex = node.step + 1
    const nextEvent = reconstructSessionEvents(record).find(
      (event) => event.actionIndex === nextActionIndex && event.fromId === node.articleId,
    )
    if (!nextEvent) {
      if (nextActionIndex >= record.rawActionKinds.length) {
        endedSessionCount += 1
      } else {
        unclassifiedActionCount += 1
      }
      continue
    }

    if (nextEvent.kind === 'back') {
      backActionCount += 1
      backSessionIds.add(sessionId)
      continue
    }

    hyperlinkChoiceCount += 1
    const destinationIdentifier = articleIdentifiers[nextEvent.toId]
    if (destinationIdentifier === undefined) {
      unexpectedHyperlinkChoiceCount += 1
      continue
    }
    const available = availableSet === null
      ? null
      : availableSet.has(destinationIdentifier)
    const choice = choices.get(destinationIdentifier) ?? {
      actionCount: 0,
      sessionIds: new Set<string>(),
      available,
    }
    choice.actionCount += 1
    choice.sessionIds.add(sessionId)
    choices.set(destinationIdentifier, choice)
    if (available === true) {
      validHyperlinkChoiceCount += 1
    } else if (available === false) {
      unexpectedHyperlinkChoiceCount += 1
    }
  }

  const observedChoices = [...choices.entries()]
    .map(([destinationIdentifier, choice]) => ({
      destinationIdentifier,
      actionCount: choice.actionCount,
      sessionIds: [...choice.sessionIds],
      available: choice.available,
    }))
    .sort((left, right) => (
      right.actionCount - left.actionCount
      || left.destinationIdentifier.localeCompare(right.destinationIdentifier)
    ))
  const availableChoices = observedChoices.filter((choice) => choice.available === true)
  const availableDestinationCount = availableSet?.size ?? null
  const observedAvailableDestinationCount = availableChoices.length

  return {
    availableDestinationCount,
    observedDestinationCount: observedChoices.length,
    observedAvailableDestinationCount,
    hyperlinkChoiceCount,
    validHyperlinkChoiceCount,
    unexpectedHyperlinkChoiceCount,
    backActionCount,
    backSessionCount: backSessionIds.size,
    endedSessionCount,
    unclassifiedActionCount,
    topThreeChoiceCount: availableChoices
      .slice(0, 3)
      .reduce((sum, choice) => sum + choice.actionCount, 0),
    availableUnobservedDestinationCount: availableDestinationCount === null
      ? null
      : Math.max(0, availableDestinationCount - observedAvailableDestinationCount),
    choices: observedChoices,
  }
}
