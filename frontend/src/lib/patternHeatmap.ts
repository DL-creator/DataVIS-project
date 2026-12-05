import type { SessionRecord } from '../types.js'

export type PatternRelationship =
  | 'steps-back'
  | 'steps-revisits'
  | 'steps-distance'
  | 'excess-distance'

export type PatternOutcome = 'all' | 'finished' | 'unfinished'
export type PatternValueMode = 'count' | 'rowPercent'

export interface PatternRelationshipOption {
  key: PatternRelationship
  label: string
  xLabel: string
  yLabel: string
}

export interface PatternCell {
  x: number
  y: number
  count: number
  rowTotal: number
  percentage: number
  sessionIds: string[]
}

export interface PatternHeatmap {
  relationship: PatternRelationship
  outcome: PatternOutcome
  xLabel: string
  yLabel: string
  xValues: number[]
  yValues: number[]
  cells: PatternCell[]
  validCount: number
  invalidCount: number
  maxCount: number
  maxPercentage: number
}

export const PATTERN_RELATIONSHIPS: PatternRelationshipOption[] = [
  {
    key: 'steps-back',
    label: 'Navigation steps × Back clicks',
    xLabel: 'Back clicks',
    yLabel: 'Navigation steps',
  },
  {
    key: 'steps-revisits',
    label: 'Navigation steps × Revisits',
    xLabel: 'Revisits',
    yLabel: 'Navigation steps',
  },
  {
    key: 'steps-distance',
    label: 'Navigation steps × Shortest-path distance',
    xLabel: 'Shortest-path distance',
    yLabel: 'Navigation steps',
  },
  {
    key: 'excess-distance',
    label: 'Excess steps × Shortest-path distance',
    xLabel: 'Shortest-path distance',
    yLabel: 'Excess steps',
  },
]

export function formatPatternCellKey(x: number, y: number): string {
  return `${x}:${y}`
}

export function getRelationshipOption(relationship: PatternRelationship): PatternRelationshipOption {
  return PATTERN_RELATIONSHIPS.find((option) => option.key === relationship)
    ?? PATTERN_RELATIONSHIPS[0]
}

export function filterPatternRecords(
  records: SessionRecord[],
  outcome: PatternOutcome,
  startId: number | null = null,
  targetId: number | null = null,
): SessionRecord[] {
  return records.filter((record) => {
    if (outcome !== 'all' && record.status !== outcome) {
      return false
    }
    if (startId !== null && record.start !== startId) {
      return false
    }
    if (targetId !== null && record.target !== targetId) {
      return false
    }
    return true
  })
}

function stepCount(record: SessionRecord): number {
  return record.rawStepArticles.split(';').filter(Boolean).length
}

function coordinatesFor(
  record: SessionRecord,
  relationship: PatternRelationship,
): { x: number; y: number } | null {
  const steps = stepCount(record)
  if (relationship === 'steps-back') {
    return { x: record.backClicks, y: steps }
  }
  if (relationship === 'steps-revisits') {
    return { x: record.effectiveRevisits, y: steps }
  }
  if (record.initialDistance === null || !record.targetKnown) {
    return null
  }
  if (relationship === 'steps-distance') {
    return { x: record.initialDistance, y: steps }
  }
  if (record.excessSteps === null || record.excessUndefinedReason !== null) {
    return null
  }
  return { x: record.initialDistance, y: record.excessSteps }
}

export function buildPatternHeatmap(
  records: SessionRecord[],
  relationship: PatternRelationship,
  outcome: PatternOutcome,
): PatternHeatmap {
  const option = getRelationshipOption(relationship)
  const selected = filterPatternRecords(records, outcome)
  const points: Array<{ x: number; y: number; record: SessionRecord }> = []
  let invalidCount = 0

  for (const record of selected) {
    const coordinates = coordinatesFor(record, relationship)
    if (!coordinates) {
      invalidCount += 1
      continue
    }
    points.push({ ...coordinates, record })
  }

  const xMin = points.length > 0 ? Math.min(...points.map((point) => point.x)) : 0
  const xMax = points.length > 0 ? Math.max(...points.map((point) => point.x)) : 0
  const yMin = points.length > 0 ? Math.min(...points.map((point) => point.y)) : 0
  const yMax = points.length > 0 ? Math.max(...points.map((point) => point.y)) : 0
  const xValues = points.length === 0
    ? []
    : Array.from({ length: xMax - xMin + 1 }, (_, index) => xMin + index)
  const yValues = points.length === 0
    ? []
    : Array.from({ length: yMax - yMin + 1 }, (_, index) => yMin + index)
  const rowTotals = new Map<number, number>()
  for (const point of points) {
    rowTotals.set(point.y, (rowTotals.get(point.y) ?? 0) + 1)
  }

  const cellsByKey = new Map<string, PatternCell>()
  for (const point of points) {
    const key = `${point.x}:${point.y}`
    const cell = cellsByKey.get(key) ?? {
      x: point.x,
      y: point.y,
      count: 0,
      rowTotal: rowTotals.get(point.y) ?? 0,
      percentage: 0,
      sessionIds: [],
    }
    cell.count += 1
    cell.sessionIds.push(point.record.id)
    cellsByKey.set(key, cell)
  }

  const cells = [...cellsByKey.values()]
    .map((cell) => ({
      ...cell,
      sessionIds: [...cell.sessionIds].sort(),
      percentage: cell.rowTotal > 0 ? (cell.count / cell.rowTotal) * 100 : 0,
    }))
    .sort((left, right) => left.y - right.y || left.x - right.x)

  return {
    relationship,
    outcome,
    xLabel: option.xLabel,
    yLabel: option.yLabel,
    xValues,
    yValues,
    cells,
    validCount: points.length,
    invalidCount,
    maxCount: Math.max(0, ...cells.map((cell) => cell.count)),
    maxPercentage: Math.max(0, ...cells.map((cell) => cell.percentage)),
  }
}
