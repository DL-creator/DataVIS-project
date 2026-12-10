import { useEffect, useMemo, useState } from 'react'
import { ArticleSelect } from '../components/ArticleSelect'
import { FilterChip, FilterToolbar } from '../components/FilterToolbar'
import {
  CompareLineChart,
  CompareOpportunityChart,
  CompareSupportChart,
  formatChartValue,
  GROUP_COLORS,
} from '../components/CompareLineChart'
import {
  applySharedFilters,
  buildPairSummary,
  buildSequentialComparison,
  COMPARE_METRIC_BY_KEY,
  createGroupDefinition,
  describeSharedFilters,
  GROUP_PRESETS,
  hubPercentToRatio,
  hubRatioToPercent,
  normalizeGroupDefinition,
  prepareCompareGroups,
} from '../lib/compareNavigation'
import {
  clampActionDomain,
  describeActionDomain,
  fullActionDomain,
  isFullActionDomain,
  normalizeActionRange,
} from '../lib/compareInteraction'
import type { ActionRange } from '../lib/compareInteraction'
import type {
  CompareGroupDefinition,
  CompareGroupPreset,
  CompareMetricKey,
  CompareStepAggregation,
  StepPoint,
} from '../lib/compareNavigation'
import { saveCompareState, loadCompareState } from '../lib/pageState'
import { articleLabel } from '../lib/sessionRecords'
import { formatFixed } from '../lib/sessionAttributes'
import type {
  ArticleOption,
  CompareSelectionTransfer,
  SessionRecord,
} from '../types'

interface ComparePageProps {
  options: ArticleOption[]
  records: SessionRecord[]
  articleOutDegree: Array<number | null>
  articleInDegree: Array<number | null>
  articleTextWordCount: Array<number | null>
  initialDistances: number[]
  selectionTransfer: CompareSelectionTransfer | null
  onSelectionTransferConsumed: () => void
  onOpenPairInExplore: (startId: number, targetId: number, compareContext?: { groupA: { preset: string; threshold: number; hubMin?: number; hubMax?: number; patternSessionIds?: string[]; patternLabel?: string }; groupB: { preset: string; threshold: number; hubMin?: number; hubMax?: number; patternSessionIds?: string[]; patternLabel?: string }; excludeOverlap?: boolean }) => void
}

const DEFAULT_GROUP_A: CompareGroupDefinition = createGroupDefinition('firstClickHigher')
const DEFAULT_GROUP_B: CompareGroupDefinition = createGroupDefinition('firstClickEqualLower')
const DEFAULT_DISTANCE: number | null = null
const DEFAULT_MIN_SUPPORT = 5
const DEFAULT_MAX_STEP = 20
const DEFAULT_PAIR_MIN_SUPPORT = 5

type HighlightedGroup = 'a' | 'b' | null

function formatPercent(value: number | null, digits = 0): string {
  if (value === null || !Number.isFinite(value)) return '—'
  return `${formatFixed(value * 100, digits)}%`
}

function presetDescription(preset: CompareGroupPreset): string {
  return GROUP_PRESETS.find((entry) => entry.value === preset)?.description ?? ''
}

function pointValue(point: StepPoint | undefined, key: CompareMetricKey, aggregation: CompareStepAggregation): number | null {
  if (!point) return null
  const definition = COMPARE_METRIC_BY_KEY[key]
  return definition.supportsMedian && aggregation === 'median' ? point.median : point.mean
}

function completionStats(records: SessionRecord[]) {
  const finished = records.filter((r) => r.status === 'finished').length
  return { total: records.length, finished, completion: records.length > 0 ? finished / records.length : null }
}

interface GroupControlProps {
  group: 'a' | 'b'
  definition: CompareGroupDefinition
  eligibleCount: number
  completion: number | null
  overlapRemoved: number
  missing: number
  missingLabel: string | null
  originalTransferred: number | null
  matchingFilters: number | null
  onChange: (definition: CompareGroupDefinition) => void
}

function GroupControl({
  group, definition, eligibleCount, completion, overlapRemoved, missing, missingLabel,
  originalTransferred, matchingFilters, onChange,
}: GroupControlProps) {
  const color = GROUP_COLORS[group]
  const isPatternGroup = definition.preset === 'patternsSelection' || definition.preset === 'patternsComplement'

  function updatePreset(preset: CompareGroupPreset) {
    const next = createGroupDefinition(preset)
    // Preserve transferred selection metadata when switching between pattern presets.
    if ((preset === 'patternsSelection' || preset === 'patternsComplement') && definition.patternSessionIds) {
      next.patternSessionIds = definition.patternSessionIds
      next.patternLabel = definition.patternLabel
    }
    onChange(next)
  }

  function update(overrides: Partial<CompareGroupDefinition>) {
    onChange(normalizeGroupDefinition({ ...definition, ...overrides }))
  }

  const name = group.toUpperCase()
  const description = presetDescription(definition.preset)

  return (
    <div className={`compare-group-control compare-group-${group}`} style={{ borderLeftColor: color }}>
      <span className="compare-group-swatch" style={{ background: color }} aria-hidden="true" />
      <span className="compare-group-id">Group {name}</span>
      <label className="compare-inline-select" title={description}>
        <span className="visually-hidden">Group {name} definition. {description}</span>
        <select value={definition.preset} onChange={(e) => updatePreset(e.target.value as CompareGroupPreset)} aria-label={`Group ${name} definition`}>
          {GROUP_PRESETS.map((preset) => (
            <option key={preset.value} value={preset.value} title={preset.description}>{preset.label}</option>
          ))}
        </select>
      </label>
      {(definition.preset === 'hubQualityHigh' || definition.preset === 'hubQualityLow') ? (
        <label className="compare-inline-param">
          <span>Threshold</span>
          <input
            type="number" min={0} max={100} step={5}
            value={hubRatioToPercent(definition.threshold)}
            onChange={(e) => {
              const next = Number(e.target.value)
              if (Number.isFinite(next)) update({ threshold: hubPercentToRatio(Math.max(0, Math.min(100, next))) })
            }}
            aria-label={`Group ${name} hub quality threshold percent`}
          />
          <span className="compare-param-unit">%</span>
        </label>
      ) : null}
      {definition.preset === 'hubQualityRange' ? (
        <>
          <label className="compare-inline-param">
            <span>Min</span>
            <input type="number" min={0} max={100} step={5} value={hubRatioToPercent(definition.hubMin)}
              onChange={(e) => { const next = Number(e.target.value); if (Number.isFinite(next)) update({ hubMin: hubPercentToRatio(Math.max(0, Math.min(100, next))) }) }}
              aria-label={`Group ${name} minimum hub quality percent`} />
            <span className="compare-param-unit">%</span>
          </label>
          <label className="compare-inline-param">
            <span>Max</span>
            <input type="number" min={0} max={100} step={5} value={hubRatioToPercent(definition.hubMax)}
              onChange={(e) => { const next = Number(e.target.value); if (Number.isFinite(next)) update({ hubMax: hubPercentToRatio(Math.max(0, Math.min(100, next))) }) }}
              aria-label={`Group ${name} maximum hub quality percent`} />
            <span className="compare-param-unit">%</span>
          </label>
        </>
      ) : null}
      {(definition.preset === 'highEffort' || definition.preset === 'lowEffort') ? (
        <label className="compare-inline-param">
          <span>Actions</span>
          <input type="number" min={0} step={1} value={definition.threshold}
            onChange={(e) => { const next = Number(e.target.value); if (Number.isFinite(next)) update({ threshold: Math.max(0, Math.round(next)) }) }}
            aria-label={`Group ${name} action threshold`} />
        </label>
      ) : null}
      {isPatternGroup ? (
        <span className="compare-pattern-note-inline" title={definition.patternLabel ?? undefined}>
          {definition.patternLabel ?? 'No Patterns selection transferred'}
          {originalTransferred !== null ? ` \u00b7 ${originalTransferred.toLocaleString()} transferred` : ''}
          {originalTransferred !== null && matchingFilters !== null && matchingFilters !== originalTransferred
            ? ` \u00b7 ${matchingFilters.toLocaleString()} match current filters`
            : ''}
        </span>
      ) : null}
      {overlapRemoved > 0 ? <span className="compare-inline-warning">{overlapRemoved.toLocaleString()} overlap removed</span> : null}
      {missing > 0 ? (
        <span className="compare-inline-warning" title={`${missing.toLocaleString()} missing ${missingLabel ?? 'required values'}`}>
          {missing.toLocaleString()} missing
        </span>
      ) : null}
      <span className="compare-group-stats" aria-label={`Group ${name} counts`}>
        <strong>{eligibleCount.toLocaleString()}</strong> sessions &middot; {formatPercent(completion)}<span className="compare-hide-narrow"> completion</span>
      </span>
    </div>
  )
}
export function ComparePage({
  options,
  records,
  articleOutDegree,
  articleInDegree,
  articleTextWordCount,
  initialDistances,
  selectionTransfer,
  onSelectionTransferConsumed,
  onOpenPairInExplore,
}: ComparePageProps) {
  const [groupA, setGroupA] = useState<CompareGroupDefinition>(DEFAULT_GROUP_A)
  const [groupB, setGroupB] = useState<CompareGroupDefinition>(DEFAULT_GROUP_B)
  const [distance, setDistance] = useState<number | null>(DEFAULT_DISTANCE)
  const [startId, setStartId] = useState<number | null>(null)
  const [targetId, setTargetId] = useState<number | null>(null)
  const [excludeOverlap, setExcludeOverlap] = useState(true)
  const [aggregation, setAggregation] = useState<CompareStepAggregation>('mean')
  const [minSupport, setMinSupport] = useState(DEFAULT_MIN_SUPPORT)
  const [maxStep, setMaxStep] = useState(DEFAULT_MAX_STEP)
  const [selectedStep, setSelectedStep] = useState(0)
  const [hoveredStep, setHoveredStep] = useState<number | null>(null)
  const [zoomRange, setZoomRange] = useState<ActionRange | null>(null)
  const [rangeStartInput, setRangeStartInput] = useState('0')
  const [rangeEndInput, setRangeEndInput] = useState('20')
  const [highlightedGroup, setHighlightedGroup] = useState<HighlightedGroup>(null)
  const [pairMinSupport, setPairMinSupport] = useState(DEFAULT_PAIR_MIN_SUPPORT)
  const [pairRequireBoth, setPairRequireBoth] = useState(true)
  const [filtersOpen, setFiltersOpen] = useState(true)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [stepDetailsOpen, setStepDetailsOpen] = useState(true)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [pairsOpen, setPairsOpen] = useState(false)
  const [stateRestored, setStateRestored] = useState(false)

  useEffect(() => {
    const storedCompareState = loadCompareState()
    if (storedCompareState) {
      setGroupA(normalizeGroupDefinition(storedCompareState.groupA))
      setGroupB(normalizeGroupDefinition(storedCompareState.groupB))
      setDistance(storedCompareState.distance)
      setStartId(storedCompareState.startId)
      setTargetId(storedCompareState.targetId)
      setExcludeOverlap(storedCompareState.excludeOverlap)
      setAggregation(storedCompareState.aggregation)
      setMinSupport(storedCompareState.minSupport)
      setMaxStep(storedCompareState.maxStep)
      setSelectedStep(storedCompareState.selectedStep)
      setZoomRange(storedCompareState.zoomRange)
      setRangeStartInput(storedCompareState.rangeStartInput)
      setRangeEndInput(storedCompareState.rangeEndInput)
      setHighlightedGroup(storedCompareState.highlightedGroup)
      setPairMinSupport(storedCompareState.pairMinSupport)
      setPairRequireBoth(storedCompareState.pairRequireBoth)
      setFiltersOpen(storedCompareState.filtersOpen)
      setSettingsOpen(storedCompareState.settingsOpen)
      setStepDetailsOpen(storedCompareState.stepDetailsOpen)
      setDetailsOpen(storedCompareState.detailsOpen)
      setPairsOpen(storedCompareState.pairsOpen)
    }
    setStateRestored(true)
  }, [])

  useEffect(() => {
    if (!selectionTransfer) return
    const ids = [...new Set(selectionTransfer.sessionIds)]
    const make = (preset: 'patternsSelection' | 'patternsComplement') => createGroupDefinition(preset, {
      patternSessionIds: ids,
      patternLabel: selectionTransfer.label,
    })
    if (selectionTransfer.target === 'a') setGroupA(make('patternsSelection'))
    else if (selectionTransfer.target === 'b') setGroupB(make('patternsSelection'))
    else { setGroupA(make('patternsSelection')); setGroupB(make('patternsComplement')) }
    setSelectedStep(0)
    setHoveredStep(null)
    setZoomRange(null)
    onSelectionTransferConsumed()
  }, [selectionTransfer, onSelectionTransferConsumed])

  useEffect(() => {
    if (!stateRestored || selectionTransfer) return
    saveCompareState({
      groupA,
      groupB,
      distance,
      startId,
      targetId,
      excludeOverlap,
      aggregation,
      minSupport,
      maxStep,
      selectedStep,
      zoomRange,
      rangeStartInput,
      rangeEndInput,
      highlightedGroup,
      pairMinSupport,
      pairRequireBoth,
      filtersOpen,
      settingsOpen,
      stepDetailsOpen,
      detailsOpen,
      pairsOpen,
    })
  }, [stateRestored, selectionTransfer, groupA, groupB, distance, startId, targetId, excludeOverlap, aggregation, minSupport, maxStep, selectedStep, zoomRange, rangeStartInput, rangeEndInput, highlightedGroup, pairMinSupport, pairRequireBoth, filtersOpen, settingsOpen, stepDetailsOpen, detailsOpen, pairsOpen])

  const sharedFilters = useMemo(() => ({ distance, startId, targetId }), [distance, startId, targetId])
  const prepared = useMemo(
    () => prepareCompareGroups(records, groupA, groupB, sharedFilters, excludeOverlap),
    [records, groupA, groupB, sharedFilters, excludeOverlap],
  )
  const filterImpact = useMemo(() => {
    const shared = applySharedFilters(records, sharedFilters)
    const sharedIds = new Set(shared.map((r) => r.id))
    const count = (ids: string[] | null) => {
      if (!ids) return null
      let n = 0
      for (const id of ids) if (sharedIds.has(id)) n += 1
      return n
    }
    return {
      aOriginal: groupA.patternSessionIds?.length ?? null,
      aMatching: count(groupA.patternSessionIds),
      bOriginal: groupB.patternSessionIds?.length ?? null,
      bMatching: count(groupB.patternSessionIds),
    }
  }, [records, sharedFilters, groupA.patternSessionIds, groupB.patternSessionIds])

  const comparison = useMemo(
    () => buildSequentialComparison(prepared.a.records, prepared.b.records, articleOutDegree, articleInDegree, articleTextWordCount, maxStep),
    [prepared, articleOutDegree, articleInDegree, articleTextWordCount, maxStep],
  )
  const pairRows = useMemo(
    () => buildPairSummary(prepared.a.records, prepared.b.records, { minSupportPerGroup: pairMinSupport, requireBoth: pairRequireBoth, limit: 14 }),
    [prepared, pairMinSupport, pairRequireBoth],
  )

  const currentStep = Math.min(selectedStep, comparison.maxStep)
  const activeStep = hoveredStep !== null ? Math.min(hoveredStep, comparison.maxStep) : currentStep
  const stepSupport = comparison.support[activeStep]
  const opportunityPoint = comparison.opportunityChoice[activeStep]
  const isFirstClickConnectivity =
    groupA.preset === 'firstClickHigher' ||
    groupA.preset === 'firstClickEqualLower' ||
    groupB.preset === 'firstClickHigher' ||
    groupB.preset === 'firstClickEqualLower'
  const groupAStats = useMemo(() => completionStats(prepared.a.records), [prepared.a.records])
  const groupBStats = useMemo(() => completionStats(prepared.b.records), [prepared.b.records])

  const fullDomain = fullActionDomain(comparison.maxStep)
  const domain = clampActionDomain(zoomRange, comparison.maxStep)
  const zoomed = zoomRange !== null && !isFullActionDomain(domain, comparison.maxStep)

  useEffect(() => {
    setZoomRange((previous) => (previous ? clampActionDomain(previous, comparison.maxStep) : previous))
  }, [comparison.maxStep])

  useEffect(() => {
    setRangeStartInput(String(domain.start))
    setRangeEndInput(String(domain.end))
  }, [domain.start, domain.end])

  function selectStep(step: number) {
    if (step === selectedStep) {
      setSelectedStep(0)
    } else {
      setSelectedStep(Math.max(0, Math.min(comparison.maxStep, step)))
    }
  }
  function applyZoomRange(start: number, end: number) {
    setZoomRange(normalizeActionRange(start, end, comparison.maxStep))
  }
  function handleBrush(range: ActionRange) {
    applyZoomRange(range.start, range.end)
  }
  function resetZoom() { setZoomRange(null) }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || !zoomed || event.defaultPrevented) return
      const target = event.target as HTMLElement | null
      const tag = target?.tagName?.toLowerCase()
      if (tag === 'input' || tag === 'select' || tag === 'textarea' || target?.isContentEditable) return
      setZoomRange(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [zoomed])
  function resetComparison() {
    setGroupA(DEFAULT_GROUP_A); setGroupB(DEFAULT_GROUP_B); setDistance(DEFAULT_DISTANCE)
    setStartId(null); setTargetId(null); setExcludeOverlap(true); setAggregation('mean')
    setMinSupport(DEFAULT_MIN_SUPPORT); setMaxStep(DEFAULT_MAX_STEP); setSelectedStep(0)
    setHoveredStep(null); setZoomRange(null); setHighlightedGroup(null)
    setPairMinSupport(DEFAULT_PAIR_MIN_SUPPORT); setPairRequireBoth(true)
  }

  const hasBothGroups = prepared.a.records.length > 0 && prepared.b.records.length > 0
  const transferNotice = (filterImpact.aOriginal !== null && filterImpact.aMatching !== null && filterImpact.aMatching !== filterImpact.aOriginal)
    || (filterImpact.bOriginal !== null && filterImpact.bMatching !== null && filterImpact.bMatching !== filterImpact.bOriginal)

  return (
        <div className="page-layout compare-layout" aria-label="Compare page">
          <div className="compare-workspace" onClick={(e) => {
            const target = e.target as HTMLElement
            const onChart = target.closest('.compare-chart') !== null
            const onStepDetails = target.closest('#compare-step-details') !== null
            if (!onChart && !onStepDetails) {
              setSelectedStep(0)
              setHoveredStep(null)
            }
          }}>
        <div className="compare-sticky">
          <div className="compare-groups" aria-label="Group definitions">
            <GroupControl group="a" definition={groupA} eligibleCount={prepared.a.records.length} completion={groupAStats.completion}
              overlapRemoved={prepared.a.overlapRemoved} missing={prepared.a.missing} missingLabel={prepared.a.missingLabel}
              originalTransferred={filterImpact.aOriginal} matchingFilters={filterImpact.aMatching}
              onChange={(d) => setGroupA(normalizeGroupDefinition(d))} />
            <GroupControl group="b" definition={groupB} eligibleCount={prepared.b.records.length} completion={groupBStats.completion}
              overlapRemoved={prepared.b.overlapRemoved} missing={prepared.b.missing} missingLabel={prepared.b.missingLabel}
              originalTransferred={filterImpact.bOriginal} matchingFilters={filterImpact.bMatching}
              onChange={(d) => setGroupB(normalizeGroupDefinition(d))} />
          </div>
        </div>

        <div className="compare-toolbar" aria-label="Shared filters">
          <FilterToolbar
            id="compare-filters"
            open={filtersOpen}
            onToggle={() => setFiltersOpen((v) => !v)}
            ariaLabel="Shared filters"
            collapsedSummary={<FilterChip tone="neutral" title={describeSharedFilters(sharedFilters)}>{describeSharedFilters(sharedFilters)}</FilterChip>}
            status={(
              <>
                {prepared.overview.overlap > 0 ? (
                  <FilterChip tone={excludeOverlap ? 'neutral' : 'warn'}>
                    {prepared.overview.overlap.toLocaleString()} overlap {excludeOverlap ? 'excluded' : 'kept (not independent)'}
                  </FilterChip>
                ) : null}
                {transferNotice ? <FilterChip tone="warn">Transferred selection is restricted by current filters</FilterChip> : null}
                {!hasBothGroups ? <FilterChip tone="warn">Two-group comparison unavailable</FilterChip> : null}
              </>
            )}
            actions={(
              <>
                <button type="button" className="secondary-button" onClick={() => setSettingsOpen((v) => !v)} aria-expanded={settingsOpen} aria-controls="compare-settings">Settings</button>
                <button type="button" className="text-button" onClick={resetComparison}>Reset</button>
              </>
            )}
          >
            <div className="compare-filter-fields">
              <label className="compare-toolbar-field">
                <span>Initial distance</span>
                <select value={distance === null ? 'any' : String(distance)} onChange={(e) => setDistance(e.target.value === 'any' ? null : Number(e.target.value))}>
                  <option value="any">Any</option>
                  {initialDistances.map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </label>
              <div className="compare-toolbar-pair">
                <ArticleSelect label="Start" options={options} value={startId} onChange={setStartId} placeholder="Any start article" />
              </div>
              <div className="compare-toolbar-pair">
                <ArticleSelect label="Target" options={options} value={targetId} onChange={setTargetId} placeholder="Any target article" />
              </div>
            </div>
          </FilterToolbar>
        </div>

        {settingsOpen ? (
          <div id="compare-settings" className="compare-settings" aria-label="Comparison settings">
            <label className="compare-inline-param">
              <span>Min contributing sessions</span>
              <input type="number" min={1} step={1} value={minSupport} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) setMinSupport(Math.max(1, Math.round(n))) }} />
            </label>
            <label className="compare-inline-param">
              <span>Max action index</span>
              <input type="number" min={0} step={1} value={maxStep} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) setMaxStep(Math.max(0, Math.round(n))) }} />
            </label>
            <label className="compare-inline-param">
              <span>Aggregation</span>
              <select value={aggregation} onChange={(e) => setAggregation(e.target.value as CompareStepAggregation)}>
                <option value="mean">Mean</option>
                <option value="median">Median (numeric metrics)</option>
              </select>
            </label>
            <label className="compare-toggle compare-toggle-inline">
              <input type="checkbox" checked={excludeOverlap} onChange={(e) => setExcludeOverlap(e.target.checked)} />
              <span>Exclude overlap between groups</span>
            </label>
            <span className="compare-settings-note">Shared filters apply to both groups; min support affects chart display only.</span>
          </div>
        ) : null}

        <section id="compare-step-details" className="compare-details-panel" aria-label="Step details">
          <div className="compare-details-header">
            <div className="compare-details-heading">
              <button
                type="button"
                className="filter-toggle"
                onClick={() => setStepDetailsOpen((v) => !v)}
                aria-expanded={stepDetailsOpen}
                aria-controls="compare-step-details-body"
              >
                <span className={`filter-chevron${stepDetailsOpen ? ' is-open' : ''}`} aria-hidden="true" />
                Step details
              </button>
              {stepDetailsOpen ? (
                <span className="compare-details-sub">Step {activeStep}{activeStep === 0 ? ' (start)' : ''}{hoveredStep !== null && hoveredStep !== currentStep ? ' (hover)' : ' (selected)'}</span>
              ) : null}
            </div>
            {stepDetailsOpen ? (
              <div className="compare-details-actions">
                <button type="button" className="text-button" onClick={() => selectStep(currentStep - 1)} disabled={currentStep <= 0}>Prev</button>
                <button type="button" className="text-button" onClick={() => selectStep(currentStep + 1)} disabled={currentStep >= comparison.maxStep}>Next</button>
                <button type="button" className="text-button" onClick={() => { setSelectedStep(0); setHoveredStep(null) }}>Clear selection</button>
                <button type="button" className="text-button" onClick={() => setDetailsOpen((v) => !v)} aria-expanded={detailsOpen}>{detailsOpen ? 'Hide table' : 'Show table'}</button>
              </div>
            ) : null}
          </div>
          {stepDetailsOpen ? (
            <div id="compare-step-details-body">
              {detailsOpen ? (
            <div className="metric-table-scroll">
              <table className="metric-table compare-step-table">
                <thead><tr><th scope="col">Measure</th><th scope="col">Group A</th><th scope="col">Group B</th></tr></thead>
                <tbody>
                  <tr><th scope="row">Sessions present</th><td>{stepSupport?.presentA.toLocaleString() ?? '—'}</td><td>{stepSupport?.presentB.toLocaleString() ?? '—'}</td></tr>
                  <tr><th scope="row">Forward/revisit decisions</th><td>{stepSupport?.decisionsA.toLocaleString() ?? '—'}</td><td>{stepSupport?.decisionsB.toLocaleString() ?? '—'}</td></tr>
                  <tr><th scope="row">Known distance change</th><td>{stepSupport?.observedKnownA.toLocaleString() ?? '—'}</td><td>{stepSupport?.observedKnownB.toLocaleString() ?? '—'}</td></tr>
                  <tr><th scope="row">Opportunity data</th><td>{stepSupport?.opportunityKnownA.toLocaleString() ?? '—'}</td><td>{stepSupport?.opportunityKnownB.toLocaleString() ?? '—'}</td></tr>
                  {(['remainingDistance', 'outDegree', 'observedProgressShare', 'backtrackRate', 'availableProgressShare'] as CompareMetricKey[]).map((key) => {
                    const def = COMPARE_METRIC_BY_KEY[key]
                    const pointA = comparison.series[key].a[activeStep]
                    const pointB = comparison.series[key].b[activeStep]
                    return (
                      <tr key={key}>
                        <th scope="row">{def.shortLabel}</th>
                        <td>{formatChartValue(def, pointValue(pointA, key, aggregation))}<small className="compare-cell-support"> n={pointA?.count.toLocaleString() ?? 0}</small></td>
                        <td>{formatChartValue(def, pointValue(pointB, key, aggregation))}<small className="compare-cell-support"> n={pointB?.count.toLocaleString() ?? 0}</small></td>
                      </tr>
                    )
                  })}
                  <tr>
                    <th scope="row">Observed/available (compatible)</th>
                    <td>{formatChartValue(COMPARE_METRIC_BY_KEY.observedProgressShare, opportunityPoint?.observedA ?? null)} / {formatChartValue(COMPARE_METRIC_BY_KEY.availableProgressShare, opportunityPoint?.availableA ?? null)}<small className="compare-cell-support"> n={opportunityPoint?.countA.toLocaleString() ?? 0}</small></td>
                    <td>{formatChartValue(COMPARE_METRIC_BY_KEY.observedProgressShare, opportunityPoint?.observedB ?? null)} / {formatChartValue(COMPARE_METRIC_BY_KEY.availableProgressShare, opportunityPoint?.availableB ?? null)}<small className="compare-cell-support"> n={opportunityPoint?.countB.toLocaleString() ?? 0}</small></td>
                  </tr>
                </tbody>
              </table>
            </div>
              ) : (
            <div className="compare-step-summary">
<span>A: {stepSupport?.presentA.toLocaleString() ?? '—'} present</span>
<span>B: {stepSupport?.presentB.toLocaleString() ?? '—'} present</span>
              <span>Remaining: {formatChartValue(COMPARE_METRIC_BY_KEY.remainingDistance, pointValue(comparison.series.remainingDistance.a[activeStep], 'remainingDistance', aggregation))} / {formatChartValue(COMPARE_METRIC_BY_KEY.remainingDistance, pointValue(comparison.series.remainingDistance.b[activeStep], 'remainingDistance', aggregation))}</span>
              <span>Out-degree: {formatChartValue(COMPARE_METRIC_BY_KEY.outDegree, pointValue(comparison.series.outDegree.a[activeStep], 'outDegree', aggregation))} / {formatChartValue(COMPARE_METRIC_BY_KEY.outDegree, pointValue(comparison.series.outDegree.b[activeStep], 'outDegree', aggregation))}</span>
              <span>Backtrack: {formatChartValue(COMPARE_METRIC_BY_KEY.backtrackRate, pointValue(comparison.series.backtrackRate.a[activeStep], 'backtrackRate', aggregation))} / {formatChartValue(COMPARE_METRIC_BY_KEY.backtrackRate, pointValue(comparison.series.backtrackRate.b[activeStep], 'backtrackRate', aggregation))}</span>
            </div>
              )}
            </div>
          ) : null}
        </section>

        {!hasBothGroups ? (
          <p className="compare-inline-caveat is-warning" role="status">
            {prepared.a.records.length === 0 && prepared.b.records.length === 0
              ? 'Both groups are empty after definitions and shared filters. Adjust thresholds or filters.'
              : prepared.a.records.length === 0
                ? 'Group A is empty after definitions and shared filters. A two-group comparison is unavailable; adjust Group A or filters.'
                : 'Group B is empty after definitions and shared filters. A two-group comparison is unavailable; adjust Group B or filters.'}
          </p>
        ) : null}

                <div className="compare-zoom-bar" aria-label="Action-index zoom">
          <span className="compare-zoom-status">
            {zoomed ? `Zoomed to ${describeActionDomain(domain)}` : `Full range 0-${comparison.maxStep}`}
            <span className="compare-zoom-sep">·</span>
            <span>Drag charts to zoom; use the overview to pan.</span>
          </span>
          <div className="compare-zoom-actions">
            <label className="compare-inline-param compare-inline-param-compact">
              <span>Start</span>
              <input type="number" min={0} max={comparison.maxStep} value={rangeStartInput}
                onChange={(e) => setRangeStartInput(e.target.value)}
                onBlur={() => { const n = Number(rangeStartInput); if (Number.isFinite(n)) applyZoomRange(n, Number(rangeEndInput)) }}
                onKeyDown={(e) => { if (e.key === 'Enter') { const n = Number(rangeStartInput); if (Number.isFinite(n)) applyZoomRange(n, Number(rangeEndInput)) } }}
                aria-label="Zoom start action index" />
            </label>
            <label className="compare-inline-param compare-inline-param-compact">
              <span>End</span>
              <input type="number" min={0} max={comparison.maxStep} value={rangeEndInput}
                onChange={(e) => setRangeEndInput(e.target.value)}
                onBlur={() => { const n = Number(rangeEndInput); if (Number.isFinite(n)) applyZoomRange(Number(rangeStartInput), n) }}
                onKeyDown={(e) => { if (e.key === 'Enter') { const n = Number(rangeEndInput); if (Number.isFinite(n)) applyZoomRange(Number(rangeStartInput), n) } }}
                aria-label="Zoom end action index" />
            </label>
            <button type="button" className="text-button" onClick={resetZoom} disabled={!zoomed}>Reset zoom</button>
          </div>
        </div>

        <div className="compare-primary-grid" aria-label="Primary comparison charts">
          <CompareLineChart definition={COMPARE_METRIC_BY_KEY.remainingDistance} pointsA={comparison.series.remainingDistance.a} pointsB={comparison.series.remainingDistance.b}
            domain={domain} aggregation={aggregation} minSupport={minSupport} selectedStep={currentStep} hoveredStep={hoveredStep}
            highlightedGroup={highlightedGroup} onSelectStep={selectStep} onHoverStep={setHoveredStep} onBrush={handleBrush} yLabel="Remaining distance (links)" />
          <CompareLineChart definition={COMPARE_METRIC_BY_KEY.outDegree} pointsA={comparison.series.outDegree.a} pointsB={comparison.series.outDegree.b}
            domain={domain} aggregation={aggregation} minSupport={minSupport} selectedStep={currentStep} hoveredStep={hoveredStep}
            highlightedGroup={highlightedGroup} onSelectStep={selectStep} onHoverStep={setHoveredStep} onBrush={handleBrush} yLabel="Outgoing links"
            isFirstClickConnectivity={isFirstClickConnectivity} />
          <CompareOpportunityChart points={comparison.opportunityChoice} domain={domain} minSupport={minSupport}
            selectedStep={currentStep} hoveredStep={hoveredStep} highlightedGroup={highlightedGroup}
            onSelectStep={selectStep} onHoverStep={setHoveredStep} onBrush={handleBrush} yLabel="Progress-making links / clicks (%)" />
          <CompareLineChart definition={COMPARE_METRIC_BY_KEY.backtrackRate} pointsA={comparison.series.backtrackRate.a} pointsB={comparison.series.backtrackRate.b}
            domain={domain} aggregation={aggregation} minSupport={minSupport} selectedStep={currentStep} hoveredStep={hoveredStep}
            highlightedGroup={highlightedGroup} onSelectStep={selectStep} onHoverStep={setHoveredStep} onBrush={handleBrush} yLabel="Back clicks (%)" />
        </div>

        <CompareSupportChart support={comparison.support} maxStep={comparison.maxStep} minSupport={minSupport}
          domain={fullDomain} zoom={domain} groupTotalA={prepared.a.records.length} groupTotalB={prepared.b.records.length}
          selectedStep={currentStep} hoveredStep={hoveredStep} highlightedGroup={highlightedGroup}
          onSelectStep={selectStep} onHoverStep={setHoveredStep} onBrush={handleBrush} yLabel="Sessions" />

      

        <section className="compare-details-panel" aria-label="Start-target pair summaries">
          <div className="compare-details-header">
            <div>
              <strong>Start–target pairs</strong>
              <span className="compare-details-sub">Open a concrete task in Explore</span>
            </div>
            <div className="compare-details-actions">
              <label className="compare-inline-param compare-inline-param-compact">
                <span>Min/group</span>
                <input type="number" min={1} max={500} value={pairMinSupport} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) setPairMinSupport(Math.max(1, Math.min(500, Math.round(n)))) }} />
              </label>
              <label className="compare-toggle compare-toggle-inline"><input type="checkbox" checked={pairRequireBoth} onChange={(e) => setPairRequireBoth(e.target.checked)} /><span>Require both</span></label>
              <button type="button" className="text-button" onClick={() => setPairsOpen((v) => !v)} aria-expanded={pairsOpen}>{pairsOpen ? 'Hide' : 'Show'}</button>
            </div>
          </div>
          {pairsOpen ? (
            pairRows.length === 0 ? (
              <p className="compare-empty-inline">No start–target pair meets the current support/filter settings.</p>
            ) : (
              <div className="metric-table-scroll">
                <table className="metric-table compare-pair-table">
                  <thead><tr><th scope="col">Start → target</th><th scope="col">Dist.</th><th scope="col">A n</th><th scope="col">B n</th><th scope="col">A completion</th><th scope="col">B completion</th><th scope="col"><span className="visually-hidden">Open</span></th></tr></thead>
                  <tbody>
                    {pairRows.map((row) => (
                      <tr key={row.key}>
                        <th scope="row">{articleLabel(options, row.start)} → {articleLabel(options, row.target)}</th>
                        <td>{row.initialDistance ?? '—'}</td>
                        <td>{row.aCount.toLocaleString()}</td>
                        <td>{row.bCount.toLocaleString()}</td>
                        <td>{formatPercent(row.aCompletion)}</td>
                        <td>{formatPercent(row.bCompletion)}</td>
                        <td>                      <button type="button" className="link-button" onClick={() => onOpenPairInExplore(row.start, row.target, { groupA: { preset: groupA.preset, threshold: groupA.threshold, hubMin: groupA.hubMin, hubMax: groupA.hubMax, patternSessionIds: groupA.patternSessionIds, patternLabel: groupA.patternLabel }, groupB: { preset: groupB.preset, threshold: groupB.threshold, hubMin: groupB.hubMin, hubMax: groupB.hubMax, patternSessionIds: groupB.patternSessionIds, patternLabel: groupB.patternLabel }, excludeOverlap: excludeOverlap })}>Explore</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : <p className="compare-empty-inline">{pairRows.length.toLocaleString()} eligible pairs. Open to inspect and jump to Explore.</p>}
        </section>
      </div>
    </div>
  )
}