import type { ActionKind, SessionRecord } from '../types.js'

const ACTION_KINDS: Record<string, ActionKind> = {
  f: 'forward',
  r: 'revisit',
  b: 'back',
}

export interface LaneCell {
  index: number
  kind: ActionKind
  articleId: number | null
  distance: number | null
  revisit: boolean
}

export interface TransitionRef {
  fromId: number
  toId: number
  kind: ActionKind
}

export interface SessionComparison {
  columnCount: number
  sharedArticles: number[]
  primaryOnlyArticles: number[]
  comparisonOnlyArticles: number[]
  sharedTransitions: TransitionRef[]
  primaryOnlyTransitions: TransitionRef[]
  comparisonOnlyTransitions: TransitionRef[]
  firstDivergence: number | null
}

function parseIds(value: string): number[] {
  return value.split(';').filter(Boolean).map(Number)
}

export function transitionKey(transition: TransitionRef): string {
  return `${transition.fromId}-${transition.toId}-${transition.kind}`
}

export function buildLane(record: SessionRecord, columnCount: number): Array<LaneCell | null> {
  const articles = parseIds(record.rawStepArticles)
  const codes = record.rawActionKinds.split('')
  return Array.from({ length: columnCount }, (_unused, index) => {
    const code = codes[index]
    if (!code) {
      return null
    }
    const articleId = articles[index] ?? null
    return {
      index,
      kind: ACTION_KINDS[code] ?? 'forward',
      articleId: articleId === -1 ? null : articleId,
      distance: record.rawStepDistances[index] ?? null,
      revisit: code === 'r',
    }
  })
}

export function rawTransitions(record: SessionRecord): TransitionRef[] {
  const articles = parseIds(record.rawStepArticles)
  return record.rawActionKinds.split('').flatMap((code, index) => {
    const articleId = articles[index]
    if (articleId === undefined || articleId === -1) {
      return []
    }
    const fromId = index === 0 ? record.start : articles[index - 1]
    if (fromId === -1) {
      return []
    }
    return [{
      fromId,
      toId: articleId,
      kind: ACTION_KINDS[code] ?? 'forward',
    }]
  })
}

function uniqueTransitions(record: SessionRecord): Map<string, TransitionRef> {
  return new Map(rawTransitions(record).map((transition) => [transitionKey(transition), transition]))
}

export function compareRecords(primary: SessionRecord, comparison: SessionRecord): SessionComparison {
  const primaryArticles = new Set(parseIds(primary.effectivePath))
  const comparisonArticles = new Set(parseIds(comparison.effectivePath))
  const primaryTransitions = uniqueTransitions(primary)
  const comparisonTransitions = uniqueTransitions(comparison)

  const sharedArticles = [...primaryArticles]
    .filter((articleId) => comparisonArticles.has(articleId))
    .sort((left, right) => left - right)
  const primaryOnlyArticles = [...primaryArticles]
    .filter((articleId) => !comparisonArticles.has(articleId))
    .sort((left, right) => left - right)
  const comparisonOnlyArticles = [...comparisonArticles]
    .filter((articleId) => !primaryArticles.has(articleId))
    .sort((left, right) => left - right)

  const sharedTransitions = [...primaryTransitions.values()]
    .filter((transition) => comparisonTransitions.has(transitionKey(transition)))
  const primaryOnlyTransitions = [...primaryTransitions.values()]
    .filter((transition) => !comparisonTransitions.has(transitionKey(transition)))
  const comparisonOnlyTransitions = [...comparisonTransitions.values()]
    .filter((transition) => !primaryTransitions.has(transitionKey(transition)))

  const columnCount = Math.max(primary.rawActionKinds.length, comparison.rawActionKinds.length)
  const primaryLane = buildLane(primary, columnCount)
  const comparisonLane = buildLane(comparison, columnCount)
  let firstDivergence: number | null = null
  for (let index = 0; index < columnCount; index += 1) {
    const left = primaryLane[index]
    const right = comparisonLane[index]
    if (!left || !right || left.kind !== right.kind || left.articleId !== right.articleId) {
      firstDivergence = index
      break
    }
  }

  return {
    columnCount,
    sharedArticles,
    primaryOnlyArticles,
    comparisonOnlyArticles,
    sharedTransitions,
    primaryOnlyTransitions,
    comparisonOnlyTransitions,
    firstDivergence,
  }
}

export function suggestComparisonRecord(
  records: SessionRecord[],
  primaryId: string | null,
): SessionRecord | null {
  const primary = records.find((record) => record.id === primaryId)
  if (!primary) {
    return null
  }
  const candidates = records.filter((record) => record.id !== primary.id)
  if (candidates.length === 0) {
    return null
  }
  return [...candidates].sort((left, right) => {
    const leftScore = Math.abs(left.backClicks - primary.backClicks)
      + Math.abs(left.effectiveLength - primary.effectiveLength)
      + Math.abs((left.excessSteps ?? 0) - (primary.excessSteps ?? 0))
    const rightScore = Math.abs(right.backClicks - primary.backClicks)
      + Math.abs(right.effectiveLength - primary.effectiveLength)
      + Math.abs((right.excessSteps ?? 0) - (primary.excessSteps ?? 0))
    return rightScore - leftScore || left.id.localeCompare(right.id)
  })[0]
}
