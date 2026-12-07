import type { SessionRecord } from '../types.js'
import { formatArticleIdentifier } from './articlePairs.js'
import { reconstructTransitions } from './overviewGraph.js'
import { parseArticleIds } from './sessionRecords.js'

export type MatrixMode = 'observed' | 'startTarget' | 'structural'
export type MatrixMetric = 'sessions' | 'occurrences' | 'proportion'
export type MatrixOutcome = 'all' | 'finished' | 'unfinished'
export type MatrixActionFilter = 'all' | 'forward' | 'back'
export type MatrixOrdering = 'alphabetical' | 'incoming' | 'outgoing' | 'visits' | 'category' | 'community'
export type MatrixScale = 'linear' | 'log'

export interface MatrixConfig {
  mode: MatrixMode
  outcome: MatrixOutcome
  action: MatrixActionFilter
  metric: MatrixMetric
  scale: MatrixScale
  ordering: MatrixOrdering
  minTransition: number
  category: string | null
}

export interface MatrixCell {
  key: string
  source: number
  target: number
  sessions: number
  occurrences: number
  proportion: number
  available: boolean
  sampleSessionId: string | null
}

export interface MatrixData {
  config: MatrixConfig
  order: number[]
  indexById: Map<number, number>
  cells: MatrixCell[]
  cellByKey: Map<string, MatrixCell>
  cellsBySourceIndex: MatrixCell[][]
  outgoingByArticle: Map<number, MatrixCell[]>
  incomingByArticle: Map<number, MatrixCell[]>
  missingSourceIds: number[]
  maxValue: number
  articleCount: number
  nonzeroCount: number
  totalCellsBeforeThreshold: number
  sessionCount: number
  contributingSessionCount: number
  orderKey: string
  communityByArticle: Map<number, number> | null
}

interface CellAggregate {
  source: number
  target: number
  sessionIds: Set<string>
  occurrences: number
  sampleSessionId: string | null
  available: boolean
}

export interface MatrixBuildInput {
  records: SessionRecord[]
  articles: string[]
  articleOutLinks: Array<string[] | null>
  articleCategories: Array<string[] | null>
}

export function formatMatrixCellKey(source: number, target: number): string {
  return `${source}:${target}`
}

export function matrixArticleLabel(articles: string[], articleId: number): string {
  const identifier = articles[articleId]
  return identifier ? formatArticleIdentifier(identifier) : `Article ${articleId}`
}

export function collectMatrixCategories(articleCategories: Array<string[] | null>): string[] {
  const categories = new Set<string>()
  for (const articleCategoryList of articleCategories) {
    for (const category of articleCategoryList ?? []) {
      categories.add(category)
    }
  }
  return [...categories].sort((left, right) => left.localeCompare(right))
}

export function filterMatrixRecords(
  records: SessionRecord[],
  outcome: MatrixOutcome,
): SessionRecord[] {
  return records.filter((record) => outcome === 'all' || record.status === outcome)
}

function primaryCategory(
  articleCategories: Array<string[] | null>,
  articleId: number,
): string {
  const categories = articleCategories[articleId]
  if (categories === null || categories === undefined) {
    return '\uffff Unavailable'
  }
  return categories[0] ?? '\ufffe Uncategorized'
}

function compareLabels(
  articles: string[],
  left: number,
  right: number,
): number {
  return matrixArticleLabel(articles, left).localeCompare(matrixArticleLabel(articles, right))
    || left - right
}

function communityLabels(
  universe: number[],
  cells: MatrixCell[],
  mode: MatrixMode,
): Map<number, number> {
  const adjacency = new Map<number, Map<number, number>>()
  for (const articleId of universe) {
    adjacency.set(articleId, new Map())
  }
  for (const cell of cells) {
    if (cell.source === cell.target) {
      continue
    }
    const weight = mode === 'structural' ? 1 : Math.max(1, cell.sessions)
    const sourceNeighbors = adjacency.get(cell.source)
    const targetNeighbors = adjacency.get(cell.target)
    if (!sourceNeighbors || !targetNeighbors) {
      continue
    }
    sourceNeighbors.set(cell.target, (sourceNeighbors.get(cell.target) ?? 0) + weight)
    targetNeighbors.set(cell.source, (targetNeighbors.get(cell.source) ?? 0) + weight)
  }

  const labels = new Map<number, number>(universe.map((articleId) => [articleId, articleId]))
  const sortedUniverse = [...universe].sort((left, right) => left - right)
  for (let iteration = 0; iteration < 12; iteration += 1) {
    let changed = false
    for (const articleId of sortedUniverse) {
      const labelWeights = new Map<number, number>()
      const neighbors = adjacency.get(articleId)
      if (!neighbors) {
        continue
      }
      for (const [neighborId, weight] of neighbors) {
        const label = labels.get(neighborId)
        if (label === undefined) {
          continue
        }
        labelWeights.set(label, (labelWeights.get(label) ?? 0) + weight)
      }
      if (labelWeights.size === 0) {
        continue
      }
      let bestLabel = labels.get(articleId) ?? articleId
      let bestWeight = labelWeights.get(bestLabel) ?? -1
      for (const [label, weight] of labelWeights) {
        if (weight > bestWeight || (weight === bestWeight && label < bestLabel)) {
          bestLabel = label
          bestWeight = weight
        }
      }
      if (bestLabel !== labels.get(articleId)) {
        labels.set(articleId, bestLabel)
        changed = true
      }
    }
    if (!changed) {
      break
    }
  }
  return labels
}

function orderArticles(
  config: MatrixConfig,
  universe: number[],
  articles: string[],
  articleCategories: Array<string[] | null>,
  cells: MatrixCell[],
  visits: Map<number, number>,
): { order: number[]; communityByArticle: Map<number, number> | null } {
  const incoming = new Map<number, number>()
  const outgoing = new Map<number, number>()
  for (const articleId of universe) {
    incoming.set(articleId, 0)
    outgoing.set(articleId, 0)
  }
  const weight = (cell: MatrixCell) => config.mode === 'structural' ? 1 : cell.sessions
  for (const cell of cells) {
    incoming.set(cell.target, (incoming.get(cell.target) ?? 0) + weight(cell))
    outgoing.set(cell.source, (outgoing.get(cell.source) ?? 0) + weight(cell))
  }

  if (config.ordering === 'alphabetical') {
    return { order: [...universe].sort((left, right) => compareLabels(articles, left, right)), communityByArticle: null }
  }
  if (config.ordering === 'incoming') {
    return {
      order: [...universe].sort((left, right) => (
        (incoming.get(right) ?? 0) - (incoming.get(left) ?? 0)
        || compareLabels(articles, left, right)
      )),
      communityByArticle: null,
    }
  }
  if (config.ordering === 'outgoing') {
    return {
      order: [...universe].sort((left, right) => (
        (outgoing.get(right) ?? 0) - (outgoing.get(left) ?? 0)
        || compareLabels(articles, left, right)
      )),
      communityByArticle: null,
    }
  }
  if (config.ordering === 'visits') {
    return {
      order: [...universe].sort((left, right) => (
        (visits.get(right) ?? 0) - (visits.get(left) ?? 0)
        || compareLabels(articles, left, right)
      )),
      communityByArticle: null,
    }
  }
  if (config.ordering === 'category') {
    return {
      order: [...universe].sort((left, right) => (
        primaryCategory(articleCategories, left).localeCompare(primaryCategory(articleCategories, right))
        || compareLabels(articles, left, right)
      )),
      communityByArticle: null,
    }
  }

  const communityByArticle = communityLabels(universe, cells, config.mode)
  const groups = new Map<number, number[]>()
  for (const articleId of universe) {
    const community = communityByArticle.get(articleId) ?? articleId
    const group = groups.get(community)
    if (group) {
      group.push(articleId)
    } else {
      groups.set(community, [articleId])
    }
  }
  const communityIds = [...groups.keys()].sort((left, right) => (
    (groups.get(right)?.length ?? 0) - (groups.get(left)?.length ?? 0)
    || left - right
  ))
  const order = communityIds.flatMap((community) => (
    [...(groups.get(community) ?? [])].sort((left, right) => compareLabels(articles, left, right))
  ))
  return { order, communityByArticle }
}

function hashOrder(order: number[]): string {
  let hash = 2166136261
  for (const articleId of order) {
    hash ^= articleId + 1
    hash = Math.imul(hash, 16777619)
  }
  return `${order.length}:${hash >>> 0}`
}

export function buildMatrixData(
  records: SessionRecord[],
  articles: string[],
  articleOutLinks: Array<string[] | null>,
  articleCategories: Array<string[] | null>,
  config: MatrixConfig,
): MatrixData {
  const allArticleIds = articles.map((_article, articleId) => articleId)
  const universe = config.category === null
    ? allArticleIds
    : allArticleIds.filter((articleId) => articleCategories[articleId]?.includes(config.category as string))
  const universeSet = new Set(universe)
  const filteredRecords = filterMatrixRecords(records, config.outcome)
  const cellAggregates = new Map<string, CellAggregate>()
  const contributingSessionIds = new Set<string>()

  function ensureCell(source: number, target: number, available = true): CellAggregate | null {
    if (!universeSet.has(source) || !universeSet.has(target)) {
      return null
    }
    const key = formatMatrixCellKey(source, target)
    let cell = cellAggregates.get(key)
    if (!cell) {
      cell = {
        source,
        target,
        sessionIds: new Set<string>(),
        occurrences: 0,
        sampleSessionId: null,
        available,
      }
      cellAggregates.set(key, cell)
    }
    return cell
  }

  if (config.mode === 'structural') {
    const idByIdentifier = new Map<string, number>()
    articles.forEach((identifier, articleId) => idByIdentifier.set(identifier, articleId))
    for (const source of universe) {
      const outLinks = articleOutLinks[source]
      if (outLinks === null || outLinks === undefined) {
        continue
      }
      const targets = new Set<number>()
      for (const identifier of outLinks) {
        const target = idByIdentifier.get(identifier)
        if (target !== undefined && target !== source) {
          targets.add(target)
        }
      }
      for (const target of targets) {
        ensureCell(source, target)
      }
    }
  } else if (config.mode === 'startTarget') {
    for (const record of filteredRecords) {
      if (!record.targetKnown || record.target < 0 || record.start < 0) {
        continue
      }
      const cell = ensureCell(record.start, record.target)
      if (!cell) {
        continue
      }
      if (!cell.sessionIds.has(record.id)) {
        cell.sessionIds.add(record.id)
        cell.occurrences += 1
        cell.sampleSessionId ??= record.id
        contributingSessionIds.add(record.id)
      }
    }
  } else {
    for (const record of filteredRecords) {
      for (const event of reconstructTransitions(record)) {
        if (config.action === 'back' && event.kind !== 'back') {
          continue
        }
        if (config.action === 'forward' && event.kind === 'back') {
          continue
        }
        const cell = ensureCell(event.fromId, event.toId)
        if (!cell) {
          continue
        }
        cell.occurrences += 1
        cell.sessionIds.add(record.id)
        cell.sampleSessionId ??= record.id
        contributingSessionIds.add(record.id)
      }
    }
  }

  const allCells: MatrixCell[] = [...cellAggregates.values()].map((aggregate) => ({
    key: formatMatrixCellKey(aggregate.source, aggregate.target),
    source: aggregate.source,
    target: aggregate.target,
    sessions: aggregate.sessionIds.size,
    occurrences: aggregate.occurrences,
    proportion: 0,
    available: aggregate.available,
    sampleSessionId: aggregate.sampleSessionId,
  }))

  const sourceOccurrences = new Map<number, number>()
  for (const cell of allCells) {
    sourceOccurrences.set(cell.source, (sourceOccurrences.get(cell.source) ?? 0) + cell.occurrences)
  }
  for (const cell of allCells) {
    const total = sourceOccurrences.get(cell.source) ?? 0
    cell.proportion = total > 0 ? cell.occurrences / total : 0
  }

  const minimum = Math.max(1, config.minTransition)
  const thresholdMetric = config.metric === 'occurrences' ? 'occurrences' : 'sessions'
  const cells = config.mode === 'structural'
    ? allCells
    : allCells.filter((cell) => (
      thresholdMetric === 'occurrences'
        ? cell.occurrences >= minimum
        : cell.sessions >= minimum
    ))

  const visits = articleVisits(records, config.outcome, universeSet)
  const { order, communityByArticle } = orderArticles(
    config,
    universe,
    articles,
    articleCategories,
    cells,
    visits,
  )
  const indexById = new Map<number, number>()
  order.forEach((articleId, index) => indexById.set(articleId, index))

  const cellsBySourceIndex: MatrixCell[][] = order.map(() => [])
  const outgoingByArticle = new Map<number, MatrixCell[]>()
  const incomingByArticle = new Map<number, MatrixCell[]>()
  for (const articleId of universe) {
    outgoingByArticle.set(articleId, [])
    incomingByArticle.set(articleId, [])
  }
  for (const cell of cells) {
    const sourceIndex = indexById.get(cell.source)
    if (sourceIndex !== undefined) {
      cellsBySourceIndex[sourceIndex].push(cell)
    }
    outgoingByArticle.get(cell.source)?.push(cell)
    incomingByArticle.get(cell.target)?.push(cell)
  }
  for (const row of cellsBySourceIndex) {
    row.sort((left, right) => (
      (indexById.get(left.target) ?? 0) - (indexById.get(right.target) ?? 0)
    ))
  }

  const missingSourceIds = config.mode === 'structural'
    ? universe.filter((articleId) => articleOutLinks[articleId] === null || articleOutLinks[articleId] === undefined)
    : []

  const values = cells.map((cell) => matrixCellValue(cell, config.metric, config.mode))
  return {
    config,
    order,
    indexById,
    cells,
    cellByKey: new Map(allCells.map((cell) => [cell.key, cell])),
    cellsBySourceIndex,
    outgoingByArticle,
    incomingByArticle,
    missingSourceIds,
    maxValue: Math.max(0, ...values),
    articleCount: universe.length,
    nonzeroCount: cells.length,
    totalCellsBeforeThreshold: allCells.length,
    sessionCount: filteredRecords.length,
    contributingSessionCount: contributingSessionIds.size,
    orderKey: hashOrder(order),
    communityByArticle,
  }
}

export function matrixCellValue(
  cell: MatrixCell,
  metric: MatrixMetric,
  mode: MatrixMode,
): number {
  if (mode === 'structural') {
    return cell.available ? 1 : 0
  }
  if (metric === 'occurrences') {
    return cell.occurrences
  }
  if (metric === 'proportion') {
    return cell.proportion
  }
  return cell.sessions
}

export function matrixColorFraction(
  value: number,
  maximum: number,
  scale: MatrixScale,
): number | null {
  if (!Number.isFinite(value) || value <= 0 || !Number.isFinite(maximum) || maximum <= 0) {
    return null
  }
  if (scale === 'log') {
    return Math.log1p(value) / Math.log1p(maximum)
  }
  return Math.min(1, value / maximum)
}

export function matrixMetricLabel(metric: MatrixMetric, mode: MatrixMode): string {
  if (mode === 'structural') {
    return 'Structural hyperlink'
  }
  if (metric === 'occurrences') {
    return 'Total occurrences'
  }
  if (metric === 'proportion') {
    return 'Outgoing proportion'
  }
  return 'Unique sessions'
}

export function formatMatrixValue(value: number, metric: MatrixMetric, mode: MatrixMode): string {
  if (mode === 'structural') {
    return value > 0 ? 'Link exists' : 'No link'
  }
  if (metric === 'proportion') {
    return `${(value * 100).toFixed(1)}%`
  }
  return Math.round(value).toLocaleString()
}

export function matrixLegendValues(
  maximum: number,
  scale: MatrixScale,
  count = 6,
): number[] {
  const safeCount = Math.max(2, Math.round(count))
  if (!Number.isFinite(maximum) || maximum <= 0) {
    return [0]
  }
  if (scale === 'log') {
    return Array.from({ length: safeCount }, (_, index) => (
      index === 0 ? 0 : Math.expm1(Math.log1p(maximum) * (index / (safeCount - 1)))
    ))
  }
  return Array.from({ length: safeCount }, (_, index) => maximum * (index / (safeCount - 1)))
}

export function articleVisits(
  records: SessionRecord[],
  outcome: MatrixOutcome,
  articleIds: Set<number>,
): Map<number, number> {
  const visits = new Map<number, number>()
  for (const record of filterMatrixRecords(records, outcome)) {
    for (const articleId of parseArticleIds(record.effectivePath)) {
      if (articleIds.has(articleId)) {
        visits.set(articleId, (visits.get(articleId) ?? 0) + 1)
      }
    }
  }
  return visits
}
