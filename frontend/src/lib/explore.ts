import type {
  ActionKind,
  PairCount,
  PairSummary,
  SessionRecord,
  ShortestRouteReference,
  SequenceGroup,
  ExploreFilters,
} from '../types.js'
import { pairKey } from './pairs.js'

const ACTION_KINDS: Record<string, ActionKind> = {
  f: 'forward',
  r: 'revisit',
  b: 'back',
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

function parseIds(value: string): number[] {
  return value.split(';').filter(Boolean).map(Number)
}

export function filterRecords(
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

export function filteredStatusCounts(records: SessionRecord[]): {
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

export function groupSequences(records: SessionRecord[], limit = 12): SequenceGroup[] {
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

export function sortSequenceGroups(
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

export function hiddenSessionCount(
  groups: SequenceGroup[],
  filteredCount: number,
): number {
  return filteredCount - groups.reduce((sum, group) => sum + group.sessionCount, 0)
}

export function buildSequenceCells(
  record: SessionRecord,
  columnCount: number,
): Array<{
  index: number
  kind: ActionKind
  articleId: number | null
  revisit: boolean
  distance: number | null
} | null> {
  const articles = parseIds(record.rawStepArticles)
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
      kind: ACTION_KINDS[code] ?? 'forward',
      articleId: articleId === -1 ? null : articleId,
      revisit: code === 'r',
      distance: distances[index] ?? null,
    }
  })
}

export function articleSupport(
  records: SessionRecord[],
  articleId: number,
): { sessionCount: number; occurrenceCount: number } {
  let sessionCount = 0
  let occurrenceCount = 0
  for (const record of records) {
    const articles = parseIds(record.effectivePath)
    const occurrences = articles.filter((id) => id === articleId).length
    if (occurrences > 0) {
      sessionCount += 1
      occurrenceCount += occurrences
    }
  }
  return { sessionCount, occurrenceCount }
}

export function transitionSupport(
  records: SessionRecord[],
  fromId: number,
  toId: number,
  kind?: ActionKind,
): number {
  let sessionCount = 0
  for (const record of records) {
    const articles = parseIds(record.rawStepArticles)
    const codes = record.rawActionKinds.split('')
    let matched = false
    for (let index = 0; index < codes.length; index += 1) {
      const previous = index === 0 ? record.start : articles[index - 1]
      const current = articles[index]
      if (previous !== fromId || current !== toId) {
        continue
      }
      if (kind && ACTION_KINDS[codes[index]] !== kind) {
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

export function pairCountForPair(
  pairCounts: PairCount[],
  startId: number | null,
  targetId: number | null,
): PairCount | null {
  if (startId === null || targetId === null) {
    return null
  }
  const key = pairKey(startId, targetId)
  return pairCounts.find((count) => count.key === key) ?? null
}

export function pairSummaryForPair(
  summaries: PairSummary[],
  startId: number | null,
  targetId: number | null,
): PairSummary | null {
  if (startId === null || targetId === null) {
    return null
  }
  const key = pairKey(startId, targetId)
  return summaries.find((summary) => summary.key === key) ?? null
}

export function shortestRouteForPair(
  routes: ShortestRouteReference[],
  startId: number | null,
  targetId: number | null,
): ShortestRouteReference | null {
  if (startId === null || targetId === null) {
    return null
  }
  const key = pairKey(startId, targetId)
  return routes.find((route) => route.key === key) ?? null
}
