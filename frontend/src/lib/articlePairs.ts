import type {
  ArticleOption,
  PairCount,
  PairDefinition,
  ResolvedPair,
  SuggestedPair,
} from '../types.js'

interface PairReference {
  start: number
  target: number
}

export const DEFAULT_PAIR_DEFINITIONS: readonly PairDefinition[] = [
  {
    startIdentifier: 'Bird',
    targetIdentifier: 'Great_white_shark',
    rationale: 'Strong repeated route with a compact alternative and visible backtracking.',
  },
  {
    startIdentifier: 'Batman',
    targetIdentifier: 'Wood',
    rationale: 'Many branches and back clicks without effective revisits.',
  },
  {
    startIdentifier: 'Pyramid',
    targetIdentifier: 'Bean',
    rationale: 'High-volume case with frequent backtracking and revisits.',
  },
  {
    startIdentifier: 'Beer',
    targetIdentifier: 'Sun',
    rationale: 'Short task where a common observed route is also a shortest route.',
  },
  {
    startIdentifier: 'England',
    targetIdentifier: 'God',
    rationale: 'Compact case where the common route is longer than the shortest route.',
  },
]

export function formatArticleIdentifier(identifier: string): string {
  let decoded = identifier
  try {
    decoded = decodeURIComponent(identifier)
  } catch {
    decoded = identifier
  }
  return decoded.replace(/_/g, ' ')
}

export function createArticleOptions(identifiers: string[]): ArticleOption[] {
  return identifiers.map((identifier, id) => {
    const label = formatArticleIdentifier(identifier)
    return {
      id,
      identifier,
      label,
      searchText: `${label} ${identifier} ${identifier.replace(/_/g, ' ')}`.toLowerCase(),
    }
  })
}

export function searchArticles(
  options: ArticleOption[],
  query: string,
  limit = 40,
): ArticleOption[] {
  const needle = query.trim().toLowerCase()
  if (!needle) {
    return options.slice(0, limit)
  }
  return options
    .filter((option) => option.searchText.includes(needle))
    .slice(0, limit)
}

export function findArticleId(
  options: ArticleOption[],
  identifier: string,
): number | null {
  const target = identifier.toLowerCase()
  return options.find(
    (option) =>
      option.identifier.toLowerCase() === target
      || option.label.toLowerCase() === target,
  )?.id ?? null
}

export function formatPairKey(startId: number, targetId: number): string {
  return `${startId}-${targetId}`
}

export function prioritizeTargetOptions(
  options: ArticleOption[],
  pairCounts: PairCount[],
  startId: number | null,
): ArticleOption[] {
  if (startId === null) {
    return options
  }
  const countsForStart = pairCounts
    .filter((count) => count.start === startId && count.target !== startId && count.totalCount > 0)
    .sort((left, right) => right.totalCount - left.totalCount || left.target - right.target)
  const optionById = new Map(options.map((option) => [option.id, option]))
  const prioritized = countsForStart
    .map((count) => optionById.get(count.target))
    .filter((option): option is ArticleOption => option !== undefined)
  const prioritizedIds = new Set(prioritized.map((option) => option.id))
  return [...prioritized, ...options.filter((option) => !prioritizedIds.has(option.id))]
}

export function observedArticleOptions(
  options: ArticleOption[],
  pairCounts: PairCount[],
  role: 'start' | 'target',
  counterpartId: number | null,
): ArticleOption[] {
  const totals = new Map<number, number>()
  for (const count of pairCounts) {
    if (count.totalCount <= 0 || count.start === count.target) {
      continue
    }
    if (role === 'start') {
      if (counterpartId !== null && count.target !== counterpartId) {
        continue
      }
      totals.set(count.start, (totals.get(count.start) ?? 0) + count.totalCount)
    } else {
      if (counterpartId !== null && count.start !== counterpartId) {
        continue
      }
      totals.set(count.target, (totals.get(count.target) ?? 0) + count.totalCount)
    }
  }

  const optionById = new Map(options.map((option) => [option.id, option]))
  return [...totals.entries()]
    .sort((left, right) => right[1] - left[1] || left[0] - right[0])
    .map(([id]) => optionById.get(id))
    .filter((option): option is ArticleOption => option !== undefined)
}

export function countSessionsByPair<T extends PairReference>(sessions: T[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const session of sessions) {
    const key = formatPairKey(session.start, session.target)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

export function buildPairCountLookup(pairCounts: PairCount[]): Map<string, number> {
  return new Map(pairCounts.map((count) => [formatPairKey(count.start, count.target), count.totalCount]))
}

export function countSessionsForPair(
  counts: Map<string, number>,
  startId: number | null,
  targetId: number | null,
): number {
  if (startId === null || targetId === null) {
    return 0
  }
  return counts.get(formatPairKey(startId, targetId)) ?? 0
}

export function filterSessionsByPair<T extends PairReference>(
  sessions: T[],
  startId: number | null,
  targetId: number | null,
): T[] {
  if (startId === null || targetId === null) {
    return []
  }
  return sessions.filter(
    (session) => session.start === startId && session.target === targetId,
  )
}

export function buildSuggestedPairs(
  options: ArticleOption[],
  counts: Map<string, number>,
): SuggestedPair[] {
  return DEFAULT_PAIR_DEFINITIONS.flatMap((definition) => {
    const startId = findArticleId(options, definition.startIdentifier)
    const targetId = findArticleId(options, definition.targetIdentifier)
    if (startId === null || targetId === null) {
      return []
    }
    const start = options[startId]
    const target = options[targetId]
    return [{
      startId,
      targetId,
      startLabel: start.label,
      targetLabel: target.label,
      startIdentifier: start.identifier,
      targetIdentifier: target.identifier,
      sessionCount: countSessionsForPair(counts, startId, targetId),
      rationale: definition.rationale,
    }]
  })
}

export function chooseDefaultPair(
  options: ArticleOption[],
  counts: Map<string, number>,
): ResolvedPair | null {
  for (const suggestion of buildSuggestedPairs(options, counts)) {
    if (suggestion.sessionCount > 0) {
      return {
        startId: suggestion.startId,
        targetId: suggestion.targetId,
        sessionCount: suggestion.sessionCount,
        source: 'default',
      }
    }
  }

  let largest: ResolvedPair | null = null
  for (const [key, sessionCount] of counts) {
    const [startText, targetText] = key.split('-')
    const startId = Number(startText)
    const targetId = Number(targetText)
    if (!Number.isInteger(startId) || !Number.isInteger(targetId)) {
      continue
    }
    if (largest === null || sessionCount > largest.sessionCount) {
      largest = { startId, targetId, sessionCount, source: 'largest' }
    }
  }
  return largest
}
