import type {
  ActionKind,
  PairCount,
  PairSummary,
  SessionRecord,
  ShortestRouteReference,
  SequenceGroup,
  ExploreFilters,
} from '../types.js'
import { formatPairKey } from './articlePairs.js'
import { actionKindFromCode, parseArticleIds } from './sessionRecords.js'

export interface SelectedOccurrence {
  key: string
  step: number
  articleId: number
}

export const DEFAULT_EXPLORE_FILTERS: ExploreFilters = {
  statuses: ['finished', 'unfinished'],
  minSteps: null,
  maxSteps: null,
  backtracking: 'all',
  minBackClicks: 0,
  maxBackClicks: null,
  revisits: 'all',
  minRevisits: 0,
  maxRevisits: null,
  minTransitionSessions: 1,
}



export function filterSessionRecords(
  records: SessionRecord[],
  filters: ExploreFilters,
): SessionRecord[] {
  return records.filter((record) => {
    if (!filters.statuses.includes(record.status)) {
      return false
    }
    const stepCount = record.rawStepArticles.split(';').filter(Boolean).length
    if (filters.minSteps !== null && stepCount < filters.minSteps) {
      return false
    }
    if (filters.maxSteps !== null && stepCount > filters.maxSteps) {
      return false
    }
    if (filters.backtracking === 'with' && record.backClicks === 0) {
      return false
    }
    if (filters.backtracking === 'without' && record.backClicks > 0) {
      return false
    }
    if (record.backClicks < Math.max(0, filters.minBackClicks)) {
      return false
    }
    if (filters.maxBackClicks !== null && record.backClicks > filters.maxBackClicks) {
      return false
    }
    if (filters.revisits === 'with' && record.effectiveRevisits === 0) {
      return false
    }
    if (filters.revisits === 'without' && record.effectiveRevisits > 0) {
      return false
    }
    if (record.effectiveRevisits < Math.max(0, filters.minRevisits)) {
      return false
    }
    if (filters.maxRevisits !== null && record.effectiveRevisits > filters.maxRevisits) {
      return false
    }
    return true
  })
}

export function countSessionStatuses(records: SessionRecord[]): {
  total: number
  finished: number
  unfinished: number
} {
  return {
    total: records.length,
    finished: records.filter((record) => record.status === 'finished').length,
    unfinished: records.filter((record) => record.status === 'unfinished').length,
  }
}

export function groupSessionsByRawPath(records: SessionRecord[], limit = 12): SequenceGroup[] {
  const groups = new Map<string, SessionRecord[]>()
  for (const record of records) {
    const group = groups.get(record.rawPath) ?? []
    group.push(record)
    groups.set(record.rawPath, group)
  }
  return [...groups.entries()]
    .map(([key, group]) => ({
      key,
      sessionIds: group.map((record) => record.id),
      sessionCount: group.length,
      rawPath: key,
    }))
    .sort((left, right) => right.sessionCount - left.sessionCount || left.key.localeCompare(right.key))
    .slice(0, limit)
}

export type SequenceSort = 'support' | 'shortest' | 'sessionId'

export function sortSessionGroups(
  groups: SequenceGroup[],
  sort: SequenceSort,
): SequenceGroup[] {
  const pathLength = (group: SequenceGroup) => group.rawPath.split(';').filter(Boolean).length
  return [...groups].sort((left, right) => {
    if (sort === 'shortest') {
      return pathLength(left) - pathLength(right) || right.sessionCount - left.sessionCount
    }
    if (sort === 'sessionId') {
      return left.sessionIds[0].localeCompare(right.sessionIds[0])
    }
    return right.sessionCount - left.sessionCount || left.key.localeCompare(right.key)
  })
}

export function countHiddenSessions(
  groups: SequenceGroup[],
  filteredCount: number,
): number {
  return filteredCount - groups.reduce((sum, group) => sum + group.sessionCount, 0)
}

export function buildSessionActionCells(
  record: SessionRecord,
  columnCount: number,
): Array<{
  index: number
  kind: ActionKind
  articleId: number | null
  revisit: boolean
  distance: number | null
} | null> {
  const articles = parseArticleIds(record.rawStepArticles)
  const distances = record.rawStepDistances
  const kinds = record.rawActionKinds.split('')
  return Array.from({ length: columnCount }, (_unused, index) => {
    const code = kinds[index]
    if (!code) {
      return null
    }
    const articleId = articles[index] ?? null
    return {
      index,
      kind: actionKindFromCode(code),
      articleId: articleId === -1 ? null : articleId,
      revisit: code === 'r',
      distance: distances[index] ?? null,
    }
  })
}

export function summarizeArticleSupport(
  records: SessionRecord[],
  articleId: number,
): { sessionCount: number; occurrenceCount: number } {
  let sessionCount = 0
  let occurrenceCount = 0
  for (const record of records) {
    const articles = parseArticleIds(record.effectivePath)
    const occurrences = articles.filter((id) => id === articleId).length
    if (occurrences > 0) {
      sessionCount += 1
      occurrenceCount += occurrences
    }
  }
  return { sessionCount, occurrenceCount }
}

export function matchesExploreGroup(
  record: SessionRecord,
  group: CompareExploreGroup,
): boolean {
  switch (group.preset) {
    case 'all':
      return true
    case 'finished':
      return record.status === 'finished'
    case 'unfinished':
      return record.status === 'unfinished'
    case 'firstClickHigher':
      return typeof record.firstClickOutDegreeChange === 'number'
        && record.firstClickOutDegreeChange > 0
    case 'firstClickEqualLower':
      return typeof record.firstClickOutDegreeChange === 'number'
        && record.firstClickOutDegreeChange <= 0
    case 'hubQualityHigh':
      return typeof record.firstClickHubQuality === 'number'
        && record.firstClickHubQuality >= group.threshold
    case 'hubQualityLow':
      return typeof record.firstClickHubQuality === 'number'
        && record.firstClickHubQuality < group.threshold
    case 'hubQualityRange':
      return typeof record.firstClickHubQuality === 'number'
        && record.firstClickHubQuality >= (group.hubMin ?? 0)
        && record.firstClickHubQuality <= (group.hubMax ?? 1)
    case 'shortestRoute':
      return record.excessSteps === 0
    case 'nonShortestRoute':
      return typeof record.excessSteps === 'number' && record.excessSteps > 0
    case 'backtracked':
      return record.backClicks > 0
    case 'noBacktracking':
      return record.backClicks === 0
    case 'highEffort':
      return (Math.max(0, record.rawLength - 1)) >= group.threshold
    case 'lowEffort':
      return (Math.max(0, record.rawLength - 1)) < group.threshold
    case 'patternsSelection':
      return group.patternSessionIds !== null
        && group.patternSessionIds.includes(record.id)
    case 'patternsComplement':
      return group.patternSessionIds !== null
        && !group.patternSessionIds.includes(record.id)
    default:
      return false
  }
}

function actionCount(record: SessionRecord): number {
  return Math.max(0, record.rawLength - 1)
}

export function filterSessionRecordsByCompareGroups(
  records: SessionRecord[],
  context: CompareExploreContext,
): { selected: SessionRecord[]; all: SessionRecord[] } {
  const matchedA: string[] = []
  const matchedB: string[] = []
  const allSelected = new Set<string>()

  for (const record of records) {
    const matchesA = matchesExploreGroup(record, context.groupA)
    const matchesB = matchesExploreGroup(record, context.groupB)
    if (matchesA) {
      matchedA.push(record.id)
      allSelected.add(record.id)
    }
    if (matchesB) {
      matchedB.push(record.id)
      allSelected.add(record.id)
    }
  }

  const selectedSet = new Set(allSelected)
  const selectedRecords = records.filter((record) => selectedSet.has(record.id))

  return { selected: selectedRecords, all: records }
}

export function countSessionsWithTransition(
  records: SessionRecord[],
  fromId: number,
  toId: number,
  kind?: ActionKind,
): number {
  let sessionCount = 0
  for (const record of records) {
    const articles = parseArticleIds(record.rawStepArticles)
    const codes = record.rawActionKinds.split('')
    let matched = false
    for (let index = 0; index < codes.length; index += 1) {
      const previous = index === 0 ? record.start : articles[index - 1]
      const current = articles[index]
      if (previous !== fromId || current !== toId) {
        continue
      }
      if (kind && actionKindFromCode(codes[index]) !== kind) {
        continue
      }
      matched = true
      break
    }
    if (matched) {
      sessionCount += 1
    }
  }
  return sessionCount
}

export function findPairCount(
  pairCounts: PairCount[],
  startId: number | null,
  targetId: number | null,
): PairCount | null {
  if (startId === null || targetId === null) {
    return null
  }
  const key = formatPairKey(startId, targetId)
  return pairCounts.find((count) => count.key === key) ?? null
}

export function findPairSummary(
  summaries: PairSummary[],
  startId: number | null,
  targetId: number | null,
): PairSummary | null {
  if (startId === null || targetId === null) {
    return null
  }
  const key = formatPairKey(startId, targetId)
  return summaries.find((summary) => summary.key === key) ?? null
}

export function findShortestRoute(
  routes: ShortestRouteReference[],
  startId: number | null,
  targetId: number | null,
): ShortestRouteReference | null {
  if (startId === null || targetId === null) {
    return null
  }
  const key = formatPairKey(startId, targetId)
  return routes.find((route) => route.key === key) ?? null
}
