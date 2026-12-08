import type { SessionRecord } from '../types.js'
import { parseArticleIds } from './sessionRecords.js'

export type CompareGroupPreset =
  | 'all'
  | 'finished'
  | 'unfinished'
  | 'firstClickHigher'
  | 'firstClickEqualLower'
  | 'hubQualityHigh'
  | 'hubQualityLow'
  | 'hubQualityRange'
  | 'shortestRoute'
  | 'nonShortestRoute'
  | 'backtracked'
  | 'noBacktracking'
  | 'highEffort'
  | 'lowEffort'
  | 'patternsSelection'
  | 'patternsComplement'

export interface CompareGroupDefinition {
  preset: CompareGroupPreset
  threshold: number
  hubMin: number
  hubMax: number
  patternSessionIds: string[] | null
  patternLabel: string | null
}

export interface CompareSharedFilters {
  distance: number | null
  startId: number | null
  targetId: number | null
}

export interface CompareFilterImpact {
  originalTransferredA: number | null
  originalTransferredB: number | null
  matchingSharedA: number | null
  matchingSharedB: number | null
}

export interface CompareGroupDiagnostics {
  records: SessionRecord[]
  matchedBeforeOverlap: number
  overlapRemoved: number
  missing: number
  missingLabel: string | null
  description: string
}

export interface CompareGroupOverview {
  sharedFiltered: number
  overlap: number
  sharedFiltersDescription: string
}

export interface PreparedCompareGroups {
  a: CompareGroupDiagnostics
  b: CompareGroupDiagnostics
  overview: CompareGroupOverview
}

export type CompareMetricKey =
  | 'remainingDistance'
  | 'outDegree'
  | 'inDegree'
  | 'wordCount'
  | 'observedProgressShare'
  | 'stagnationShare'
  | 'detourShare'
  | 'backtrackRate'
  | 'repeatVisitRate'
  | 'availableProgressShare'

export type CompareStepAggregation = 'mean' | 'median'

export interface CompareMetricDefinition {
  key: CompareMetricKey
  label: string
  shortLabel: string
  description: string
  unit: 'links' | 'words' | 'share'
  kind: 'value' | 'rate'
  supportsMedian: boolean
}

export const COMPARE_METRICS: CompareMetricDefinition[] = [
  {
    key: 'remainingDistance',
    label: 'Remaining shortest-path distance',
    shortLabel: 'Remaining distance',
    description: 'Directed shortest-path distance from the current article to the target after each action. Null when the target is unreachable or the distance is unavailable. Finished sessions necessarily reach zero at their final action.',
    unit: 'links',
    kind: 'value',
    supportsMedian: true,
  },
  {
    key: 'outDegree',
    label: 'Current article out-degree',
    shortLabel: 'Out-degree',
    description: 'Distinct outgoing hyperlinks in the original directed link graph at the article occupied at that step. This is network structure, not observed navigation popularity.',
    unit: 'links',
    kind: 'value',
    supportsMedian: true,
  },
  {
    key: 'inDegree',
    label: 'Current article in-degree',
    shortLabel: 'In-degree',
    description: 'Distinct incoming hyperlinks in the original directed link graph at the article occupied at that step.',
    unit: 'links',
    kind: 'value',
    supportsMedian: true,
  },
  {
    key: 'wordCount',
    label: 'Current article word count',
    shortLabel: 'Word count',
    description: 'Whitespace-token count from the bundled plaintext snapshot. A rough text-volume proxy that includes headings and extraction artifacts, not a canonical article length.',
    unit: 'words',
    kind: 'value',
    supportsMedian: true,
  },
  {
    key: 'observedProgressShare',
    label: 'Observed progress-making forward clicks',
    shortLabel: 'Observed progress',
    description: 'Among forward/revisit decisions at the step with known before/after distances, the share that reduce the remaining target distance.',
    unit: 'share',
    kind: 'rate',
    supportsMedian: false,
  },
  {
    key: 'stagnationShare',
    label: 'Observed distance-preserving forward clicks',
    shortLabel: 'Observed stagnation',
    description: 'Among forward/revisit decisions at the step with known before/after distances, the share that leave the remaining target distance unchanged.',
    unit: 'share',
    kind: 'rate',
    supportsMedian: false,
  },
  {
    key: 'detourShare',
    label: 'Observed distance-increasing forward clicks',
    shortLabel: 'Observed detour',
    description: 'Among forward/revisit decisions at the step with known before/after distances, the share that increase the remaining target distance.',
    unit: 'share',
    kind: 'rate',
    supportsMedian: false,
  },
  {
    key: 'backtrackRate',
    label: 'Back-click share of actions',
    shortLabel: 'Backtracking',
    description: 'Among sessions with an action at the step, the share whose action is a browser back click. Back clicks remain separate from forward/revisit decisions.',
    unit: 'share',
    kind: 'rate',
    supportsMedian: false,
  },
  {
    key: 'repeatVisitRate',
    label: 'Repeat-visit share of forward clicks',
    shortLabel: 'Repeat visits',
    description: 'Among forward/revisit decisions at the step, the share that select an article already present in the replay stack. Back clicks are excluded.',
    unit: 'share',
    kind: 'rate',
    supportsMedian: false,
  },
  {
    key: 'availableProgressShare',
    label: 'Available progress-making hyperlinks',
    shortLabel: 'Available progress',
    description: 'Mean share of outgoing hyperlinks at the decision article that reduce its remaining target distance. Calculated at the article from which the forward decision was made, not at the chosen destination.',
    unit: 'share',
    kind: 'rate',
    supportsMedian: false,
  },
]

export const COMPARE_METRIC_BY_KEY: Record<CompareMetricKey, CompareMetricDefinition> =
  COMPARE_METRICS.reduce((result, definition) => {
    result[definition.key] = definition
    return result
  }, {} as Record<CompareMetricKey, CompareMetricDefinition>)

export const DEFAULT_COMPARE_METRICS: CompareMetricKey[] = [
  'remainingDistance',
  'observedProgressShare',
  'outDegree',
  'backtrackRate',
]

export const MAX_COMPARE_METRICS = 6

export const GROUP_PRESETS: Array<{ value: CompareGroupPreset; label: string; description: string }> = [
  { value: 'all', label: 'All sessions', description: 'Every session after the shared filters.' },
  { value: 'finished', label: 'Finished sessions', description: 'Sessions that reached the recorded target.' },
  { value: 'unfinished', label: 'Unfinished sessions', description: 'Sessions that did not reach the recorded target.' },
  { value: 'firstClickHigher', label: 'First click to higher connectivity', description: 'First chosen article has a higher out-degree than the starting article.' },
  { value: 'firstClickEqualLower', label: 'First click to equal or lower connectivity', description: 'First chosen article has the same or a lower out-degree than the starting article.' },
  { value: 'hubQualityHigh', label: 'Higher first-click hub quality', description: 'First-click hub quality at or above the threshold.' },
  { value: 'hubQualityLow', label: 'Lower first-click hub quality', description: 'First-click hub quality below the threshold.' },
  { value: 'hubQualityRange', label: 'First-click hub quality range', description: 'First-click hub quality inside the inclusive [min, max] range.' },
  { value: 'shortestRoute', label: 'Shortest effective route', description: 'Finished, reachable sessions with zero effective excess steps.' },
  { value: 'nonShortestRoute', label: 'Non-shortest effective route', description: 'Finished, reachable sessions with positive effective excess steps.' },
  { value: 'backtracked', label: 'Sessions with back clicks', description: 'Sessions with at least one recorded back click.' },
  { value: 'noBacktracking', label: 'Sessions without back clicks', description: 'Sessions with no recorded back click.' },
  { value: 'highEffort', label: 'High navigation effort', description: 'Navigation actions at or above the threshold, excluding the landing page.' },
  { value: 'lowEffort', label: 'Low navigation effort', description: 'Navigation actions below the threshold, excluding the landing page.' },
  { value: 'patternsSelection', label: 'Patterns selection', description: 'The exact sessions transferred from Patterns.' },
  { value: 'patternsComplement', label: 'Remaining eligible sessions', description: 'Sessions after shared filters that are not in the transferred Patterns selection.' },
]

export function createGroupDefinition(
  preset: CompareGroupPreset,
  overrides: Partial<CompareGroupDefinition> = {},
): CompareGroupDefinition {
  const isHub = preset === 'hubQualityHigh' || preset === 'hubQualityLow' || preset === 'hubQualityRange'
  const isEffort = preset === 'highEffort' || preset === 'lowEffort'
  return {
    preset,
    threshold: isHub ? 0.5 : isEffort ? 5 : 0.5,
    hubMin: 0,
    hubMax: 1,
    patternSessionIds: null,
    patternLabel: null,
    ...overrides,
  }
}

export function normalizeGroupDefinition(
  definition: CompareGroupDefinition,
): CompareGroupDefinition {
  const base = createGroupDefinition(definition.preset)
  const isPattern = definition.preset === 'patternsSelection' || definition.preset === 'patternsComplement'
  const isHubPoint = definition.preset === 'hubQualityHigh' || definition.preset === 'hubQualityLow'
  const isHubRange = definition.preset === 'hubQualityRange'
  const isEffort = definition.preset === 'highEffort' || definition.preset === 'lowEffort'
  const threshold = Number.isFinite(definition.threshold) ? definition.threshold : base.threshold
  return {
    ...base,
    threshold: isHubPoint
      ? (threshold >= 0 && threshold <= 1 ? threshold : base.threshold)
      : isEffort
        ? (threshold >= 0 ? Math.round(threshold) : base.threshold)
        : base.threshold,
    hubMin: isHubRange && Number.isFinite(definition.hubMin) ? Math.max(0, Math.min(1, definition.hubMin)) : base.hubMin,
    hubMax: isHubRange && Number.isFinite(definition.hubMax) ? Math.max(0, Math.min(1, definition.hubMax)) : base.hubMax,
    patternSessionIds: isPattern ? (definition.patternSessionIds ?? null) : null,
    patternLabel: isPattern ? (definition.patternLabel ?? null) : null,
  }
}

export function hubRatioToPercent(value: number): number {
  return Math.round(value * 100)
}

export function hubPercentToRatio(value: number): number {
  return Math.max(0, Math.min(1, value / 100))
}

export function describeGroupDefinition(definition: CompareGroupDefinition): string {
  const preset = GROUP_PRESETS.find((item) => item.value === definition.preset)
  const base = preset?.label ?? definition.preset
  if (definition.preset === 'hubQualityHigh' || definition.preset === 'hubQualityLow') {
    return `${base} (threshold ${hubRatioToPercent(definition.threshold)}%)`
  }
  if (definition.preset === 'hubQualityRange') {
    return `${base} [${hubRatioToPercent(definition.hubMin)}%, ${hubRatioToPercent(definition.hubMax)}%]`
  }
  if (definition.preset === 'highEffort' || definition.preset === 'lowEffort') {
    return `${base} (${definition.threshold} actions)`
  }
  if (
    (definition.preset === 'patternsSelection' || definition.preset === 'patternsComplement')
    && definition.patternLabel
  ) {
    return `${base}: ${definition.patternLabel}`
  }
  return base
}

function actionCount(record: SessionRecord): number {
  return Math.max(0, record.rawLength - 1)
}

function matchesPreset(record: SessionRecord, definition: CompareGroupDefinition): boolean {
  switch (definition.preset) {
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
        && record.firstClickHubQuality >= definition.threshold
    case 'hubQualityLow':
      return typeof record.firstClickHubQuality === 'number'
        && record.firstClickHubQuality < definition.threshold
    case 'hubQualityRange':
      return typeof record.firstClickHubQuality === 'number'
        && record.firstClickHubQuality >= definition.hubMin
        && record.firstClickHubQuality <= definition.hubMax
    case 'shortestRoute':
      return record.excessSteps === 0
    case 'nonShortestRoute':
      return typeof record.excessSteps === 'number' && record.excessSteps > 0
    case 'backtracked':
      return record.backClicks > 0
    case 'noBacktracking':
      return record.backClicks === 0
    case 'highEffort':
      return actionCount(record) >= definition.threshold
    case 'lowEffort':
      return actionCount(record) < definition.threshold
    case 'patternsSelection':
      return definition.patternSessionIds !== null
        && definition.patternSessionIds.includes(record.id)
    case 'patternsComplement':
      return definition.patternSessionIds !== null
        && !definition.patternSessionIds.includes(record.id)
    default:
      return false
  }
}

function missingPresetValue(record: SessionRecord, definition: CompareGroupDefinition): boolean {
  switch (definition.preset) {
    case 'firstClickHigher':
    case 'firstClickEqualLower':
      return typeof record.firstClickOutDegreeChange !== 'number'
    case 'hubQualityHigh':
    case 'hubQualityLow':
    case 'hubQualityRange':
      return typeof record.firstClickHubQuality !== 'number'
    case 'shortestRoute':
    case 'nonShortestRoute':
      return typeof record.excessSteps !== 'number'
    default:
      return false
  }
}

function missingLabel(definition: CompareGroupDefinition): string | null {
  switch (definition.preset) {
    case 'firstClickHigher':
    case 'firstClickEqualLower':
      return 'first-click connectivity'
    case 'hubQualityHigh':
    case 'hubQualityLow':
    case 'hubQualityRange':
      return 'first-click hub quality'
    case 'shortestRoute':
    case 'nonShortestRoute':
      return 'effective excess steps'
    default:
      return null
  }
}

export function applySharedFilters(
  records: SessionRecord[],
  filters: CompareSharedFilters,
): SessionRecord[] {
  const pairActive = filters.startId !== null && filters.targetId !== null
  return records.filter((record) => {
    if (filters.distance !== null && record.initialDistance !== filters.distance) {
      return false
    }
    if (pairActive && (record.start !== filters.startId || record.target !== filters.targetId)) {
      return false
    }
    return true
  })
}

export function describeSharedFilters(filters: CompareSharedFilters): string {
  const parts: string[] = []
  parts.push(filters.distance === null ? 'Any initial distance' : `Initial distance ${filters.distance}`)
  parts.push(filters.startId === null || filters.targetId === null
    ? 'Any start–target pair'
    : `Pair ${filters.startId} → ${filters.targetId}`)
  return parts.join(' · ')
}

export function prepareCompareGroups(
  records: SessionRecord[],
  definitionA: CompareGroupDefinition,
  definitionB: CompareGroupDefinition,
  filters: CompareSharedFilters,
  excludeOverlap: boolean,
): PreparedCompareGroups {
  const sharedFiltered = applySharedFilters(records, filters)
  const matchedA: SessionRecord[] = []
  const matchedB: SessionRecord[] = []
  let missingA = 0
  let missingB = 0

  for (const record of sharedFiltered) {
    const missesA = missingPresetValue(record, definitionA)
    const missesB = missingPresetValue(record, definitionB)
    if (missesA) missingA += 1
    if (missesB) missingB += 1
    if (!missesA && matchesPreset(record, definitionA)) matchedA.push(record)
    if (!missesB && matchesPreset(record, definitionB)) matchedB.push(record)
  }

  const idsA = new Set(matchedA.map((record) => record.id))
  const idsB = new Set(matchedB.map((record) => record.id))
  const overlapIds = new Set<string>()
  for (const id of idsA) {
    if (idsB.has(id)) overlapIds.add(id)
  }
  const overlap = overlapIds.size
  const finalA = excludeOverlap ? matchedA.filter((record) => !overlapIds.has(record.id)) : matchedA
  const finalB = excludeOverlap ? matchedB.filter((record) => !overlapIds.has(record.id)) : matchedB

  return {
    a: {
      records: finalA,
      matchedBeforeOverlap: matchedA.length,
      overlapRemoved: excludeOverlap ? overlap : 0,
      missing: missingA,
      missingLabel: missingLabel(definitionA),
      description: describeGroupDefinition(definitionA),
    },
    b: {
      records: finalB,
      matchedBeforeOverlap: matchedB.length,
      overlapRemoved: excludeOverlap ? overlap : 0,
      missing: missingB,
      missingLabel: missingLabel(definitionB),
      description: describeGroupDefinition(definitionB),
    },
    overview: {
      sharedFiltered: sharedFiltered.length,
      overlap,
      sharedFiltersDescription: describeSharedFilters(filters),
    },
  }
}

export interface StepPoint {
  step: number
  count: number
  mean: number | null
  median: number | null
}

export interface StepMetricSeries {
  key: CompareMetricKey
  a: StepPoint[]
  b: StepPoint[]
}

export interface CompareStepSupport {
  step: number
  presentA: number
  presentB: number
  decisionsA: number
  decisionsB: number
  observedKnownA: number
  observedKnownB: number
  opportunityKnownA: number
  opportunityKnownB: number
}

export interface OpportunityChoicePoint {
  step: number
  countA: number
  countB: number
  availableA: number | null
  observedA: number | null
  availableB: number | null
  observedB: number | null
}

export interface SequentialComparison {
  maxStep: number
  series: Record<CompareMetricKey, StepMetricSeries>
  support: CompareStepSupport[]
  opportunityChoice: OpportunityChoicePoint[]
  observedStepMax: number
}

interface StepBucket {
  present: number
  outDegree: number[]
  inDegree: number[]
  wordCount: number[]
  remainingDistance: number[]
  actions: number
  backs: number
  decisions: number
  revisitDecisions: number
  observedKnown: number
  observedProgress: number
  observedStagnation: number
  observedDetour: number
  opportunityKnown: number
  opportunitySum: number
  compatible: number
  compatibleOpportunitySum: number
  compatibleProgress: number
}

function createBucket(): StepBucket {
  return {
    present: 0,
    outDegree: [],
    inDegree: [],
    wordCount: [],
    remainingDistance: [],
    actions: 0,
    backs: 0,
    decisions: 0,
    revisitDecisions: 0,
    observedKnown: 0,
    observedProgress: 0,
    observedStagnation: 0,
    observedDetour: 0,
    opportunityKnown: 0,
    opportunitySum: 0,
    compatible: 0,
    compatibleOpportunitySum: 0,
    compatibleProgress: 0,
  }
}

function observedMaxStep(records: SessionRecord[]): number {
  let maximum = 0
  for (const record of records) {
    const length = Math.min(record.rawActionKinds.length, record.rawStepDistances.length)
    maximum = Math.max(maximum, Math.max(0, length - 1))
  }
  return maximum
}

function createBuckets(maxStep: number): StepBucket[] {
  return Array.from({ length: maxStep + 1 }, () => createBucket())
}

function pushFinite(target: number[], value: number | null | undefined): void {
  if (typeof value === 'number' && Number.isFinite(value)) {
    target.push(value)
  }
}

function accumulate(
  records: SessionRecord[],
  buckets: StepBucket[],
  articleOutDegree: Array<number | null>,
  articleInDegree: Array<number | null>,
  articleTextWordCount: Array<number | null>,
  maxStep: number,
): void {
  for (const record of records) {
    const articles = parseArticleIds(record.rawStepArticles)
    const kinds = record.rawActionKinds
    const distances = record.rawStepDistances
    const opportunities = record.stepOpportunityShares ?? []
    const lastStep = Math.min(maxStep, kinds.length - 1, distances.length - 1)
    for (let step = 0; step <= lastStep; step += 1) {
      const bucket = buckets[step]
      const articleId = articles[step]
      const hasArticle = typeof articleId === 'number' && articleId >= 0
      bucket.present += 1
      if (hasArticle) {
        pushFinite(bucket.outDegree, articleOutDegree[articleId])
        pushFinite(bucket.inDegree, articleInDegree[articleId])
        pushFinite(bucket.wordCount, articleTextWordCount[articleId])
      }
      pushFinite(bucket.remainingDistance, distances[step])

      if (step === 0) {
        continue
      }
      const code = kinds[step]
      if (!code) {
        continue
      }
      bucket.actions += 1
      if (code === 'b') {
        bucket.backs += 1
        continue
      }
      bucket.decisions += 1
      if (code === 'r') {
        bucket.revisitDecisions += 1
      }
      const before = distances[step - 1]
      const after = distances[step]
      const opportunity = opportunities[step]
      let observed: 'progress' | 'stagnation' | 'detour' | 'unknown' = 'unknown'
      if (
        typeof before === 'number' && Number.isFinite(before)
        && typeof after === 'number' && Number.isFinite(after)
      ) {
        bucket.observedKnown += 1
        if (after < before) {
          observed = 'progress'
          bucket.observedProgress += 1
        } else if (after === before) {
          observed = 'stagnation'
          bucket.observedStagnation += 1
        } else {
          observed = 'detour'
          bucket.observedDetour += 1
        }
      }
      const hasOpportunity = typeof opportunity === 'number' && Number.isFinite(opportunity)
      if (hasOpportunity) {
        bucket.opportunityKnown += 1
        bucket.opportunitySum += opportunity as number
      }
      if (observed !== 'unknown' && hasOpportunity) {
        bucket.compatible += 1
        bucket.compatibleOpportunitySum += opportunity as number
        if (observed === 'progress') {
          bucket.compatibleProgress += 1
        }
      }
    }
  }
}

function median(values: number[]): number | null {
  if (values.length === 0) {
    return null
  }
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle]
}

function numericPoint(step: number, values: number[]): StepPoint {
  if (values.length === 0) {
    return { step, count: 0, mean: null, median: null }
  }
  const sum = values.reduce((total, value) => total + value, 0)
  return {
    step,
    count: values.length,
    mean: sum / values.length,
    median: median(values),
  }
}

function ratePoint(step: number, numerator: number, denominator: number): StepPoint {
  return {
    step,
    count: denominator,
    mean: denominator > 0 ? numerator / denominator : null,
    median: null,
  }
}

function meanPoint(step: number, sum: number, count: number): StepPoint {
  return {
    step,
    count,
    mean: count > 0 ? sum / count : null,
    median: null,
  }
}

export function buildSequentialComparison(
  recordsA: SessionRecord[],
  recordsB: SessionRecord[],
  articleOutDegree: Array<number | null>,
  articleInDegree: Array<number | null>,
  articleTextWordCount: Array<number | null>,
  requestedMaxStep: number,
): SequentialComparison {
  const observed = observedMaxStep([...recordsA, ...recordsB])
  const maxStep = Math.max(0, Math.min(Math.floor(requestedMaxStep), observed))
  const bucketsA = createBuckets(maxStep)
  const bucketsB = createBuckets(maxStep)
  accumulate(recordsA, bucketsA, articleOutDegree, articleInDegree, articleTextWordCount, maxStep)
  accumulate(recordsB, bucketsB, articleOutDegree, articleInDegree, articleTextWordCount, maxStep)

  const series = {} as Record<CompareMetricKey, StepMetricSeries>
  for (const metric of COMPARE_METRICS) {
    series[metric.key] = { key: metric.key, a: [], b: [] }
  }

  const support: CompareStepSupport[] = []
  const opportunityChoice: OpportunityChoicePoint[] = []

  for (let step = 0; step <= maxStep; step += 1) {
    const a = bucketsA[step]
    const b = bucketsB[step]
    series.remainingDistance.a.push(numericPoint(step, a.remainingDistance))
    series.remainingDistance.b.push(numericPoint(step, b.remainingDistance))
    series.outDegree.a.push(numericPoint(step, a.outDegree))
    series.outDegree.b.push(numericPoint(step, b.outDegree))
    series.inDegree.a.push(numericPoint(step, a.inDegree))
    series.inDegree.b.push(numericPoint(step, b.inDegree))
    series.wordCount.a.push(numericPoint(step, a.wordCount))
    series.wordCount.b.push(numericPoint(step, b.wordCount))
    series.observedProgressShare.a.push(ratePoint(step, a.observedProgress, a.observedKnown))
    series.observedProgressShare.b.push(ratePoint(step, b.observedProgress, b.observedKnown))
    series.stagnationShare.a.push(ratePoint(step, a.observedStagnation, a.observedKnown))
    series.stagnationShare.b.push(ratePoint(step, b.observedStagnation, b.observedKnown))
    series.detourShare.a.push(ratePoint(step, a.observedDetour, a.observedKnown))
    series.detourShare.b.push(ratePoint(step, b.observedDetour, b.observedKnown))
    series.backtrackRate.a.push(ratePoint(step, a.backs, a.actions))
    series.backtrackRate.b.push(ratePoint(step, b.backs, b.actions))
    series.repeatVisitRate.a.push(ratePoint(step, a.revisitDecisions, a.decisions))
    series.repeatVisitRate.b.push(ratePoint(step, b.revisitDecisions, b.decisions))
    series.availableProgressShare.a.push(meanPoint(step, a.opportunitySum, a.opportunityKnown))
    series.availableProgressShare.b.push(meanPoint(step, b.opportunitySum, b.opportunityKnown))

    support.push({
      step,
      presentA: a.present,
      presentB: b.present,
      decisionsA: a.decisions,
      decisionsB: b.decisions,
      observedKnownA: a.observedKnown,
      observedKnownB: b.observedKnown,
      opportunityKnownA: a.opportunityKnown,
      opportunityKnownB: b.opportunityKnown,
    })
    opportunityChoice.push({
      step,
      countA: a.compatible,
      countB: b.compatible,
      availableA: a.compatible > 0 ? a.compatibleOpportunitySum / a.compatible : null,
      observedA: a.compatible > 0 ? a.compatibleProgress / a.compatible : null,
      availableB: b.compatible > 0 ? b.compatibleOpportunitySum / b.compatible : null,
      observedB: b.compatible > 0 ? b.compatibleProgress / b.compatible : null,
    })
  }

  return {
    maxStep,
    series,
    support,
    opportunityChoice,
    observedStepMax: observed,
  }
}

export interface ComparePairRow {
  key: string
  start: number
  target: number
  initialDistance: number | null
  aCount: number
  bCount: number
  aFinished: number
  bFinished: number
  aCompletion: number | null
  bCompletion: number | null
  aProgress: number | null
  bProgress: number | null
  totalCount: number
}

function meanOf(values: Array<number | null | undefined>): number | null {
  let sum = 0
  let count = 0
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      sum += value
      count += 1
    }
  }
  return count > 0 ? sum / count : null
}

export function buildPairSummary(
  recordsA: SessionRecord[],
  recordsB: SessionRecord[],
  options: { minSupportPerGroup?: number; requireBoth?: boolean; limit?: number } = {},
): ComparePairRow[] {
  const minSupport = options.minSupportPerGroup ?? 1
  const requireBoth = options.requireBoth ?? false
  const limit = options.limit ?? 40
  const grouped = new Map<string, { a: SessionRecord[]; b: SessionRecord[] }>()

  for (const record of recordsA) {
    const key = `${record.start}-${record.target}`
    const entry = grouped.get(key) ?? { a: [], b: [] }
    entry.a.push(record)
    grouped.set(key, entry)
  }
  for (const record of recordsB) {
    const key = `${record.start}-${record.target}`
    const entry = grouped.get(key) ?? { a: [], b: [] }
    entry.b.push(record)
    grouped.set(key, entry)
  }

  const rows: ComparePairRow[] = []
  for (const [key, entry] of grouped) {
    if (entry.a.length < minSupport && entry.b.length < minSupport) {
      continue
    }
    if (requireBoth && (entry.a.length < minSupport || entry.b.length < minSupport)) {
      continue
    }
    const sample = entry.a[0] ?? entry.b[0]
    if (!sample) {
      continue
    }
    const aFinished = entry.a.filter((record) => record.status === 'finished').length
    const bFinished = entry.b.filter((record) => record.status === 'finished').length
    rows.push({
      key,
      start: sample.start,
      target: sample.target,
      initialDistance: sample.initialDistance,
      aCount: entry.a.length,
      bCount: entry.b.length,
      aFinished,
      bFinished,
      aCompletion: entry.a.length > 0 ? aFinished / entry.a.length : null,
      bCompletion: entry.b.length > 0 ? bFinished / entry.b.length : null,
      aProgress: meanOf(entry.a.map((record) => record.progressMakingClickShare)),
      bProgress: meanOf(entry.b.map((record) => record.progressMakingClickShare)),
      totalCount: entry.a.length + entry.b.length,
    })
  }

  rows.sort((left, right) => right.totalCount - left.totalCount
    || left.start - right.start
    || left.target - right.target)
  return rows.slice(0, limit)
}
