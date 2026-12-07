import type { SessionRecord, SessionStatus } from '../types.js'

export type SessionOutcomeFilter = 'all' | SessionStatus

export type PatternRepresentation = 'standard' | 'binned' | 'splatter'

export type PatternDensityMode = 'count' | 'proportion'

export type PatternColorScale = 'linear' | 'log'

export type SessionAttributeKey =
  | 'actions'
  | 'forwardClicks'
  | 'backClicks'
  | 'uniqueArticles'
  | 'revisits'
  | 'duration'
  | 'backRate'
  | 'revisitRate'
  | 'initialDistance'
  | 'excessSteps'
  | 'startOutDegree'
  | 'firstClickOutDegree'
  | 'firstClickOutDegreeChange'
  | 'firstClickHubQuality'
  | 'meanVisitedOutDegree'
  | 'maxVisitedOutDegree'
  | 'meanVisitedWordCount'
  | 'firstClickProgress'
  | 'progressMakingClickShare'
  | 'distancePreservingClickShare'
  | 'distanceIncreasingClickShare'

export type SessionAttributeKind = 'count' | 'duration' | 'rate'

export interface SessionAttributeContext {
  articleOutDegree: Array<number | null>
  articleOutLinks: Array<string[] | null>
  articleTextWordCount: Array<number | null>
  articleIdByIdentifier?: Record<string, number>
  maxNeighborOutDegree?: Array<number | null>
}

export interface SessionAttributeDefinition {
  key: SessionAttributeKey
  label: string
  shortLabel: string
  description: string
  unit: string
  kind: SessionAttributeKind
  integer: boolean
  requiresFinished: boolean
  getValue: (record: SessionRecord, context?: SessionAttributeContext) => number | null
}

function firstClickArticle(record: SessionRecord): number | null {
  const articles = record.rawStepArticles ? record.rawStepArticles.split(';').filter(Boolean).map(Number) : []
  const kinds = (record.rawActionKinds ?? '').split('')
  for (let i = 0; i < kinds.length; i += 1) {
    const code = kinds[i]
    const id = articles[i]
    if ((code === 'f' || code === 'r') && Number.isFinite(id) && id >= 0) return id
  }
  return null
}


export const SESSION_ATTRIBUTES: SessionAttributeDefinition[] = [
  {
    key: 'actions',
    label: 'Navigation actions',
    shortLabel: 'Actions',
    description: 'Recorded navigation actions excluding the initial landing page: forward article clicks (including revisits) plus back clicks. Derived as recorded path length minus one.',
    unit: 'actions', kind: 'count', integer: true, requiresFinished: false,
    getValue: (record) => Math.max(0, record.rawLength - 1),
  },
  {
    key: 'forwardClicks',
    label: 'Forward article clicks',
    shortLabel: 'Forward clicks',
    description: 'Article selections that are not back clicks, including repeated selections of already visited articles. Derived as navigation actions minus back clicks.',
    unit: 'clicks', kind: 'count', integer: true, requiresFinished: false,
    getValue: (record) => Math.max(0, record.rawLength - 1 - record.backClicks),
  },
  {
    key: 'backClicks',
    label: 'Back clicks',
    shortLabel: 'Back clicks',
    description: 'Number of recorded browser back-button actions. A back click is not counted as a revisit.',
    unit: 'clicks', kind: 'count', integer: true, requiresFinished: false,
    getValue: (record) => record.backClicks,
  },
  {
    key: 'uniqueArticles',
    label: 'Unique visited articles',
    shortLabel: 'Unique articles',
    description: 'Distinct articles in the reconstructed effective path, including the starting article. Derived as effective path length minus effective revisits.',
    unit: 'articles', kind: 'count', integer: true, requiresFinished: false,
    getValue: (record) => record.effectiveLength - record.effectiveRevisits,
  },
  {
    key: 'revisits',
    label: 'Revisits',
    shortLabel: 'Revisits',
    description: 'Reconstructed visits to an article already present in the effective path. A back click is not a revisit.',
    unit: 'revisits', kind: 'count', integer: true, requiresFinished: false,
    getValue: (record) => record.effectiveRevisits,
  },
  {
    key: 'duration',
    label: 'Session duration',
    shortLabel: 'Duration',
    description: 'Recorded elapsed session duration in seconds. This is wall-clock duration and may include idle time; it is not active navigation time.',
    unit: 'seconds', kind: 'duration', integer: false, requiresFinished: false,
    getValue: (record) => record.durationSeconds,
  },
  {
    key: 'backRate',
    label: 'Backtracking rate',
    shortLabel: 'Back rate',
    description: 'Back clicks divided by navigation actions. Missing when a session has no navigation actions. This is a share, not a percentage of articles.',
    unit: 'share', kind: 'rate', integer: false, requiresFinished: false,
    getValue: (record) => {
      const actions = Math.max(0, record.rawLength - 1)
      return actions > 0 ? record.backClicks / actions : null
    },
  },
  {
    key: 'revisitRate',
    label: 'Revisit rate',
    shortLabel: 'Revisit rate',
    description: 'Effective revisits divided by effective path length (including the starting article). Missing when the effective path is empty.',
    unit: 'share', kind: 'rate', integer: false, requiresFinished: false,
    getValue: (record) => (record.effectiveLength > 0 ? record.effectiveRevisits / record.effectiveLength : null),
  },
  {
    key: 'initialDistance',
    label: 'Shortest-path distance',
    shortLabel: 'Shortest path',
    description: 'Directed shortest-path distance from the recorded start to the intended target. Available when a directed route exists. This is a lower bound, not a reconstructed route.',
    unit: 'links', kind: 'count', integer: true, requiresFinished: false,
    getValue: (record) => record.initialDistance,
  },
  {
    key: 'excessSteps',
    label: 'Excess steps',
    shortLabel: 'Excess steps',
    description: 'Effective path length minus one minus the shortest-path distance. Defined only for finished sessions with a reachable target and a valid replay. Missing values are not replaced with zero.',
    unit: 'actions', kind: 'count', integer: true, requiresFinished: true,
    getValue: (record) => record.excessSteps,
  },
  {
    key: 'startOutDegree',
    label: 'Starting article out-degree',
    shortLabel: 'Start out-degree',
    description: 'Distinct directed hyperlinks available from the starting article in the original link graph. Not the same as observed navigation popularity.',
    unit: 'links', kind: 'count', integer: true, requiresFinished: false,
    getValue: (record, context) => {
      const d = context?.articleOutDegree[record.start] ?? record.startOutDegree
      return typeof d === 'number' && Number.isFinite(d) ? d : null
    },
  },
  {
    key: 'firstClickOutDegree',
    label: 'First-click article out-degree',
    shortLabel: 'First-click degree',
    description: 'Distinct directed hyperlinks available from the first chosen article (first forward/revisit click). Missing when there is no first click or out-degree is unavailable.',
    unit: 'links', kind: 'count', integer: true, requiresFinished: false,
    getValue: (record, context) => {
      const pre = record.firstClickOutDegree
      if (typeof pre === 'number' && Number.isFinite(pre)) return pre
      const id = firstClickArticle(record)
      if (id === null) return null
      const d = context?.articleOutDegree[id]
      return typeof d === 'number' && Number.isFinite(d) ? d : null
    },
  },
  {
    key: 'firstClickOutDegreeChange',
    label: 'First-click out-degree change',
    shortLabel: 'Degree change',
    description: 'Out-degree of the first chosen article minus out-degree of the starting article. Positive values indicate moving to a more connected article (hub-seeking by connectivity).',
    unit: 'links', kind: 'count', integer: true, requiresFinished: false,
    getValue: (record, context) => {
      const pre = record.firstClickOutDegreeChange
      if (typeof pre === 'number' && Number.isFinite(pre)) return pre
      const start = context?.articleOutDegree[record.start]
      const id = firstClickArticle(record)
      const first = id === null ? null : context?.articleOutDegree[id]
      if (typeof start !== 'number' || !Number.isFinite(start) || typeof first !== 'number' || !Number.isFinite(first)) return null
      return first - start
    },
  },
  {
    key: 'firstClickHubQuality',
    label: 'First-click hub quality',
    shortLabel: 'Hub quality',
    description: 'Operational definition: out-degree of first chosen article divided by maximum out-degree among start article outgoing neighbours. Missing when undefined (no first click, no outgoing neighbours, or missing degrees). Not claimed to reproduce a published metric.',
    unit: 'share', kind: 'rate', integer: false, requiresFinished: false,
    getValue: (record) => (typeof record.firstClickHubQuality === 'number' && Number.isFinite(record.firstClickHubQuality) ? record.firstClickHubQuality : null),
  },
  {
    key: 'meanVisitedOutDegree',
    label: 'Mean visited article out-degree',
    shortLabel: 'Mean visited degree',
    description: 'Mean distinct-link out-degree of articles in the effective path. Repeated visits contribute once per effective-path occurrence as stored (effective path may include repeats). Missing when no article degrees are available.',
    unit: 'links', kind: 'count', integer: false, requiresFinished: false,
    getValue: (record) => (typeof record.meanVisitedOutDegree === 'number' && Number.isFinite(record.meanVisitedOutDegree) ? record.meanVisitedOutDegree : null),
  },
  {
    key: 'maxVisitedOutDegree',
    label: 'Maximum visited article out-degree',
    shortLabel: 'Max visited degree',
    description: 'Maximum out-degree among articles in the effective path. Missing when no article degrees are available.',
    unit: 'links', kind: 'count', integer: true, requiresFinished: false,
    getValue: (record) => (typeof record.maxVisitedOutDegree === 'number' && Number.isFinite(record.maxVisitedOutDegree) ? record.maxVisitedOutDegree : null),
  },
  {
    key: 'meanVisitedWordCount',
    label: 'Mean visited article word count',
    shortLabel: 'Mean words',
    description: 'Mean plaintext word count of articles in the effective path (rough text-volume proxy from bundled snapshot). Missing when no word counts are available.',
    unit: 'words', kind: 'count', integer: false, requiresFinished: false,
    getValue: (record) => (typeof record.meanVisitedWordCount === 'number' && Number.isFinite(record.meanVisitedWordCount) ? record.meanVisitedWordCount : null),
  },
  {
    key: 'firstClickProgress',
    label: 'First-click progress toward target',
    shortLabel: 'First-click progress',
    description: 'Initial shortest-path distance minus shortest-path distance after the first forward/revisit click. Positive means closer to target. Missing when distances are unavailable.',
    unit: 'links', kind: 'count', integer: true, requiresFinished: false,
    getValue: (record) => (typeof record.firstClickProgress === 'number' && Number.isFinite(record.firstClickProgress) ? record.firstClickProgress : null),
  },
  {
    key: 'progressMakingClickShare',
    label: 'Progress-making click share',
    shortLabel: 'Progress share',
    description: 'Share of forward/revisit clicks that reduce remaining shortest-path distance to target. Denominator is forward/revisit clicks with known before/after distances. Missing when denominator is zero.',
    unit: 'share', kind: 'rate', integer: false, requiresFinished: false,
    getValue: (record) => (typeof record.progressMakingClickShare === 'number' && Number.isFinite(record.progressMakingClickShare) ? record.progressMakingClickShare : null),
  },
  {
    key: 'distancePreservingClickShare',
    label: 'Distance-preserving click share',
    shortLabel: 'Preserve share',
    description: 'Share of forward/revisit clicks that keep remaining shortest-path distance unchanged. Missing when denominator is zero.',
    unit: 'share', kind: 'rate', integer: false, requiresFinished: false,
    getValue: (record) => (typeof record.distancePreservingClickShare === 'number' && Number.isFinite(record.distancePreservingClickShare) ? record.distancePreservingClickShare : null),
  },
  {
    key: 'distanceIncreasingClickShare',
    label: 'Distance-increasing click share',
    shortLabel: 'Regress share',
    description: 'Share of forward/revisit clicks that increase remaining shortest-path distance. Missing when denominator is zero.',
    unit: 'share', kind: 'rate', integer: false, requiresFinished: false,
    getValue: (record) => (typeof record.distanceIncreasingClickShare === 'number' && Number.isFinite(record.distanceIncreasingClickShare) ? record.distanceIncreasingClickShare : null),
  },
]

export const SESSION_ATTRIBUTE_BY_KEY: Record<SessionAttributeKey, SessionAttributeDefinition> =
  SESSION_ATTRIBUTES.reduce((result, definition) => {
    result[definition.key] = definition
    return result
  }, {} as Record<SessionAttributeKey, SessionAttributeDefinition>)

// Default chosen to support the phase 2 question: first-click hub/connectivity vs efficiency/progress,
// while avoiding near-duplicates. Excess is finished-only so users can switch outcome; keep it but pair with broad attrs.
export const DEFAULT_PATTERN_ATTRIBUTES: SessionAttributeKey[] = [
  'firstClickHubQuality',
  'excessSteps',
  'meanVisitedOutDegree',
  'backRate',
  'progressMakingClickShare',
]

export const MIN_PATTERN_ATTRIBUTES = 2
export const MAX_PATTERN_ATTRIBUTES = 6

export interface AttributeColumn {
  definition: SessionAttributeDefinition
  values: Float64Array
  missing: number
  min: number | null
  max: number | null
}

export interface SessionAttributeData {
  records: SessionRecord[]
  indexById: Map<string, number>
  columns: Record<SessionAttributeKey, AttributeColumn>
}

export function buildSessionAttributeData(
  records: SessionRecord[],
  context?: SessionAttributeContext,
): SessionAttributeData {
  const columns = {} as Record<SessionAttributeKey, AttributeColumn>
  for (const definition of SESSION_ATTRIBUTES) {
    columns[definition.key] = {
      definition,
      values: new Float64Array(records.length).fill(Number.NaN),
      missing: 0,
      min: null,
      max: null,
    }
  }

  const indexById = new Map<string, number>()
  records.forEach((record, index) => {
    indexById.set(record.id, index)
    for (const definition of SESSION_ATTRIBUTES) {
      const column = columns[definition.key]
      const value = definition.getValue(record, context)
      if (value === null || !Number.isFinite(value)) {
        column.missing += 1
        continue
      }
      column.values[index] = value
      column.min = column.min === null ? value : Math.min(column.min, value)
      column.max = column.max === null ? value : Math.max(column.max, value)
    }
  })

  return { records, indexById, columns }
}

export function filterRecordsByOutcome(
  records: SessionRecord[],
  outcome: SessionOutcomeFilter,
): SessionRecord[] {
  return outcome === 'all' ? records : records.filter((record) => record.status === outcome)
}

export function filterRecordsByIds(
  records: SessionRecord[],
  ids: ReadonlySet<string>,
): SessionRecord[] {
  return records.filter((record) => ids.has(record.id))
}

export interface AttributeDomain {
  min: number
  max: number
  dataMin: number | null
  dataMax: number | null
  clipped: boolean
  quantile: number
  clippedLow: number
  clippedHigh: number
}

export interface AttributeDomainOptions {
  fullRange?: boolean
  quantile?: number
}

const FULL_RANGE_SPAN = 50

export function computeAttributeDomain(
  column: AttributeColumn,
  options: AttributeDomainOptions = {},
): AttributeDomain {
  const quantile = options.quantile ?? 0.98
  if (column.min === null || column.max === null) {
    return {
      min: 0,
      max: 1,
      dataMin: null,
      dataMax: null,
      clipped: false,
      quantile,
      clippedLow: 0,
      clippedHigh: 0,
    }
  }
  const dataMin = column.min
  const dataMax = column.max
  const valid: number[] = []
  for (const value of column.values) {
    if (Number.isFinite(value)) {
      valid.push(value)
    }
  }
  valid.sort((left, right) => left - right)

  const makeDomain = (min: number, max: number, clipped: boolean): AttributeDomain => {
    const upper = max > min ? max : min + 1
    let clippedLow = 0
    let clippedHigh = 0
    for (const value of valid) {
      if (value < min) clippedLow += 1
      if (value > upper) clippedHigh += 1
    }
    return { min, max: upper, dataMin, dataMax, clipped, quantile, clippedLow, clippedHigh }
  }

  const fullDomain = (): AttributeDomain => makeDomain(dataMin, dataMax, false)

  if (options.fullRange || dataMax - dataMin <= FULL_RANGE_SPAN) {
    return fullDomain()
  }

  const position = Math.min(
    valid.length - 1,
    Math.max(0, Math.ceil(quantile * valid.length) - 1),
  )
  const cutoff = valid[position]
  if (cutoff >= dataMax) {
    return fullDomain()
  }
  return makeDomain(dataMin, cutoff, true)
}

export interface AttributeAxis {
  key: SessionAttributeKey
  min: number
  max: number
  binWidth: number
  binCount: number
  integer: boolean
  tickValues: number[]
}

function buildTicks(min: number, max: number, integer: boolean): number[] {
  const span = max - min
  if (integer && span <= 10) {
    return Array.from({ length: Math.round(span) + 1 }, (_, index) => min + index)
  }
  const stepCount = 4
  return Array.from(
    { length: stepCount + 1 },
    (_, index) => min + (span * index) / stepCount,
  )
}

export function makeAttributeAxis(
  definition: SessionAttributeDefinition,
  min: number,
  max: number,
  targetBins: number,
): AttributeAxis {
  let lower = min
  let upper = max
  if (!Number.isFinite(lower)) lower = 0
  if (!Number.isFinite(upper)) upper = lower + 1
  if (!(upper > lower)) upper = lower + 1
  const span = upper - lower
  const desired = Math.max(2, Math.min(64, Math.round(targetBins)))
  let binWidth = span / desired
  let binCount = desired
  let integer = false
  if (definition.integer && span <= desired) {
    integer = true
    binWidth = 1
    binCount = Math.max(1, Math.round(span))
  }
  return {
    key: definition.key,
    min: lower,
    max: upper,
    binWidth,
    binCount,
    integer,
    tickValues: buildTicks(lower, upper, integer),
  }
}

export function createAttributeAxis(
  column: AttributeColumn,
  domain: AttributeDomain,
  targetBins: number,
): AttributeAxis {
  return makeAttributeAxis(column.definition, domain.min, domain.max, targetBins)
}

export function binIndex(value: number, axis: AttributeAxis): number {
  if (!Number.isFinite(value)) {
    return -1
  }
  const clamped = Math.min(axis.max, Math.max(axis.min, value))
  const raw = Math.floor((clamped - axis.min) / axis.binWidth)
  return Math.max(0, Math.min(axis.binCount - 1, raw))
}

export interface BinBounds {
  lower: number
  upper: number
}

export function binBounds(axis: AttributeAxis, index: number): BinBounds {
  const lower = axis.min + index * axis.binWidth
  return { lower, upper: lower + axis.binWidth }
}

export interface Histogram {
  counts: Float64Array
  maxCount: number
  valid: number
  missing: number
  selectedCounts: Float64Array
}

export function buildHistogram(
  column: AttributeColumn,
  axis: AttributeAxis,
  selectedIndexes: readonly number[] = [],
): Histogram {
  const counts = new Float64Array(axis.binCount)
  let maxCount = 0
  let valid = 0
  for (const value of column.values) {
    if (!Number.isFinite(value)) {
      continue
    }
    valid += 1
    const index = binIndex(value, axis)
    counts[index] += 1
    maxCount = Math.max(maxCount, counts[index])
  }
  const selectedCounts = buildSelectedHistogram(
    column,
    axis,
    selectedIndexes,
  )
  return {
    counts,
    maxCount,
    valid,
    missing: column.values.length - valid,
    selectedCounts,
  }
}

export function buildSelectedHistogram(
  column: AttributeColumn,
  axis: AttributeAxis,
  selectedIndexes: readonly number[],
): Float64Array {
  const counts = new Float64Array(axis.binCount)
  for (const recordIndex of selectedIndexes) {
    const value = column.values[recordIndex]
    if (!Number.isFinite(value)) {
      continue
    }
    counts[binIndex(value, axis)] += 1
  }
  return counts
}

export interface BinnedPair {
  xKey: SessionAttributeKey
  yKey: SessionAttributeKey
  xAxis: AttributeAxis
  yAxis: AttributeAxis
  counts: Float64Array
  maxCount: number
  valid: number
  missingX: number
  missingY: number
  missingEither: number
}

export function buildBinnedPair(
  data: SessionAttributeData,
  xKey: SessionAttributeKey,
  yKey: SessionAttributeKey,
  xAxis: AttributeAxis,
  yAxis: AttributeAxis,
): BinnedPair {
  const xColumn = data.columns[xKey]
  const yColumn = data.columns[yKey]
  const counts = new Float64Array(xAxis.binCount * yAxis.binCount)
  let maxCount = 0
  let valid = 0
  let missingX = 0
  let missingY = 0
  let missingEither = 0
  for (let index = 0; index < data.records.length; index += 1) {
    const xValue = xColumn.values[index]
    const yValue = yColumn.values[index]
    const xMissing = !Number.isFinite(xValue)
    const yMissing = !Number.isFinite(yValue)
    if (xMissing) missingX += 1
    if (yMissing) missingY += 1
    if (xMissing || yMissing) {
      missingEither += 1
      continue
    }
    valid += 1
    const x = binIndex(xValue, xAxis)
    const y = binIndex(yValue, yAxis)
    const cell = y * xAxis.binCount + x
    counts[cell] += 1
    maxCount = Math.max(maxCount, counts[cell])
  }
  return {
    xKey,
    yKey,
    xAxis,
    yAxis,
    counts,
    maxCount,
    valid,
    missingX,
    missingY,
    missingEither,
  }
}

export function buildSelectedBinCounts(
  data: SessionAttributeData,
  selectedIndexes: readonly number[],
  xKey: SessionAttributeKey,
  yKey: SessionAttributeKey,
  xAxis: AttributeAxis,
  yAxis: AttributeAxis,
): Float64Array {
  const xColumn = data.columns[xKey]
  const yColumn = data.columns[yKey]
  const counts = new Float64Array(xAxis.binCount * yAxis.binCount)
  for (const recordIndex of selectedIndexes) {
    const xValue = xColumn.values[recordIndex]
    const yValue = yColumn.values[recordIndex]
    if (!Number.isFinite(xValue) || !Number.isFinite(yValue)) {
      continue
    }
    const x = binIndex(xValue, xAxis)
    const y = binIndex(yValue, yAxis)
    counts[y * xAxis.binCount + x] += 1
  }
  return counts
}

export function binSessionIndexes(
  data: SessionAttributeData,
  xKey: SessionAttributeKey,
  yKey: SessionAttributeKey,
  xAxis: AttributeAxis,
  yAxis: AttributeAxis,
  targetX: number,
  targetY: number,
): number[] {
  const xColumn = data.columns[xKey]
  const yColumn = data.columns[yKey]
  const result: number[] = []
  for (let index = 0; index < data.records.length; index += 1) {
    const xValue = xColumn.values[index]
    const yValue = yColumn.values[index]
    if (!Number.isFinite(xValue) || !Number.isFinite(yValue)) {
      continue
    }
    if (binIndex(xValue, xAxis) === targetX && binIndex(yValue, yAxis) === targetY) {
      result.push(index)
    }
  }
  return result
}

export function sessionsInRegion(
  data: SessionAttributeData,
  xKey: SessionAttributeKey,
  yKey: SessionAttributeKey,
  xMin: number,
  xMax: number,
  yMin: number,
  yMax: number,
): number[] {
  const xColumn = data.columns[xKey]
  const yColumn = data.columns[yKey]
  const lowX = Math.min(xMin, xMax)
  const highX = Math.max(xMin, xMax)
  const lowY = Math.min(yMin, yMax)
  const highY = Math.max(yMin, yMax)
  const result: number[] = []
  for (let index = 0; index < data.records.length; index += 1) {
    const xValue = xColumn.values[index]
    const yValue = yColumn.values[index]
    if (!Number.isFinite(xValue) || !Number.isFinite(yValue)) {
      continue
    }
    if (xValue >= lowX && xValue <= highX && yValue >= lowY && yValue <= highY) {
      result.push(index)
    }
  }
  return result
}

export function densityValue(
  count: number,
  valid: number,
  mode: 'count' | 'proportion',
): number {
  if (mode === 'proportion') {
    return valid > 0 ? count / valid : 0
  }
  return count
}

export function densityFraction(
  value: number,
  maxValue: number,
  scale: 'linear' | 'log',
): number | null {
  if (value <= 0 || maxValue <= 0) {
    return null
  }
  if (scale === 'log') {
    return Math.log1p(value) / Math.log1p(maxValue)
  }
  return value / maxValue
}

export function computeSplatterThreshold(pair: BinnedPair, percentile = 0.9): number {
  const occupied: number[] = []
  for (const count of pair.counts) {
    if (count > 0) {
      occupied.push(count)
    }
  }
  if (occupied.length === 0) {
    return 1
  }
  occupied.sort((left, right) => left - right)
  const position = Math.min(
    occupied.length - 1,
    Math.max(0, Math.floor(percentile * (occupied.length - 1))),
  )
  return Math.max(2, occupied[position])
}

export function formatDurationSeconds(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) {
    return 'Not available'
  }
  const total = Math.max(0, Math.round(seconds))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const remainder = total % 60
  if (hours > 0) {
    return `${hours}h ${minutes}m ${remainder}s`
  }
  if (minutes > 0) {
    return `${minutes}m ${remainder}s`
  }
  return `${remainder}s`
}

export function formatAttributeValue(
  definition: SessionAttributeDefinition,
  value: number | null,
): string {
  if (value === null || !Number.isFinite(value)) {
    return 'Not available'
  }
  if (definition.kind === 'rate') {
    return `${(value * 100).toFixed(1)}%`
  }
  if (definition.kind === 'duration') {
    return formatDurationSeconds(value)
  }
  if (definition.integer) {
    return Math.round(value).toLocaleString()
  }
  return value.toFixed(1)
}

export function formatAxisValue(
  definition: SessionAttributeDefinition,
  value: number,
): string {
  if (definition.kind === 'rate') {
    return `${(value * 100).toFixed(0)}%`
  }
  if (definition.kind === 'duration') {
    if (value >= 3600) return `${(value / 3600).toFixed(1)}h`
    if (value >= 60) return `${(value / 60).toFixed(0)}m`
    return `${Math.round(value)}s`
  }
  if (definition.integer) {
    return Math.round(value).toLocaleString()
  }
  return value.toFixed(1)
}

export function formatBinRange(
  axis: AttributeAxis,
  definition: SessionAttributeDefinition,
  index: number,
): string {
  const { lower, upper } = binBounds(axis, index)
  if (axis.integer && axis.binWidth === 1) {
    return formatAxisValue(definition, Math.round(lower))
  }
  return `${formatAxisValue(definition, lower)}–${formatAxisValue(definition, upper)}`
}
