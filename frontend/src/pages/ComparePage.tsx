import { useEffect, useMemo, useState } from 'react'
import { ArticleSelect } from '../components/ArticleSelect'
import {
  CompareLineChart,
  CompareOpportunityChart,
  CompareSupportChart,
  formatChartValue,
  GROUP_COLORS,
} from '../components/CompareLineChart'
import {
  buildPairSummary,
  buildSequentialComparison,
  COMPARE_METRICS,
  COMPARE_METRIC_BY_KEY,
  createGroupDefinition,
  DEFAULT_COMPARE_METRICS,
  GROUP_PRESETS,
  MAX_COMPARE_METRICS,
  prepareCompareGroups,
} from '../lib/compareNavigation'
import type {
  CompareGroupDefinition,
  CompareGroupPreset,
  CompareMetricKey,
  CompareStepAggregation,
  StepPoint,
} from '../lib/compareNavigation'
import { articleLabel } from '../lib/sessionRecords'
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
  onOpenPairInExplore: (startId: number, targetId: number) => void
}

const DEFAULT_GROUP_A: CompareGroupDefinition = createGroupDefinition('firstClickHigher')
const DEFAULT_GROUP_B: CompareGroupDefinition = createGroupDefinition('firstClickEqualLower')
const DEFAULT_DISTANCE = 3
const DEFAULT_MIN_SUPPORT = 5
const DEFAULT_MAX_STEP = 20
const DEFAULT_PAIR_MIN_SUPPORT = 5

type HighlightedGroup = 'a' | 'b' | null

function formatPercent(value: number | null, digits = 0): string {
  if (value === null || !Number.isFinite(value)) {
    return '—'
  }
  return `${(value * 100).toFixed(digits)}%`
}

function presetDescription(preset: CompareGroupPreset): string {
  return GROUP_PRESETS.find((entry) => entry.value === preset)?.description ?? ''
}

function pointValue(
  point: StepPoint | undefined,
  key: CompareMetricKey,
  aggregation: CompareStepAggregation,
): number | null {
  if (!point) {
    return null
  }
  const definition = COMPARE_METRIC_BY_KEY[key]
  return definition.supportsMedian && aggregation === 'median' ? point.median : point.mean
}

function groupCaveat(a: CompareGroupDefinition, b: CompareGroupDefinition): string | null {
  const presets = new Set<CompareGroupPreset>([a.preset, b.preset])
  if (presets.has('finished') && presets.has('unfinished')) {
    return 'Completion status is fixed by this group definition. Differences in completion rates are therefore not empirical findings; focus on the steps before sessions diverge.'
  }
  if (presets.has('firstClickHigher') && presets.has('firstClickEqualLower')) {
    return 'First-step connectivity differences are guaranteed by this group definition and are not themselves a discovery. Focus on subsequent behaviour and outcomes.'
  }
  if (presets.has('shortestRoute') && presets.has('nonShortestRoute')) {
    return 'Shortest-route status is fixed by this group definition. Completion, excess-step, and remaining-distance differences partly follow from that definition.'
  }
  if (presets.has('backtracked') && presets.has('noBacktracking')) {
    return 'Backtracking presence is fixed by this group definition. Back-click rates are therefore partly guaranteed to differ.'
  }
  return null
}

interface GroupEditorProps {
  group: 'a' | 'b'
  definition: CompareGroupDefinition
  matchingCount: number
  overlapRemoved: number
  missing: number
  missingLabel: string | null
  onChange: (definition: CompareGroupDefinition) => void
}

function GroupEditor({
  group,
  definition,
  matchingCount,
  overlapRemoved,
  missing,
  missingLabel,
  onChange,
}: GroupEditorProps) {
  const color = GROUP_COLORS[group]
  const isPatternGroup = definition.preset === 'patternsSelection'
    || definition.preset === 'patternsComplement'

  function update(overrides: Partial<CompareGroupDefinition>) {
    onChange({ ...definition, ...overrides })
  }

  return (
    <section
      className={`compare-group-card compare-group-${group}`}
      style={{ borderLeftColor: color }}
      aria-label={`Group ${group.toUpperCase()} definition`}
    >
      <div className="compare-group-header">
        <span className="compare-group-swatch" style={{ background: color }} aria-hidden="true" />
        <div>
          <p className="eyebrow">Group {group.toUpperCase()}</p>
          <h3>{matchingCount.toLocaleString()} sessions</h3>
        </div>
      </div>
      <label className="compare-field">
        <span>Definition</span>
        <select
          value={definition.preset}
          onChange={(event) => update({ preset: event.target.value as CompareGroupPreset })}
        >
          {GROUP_PRESETS.map((preset) => (
            <option key={preset.value} value={preset.value}>{preset.label}</option>
          ))}
        </select>
      </label>
      <p className="compare-field-hint">{presetDescription(definition.preset)}</p>

      {definition.preset === 'hubQualityHigh' || definition.preset === 'hubQualityLow' ? (
        <label className="compare-field">
          <span>Hub-quality threshold</span>
          <input
            type="number"
            min={0}
            max={1}
            step={0.05}
            value={definition.threshold}
            onChange={(event) => {
              const next = Number(event.target.value)
              if (Number.isFinite(next)) {
                update({ threshold: Math.max(0, Math.min(1, next)) })
              }
            }}
          />
        </label>
      ) : null}

      {definition.preset === 'hubQualityRange' ? (
        <div className="compare-field-row">
          <label className="compare-field">
            <span>Minimum</span>
            <input
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={definition.hubMin}
              onChange={(event) => {
                const next = Number(event.target.value)
                if (Number.isFinite(next)) {
                  update({ hubMin: Math.max(0, Math.min(1, next)) })
                }
              }}
            />
          </label>
          <label className="compare-field">
            <span>Maximum</span>
            <input
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={definition.hubMax}
              onChange={(event) => {
                const next = Number(event.target.value)
                if (Number.isFinite(next)) {
                  update({ hubMax: Math.max(0, Math.min(1, next)) })
                }
              }}
            />
          </label>
        </div>
      ) : null}

      {definition.preset === 'highEffort' || definition.preset === 'lowEffort' ? (
        <label className="compare-field">
          <span>Actions threshold</span>
          <input
            type="number"
            min={0}
            step={1}
            value={definition.threshold}
            onChange={(event) => {
              const next = Number(event.target.value)
              if (Number.isFinite(next)) {
                update({ threshold: Math.max(0, Math.round(next)) })
              }
            }}
          />
        </label>
      ) : null}

      {isPatternGroup ? (
        <div className="compare-pattern-note">
          <span>{definition.patternLabel ?? 'No Patterns selection transferred'}</span>
          <small>{definition.patternSessionIds?.length.toLocaleString() ?? 0} transferred session IDs</small>
        </div>
      ) : null}

      <p className="compare-group-meta">
        {overlapRemoved > 0 ? `${overlapRemoved.toLocaleString()} overlapping sessions removed. ` : ''}
        {missing > 0
          ? `${missing.toLocaleString()} sessions lack ${missingLabel ?? 'required values'} and are excluded.`
          : 'All sessions in scope have the values required by this definition.'}
      </p>
    </section>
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
  onOpenPairInExplore,
}: ComparePageProps) {
  const [groupA, setGroupA] = useState<CompareGroupDefinition>(DEFAULT_GROUP_A)
  const [groupB, setGroupB] = useState<CompareGroupDefinition>(DEFAULT_GROUP_B)
  const [distance, setDistance] = useState<number | null>(DEFAULT_DISTANCE)
  const [startId, setStartId] = useState<number | null>(null)
  const [targetId, setTargetId] = useState<number | null>(null)
  const [excludeOverlap, setExcludeOverlap] = useState(true)
  const [metrics, setMetrics] = useState<CompareMetricKey[]>(DEFAULT_COMPARE_METRICS)
  const [aggregation, setAggregation] = useState<CompareStepAggregation>('mean')
  const [minSupport, setMinSupport] = useState(DEFAULT_MIN_SUPPORT)
  const [maxStep, setMaxStep] = useState(DEFAULT_MAX_STEP)
  const [selectedStep, setSelectedStep] = useState(1)
  const [highlightedGroup, setHighlightedGroup] = useState<HighlightedGroup>(null)
  const [pairMinSupport, setPairMinSupport] = useState(DEFAULT_PAIR_MIN_SUPPORT)
  const [pairRequireBoth, setPairRequireBoth] = useState(true)

  useEffect(() => {
    if (!selectionTransfer) {
      return
    }
    const ids = [...new Set(selectionTransfer.sessionIds)]
    const patternDefinition = (preset: 'patternsSelection' | 'patternsComplement') => createGroupDefinition(
      preset,
      {
        patternSessionIds: ids,
        patternLabel: selectionTransfer.label,
      },
    )
    if (selectionTransfer.target === 'a') {
      setGroupA(patternDefinition('patternsSelection'))
    } else if (selectionTransfer.target === 'b') {
      setGroupB(patternDefinition('patternsSelection'))
    } else {
      setGroupA(patternDefinition('patternsSelection'))
      setGroupB(patternDefinition('patternsComplement'))
    }
    setSelectedStep(1)
    setHighlightedGroup(null)
  }, [selectionTransfer])

  const sharedFilters = useMemo(
    () => ({ distance, startId, targetId }),
    [distance, startId, targetId],
  )
  const prepared = useMemo(
    () => prepareCompareGroups(records, groupA, groupB, sharedFilters, excludeOverlap),
    [records, groupA, groupB, sharedFilters, excludeOverlap],
  )
  const comparison = useMemo(
    () => buildSequentialComparison(
      prepared.a.records,
      prepared.b.records,
      articleOutDegree,
      articleInDegree,
      articleTextWordCount,
      maxStep,
    ),
    [prepared, articleOutDegree, articleInDegree, articleTextWordCount, maxStep],
  )
  const pairRows = useMemo(
    () => buildPairSummary(prepared.a.records, prepared.b.records, {
      minSupportPerGroup: pairMinSupport,
      requireBoth: pairRequireBoth,
      limit: 14,
    }),
    [prepared, pairMinSupport, pairRequireBoth],
  )

  const currentStep = Math.min(selectedStep, comparison.maxStep)
  const stepSupport = comparison.support[currentStep]
  const opportunityPoint = comparison.opportunityChoice[currentStep]
  const caveat = groupCaveat(groupA, groupB)

  const groupAStats = useMemo(() => {
    const finished = prepared.a.records.filter((record) => record.status === 'finished').length
    return {
      total: prepared.a.records.length,
      finished,
      completion: prepared.a.records.length > 0 ? finished / prepared.a.records.length : null,
    }
  }, [prepared.a.records])
  const groupBStats = useMemo(() => {
    const finished = prepared.b.records.filter((record) => record.status === 'finished').length
    return {
      total: prepared.b.records.length,
      finished,
      completion: prepared.b.records.length > 0 ? finished / prepared.b.records.length : null,
    }
  }, [prepared.b.records])

  function toggleMetric(key: CompareMetricKey) {
    setMetrics((previous) => {
      if (previous.includes(key)) {
        return previous.length <= 1 ? previous : previous.filter((entry) => entry !== key)
      }
      if (previous.length >= MAX_COMPARE_METRICS) {
        return previous
      }
      return [...previous, key]
    })
  }

  function selectStep(step: number) {
    setSelectedStep(Math.max(0, Math.min(comparison.maxStep, step)))
  }

  function resetComparison() {
    setGroupA(DEFAULT_GROUP_A)
    setGroupB(DEFAULT_GROUP_B)
    setDistance(DEFAULT_DISTANCE)
    setStartId(null)
    setTargetId(null)
    setExcludeOverlap(true)
    setMetrics(DEFAULT_COMPARE_METRICS)
    setAggregation('mean')
    setMinSupport(DEFAULT_MIN_SUPPORT)
    setMaxStep(DEFAULT_MAX_STEP)
    setSelectedStep(1)
    setHighlightedGroup(null)
    setPairMinSupport(DEFAULT_PAIR_MIN_SUPPORT)
    setPairRequireBoth(true)
  }

  return (
    <div className="page-layout compare-layout" aria-label="Compare page">
      <section className="page-intro">
        <p className="eyebrow">Compare</p>
        <h1>Compare navigation strategies across action steps</h1>
        <p>
          Define two session groups, hold shared filters constant, and inspect when their
          navigation behaviour, available opportunities, and outcomes diverge.
        </p>
      </section>

      <div className="compare-dashboard">
        <aside className="compare-sidebar">
          <section className="panel compare-controls-panel" aria-label="Group definitions">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Groups</p>
                <h2>Two comparison groups</h2>
              </div>
              <button type="button" className="text-button" onClick={resetComparison}>Reset</button>
            </div>
            <GroupEditor
              group="a"
              definition={groupA}
              matchingCount={prepared.a.records.length}
              overlapRemoved={prepared.a.overlapRemoved}
              missing={prepared.a.missing}
              missingLabel={prepared.a.missingLabel}
              onChange={setGroupA}
            />
            <GroupEditor
              group="b"
              definition={groupB}
              matchingCount={prepared.b.records.length}
              overlapRemoved={prepared.b.overlapRemoved}
              missing={prepared.b.missing}
              missingLabel={prepared.b.missingLabel}
              onChange={setGroupB}
            />
          </section>

          <section className="panel compare-controls-panel" aria-label="Shared filters">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Shared filters</p>
                <h2>Applied to both groups</h2>
              </div>
            </div>
            <label className="compare-field">
              <span>Initial shortest-path distance</span>
              <select
                value={distance === null ? 'any' : String(distance)}
                onChange={(event) => {
                  setDistance(event.target.value === 'any' ? null : Number(event.target.value))
                }}
              >
                <option value="any">Any distance</option>
                {initialDistances.map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </select>
            </label>
            <div className="compare-pair-fields">
              <ArticleSelect
                label="Start article"
                options={options}
                value={startId}
                onChange={setStartId}
                placeholder="Any start…"
              />
              <ArticleSelect
                label="Target article"
                options={options}
                value={targetId}
                onChange={setTargetId}
                placeholder="Any target…"
              />
            </div>
            <p className="compare-field-hint">
              {startId === null || targetId === null
                ? 'Set both articles to restrict the comparison to one start–target pair.'
                : `Pair filter: ${articleLabel(options, startId)} → ${articleLabel(options, targetId)}.`}
            </p>
            {startId !== null || targetId !== null ? (
              <button
                type="button"
                className="text-button"
                onClick={() => { setStartId(null); setTargetId(null) }}
              >
                Clear pair filter
              </button>
            ) : null}
            <label className="compare-toggle">
              <input
                type="checkbox"
                checked={excludeOverlap}
                onChange={(event) => setExcludeOverlap(event.target.checked)}
              />
              <span>Remove overlapping sessions from both groups</span>
            </label>
            <p className="compare-field-hint">
              Overlap is computed after definitions and shared filters. When not removed, groups are
              not independent; the overview reports the overlap explicitly.
            </p>
          </section>

          <section className="panel compare-controls-panel" aria-label="Display controls">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Display</p>
                <h2>Metrics and aggregation</h2>
              </div>
            </div>
            <p className="compare-field-title">Displayed metrics ({metrics.length}/{MAX_COMPARE_METRICS})</p>
            <div className="compare-metric-options">
              {COMPARE_METRICS.map((definition) => {
                const checked = metrics.includes(definition.key)
                const disabled = !checked && metrics.length >= MAX_COMPARE_METRICS
                return (
                  <label key={definition.key} className="compare-toggle">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={disabled || (checked && metrics.length <= 1)}
                      onChange={() => toggleMetric(definition.key)}
                    />
                    <span>{definition.label}</span>
                  </label>
                )
              })}
            </div>
            <div className="segmented-control compare-segmented" role="group" aria-label="Step aggregation">
              <button
                type="button"
                className={aggregation === 'mean' ? 'is-active' : ''}
                onClick={() => setAggregation('mean')}
              >
                Mean
              </button>
              <button
                type="button"
                className={aggregation === 'median' ? 'is-active' : ''}
                onClick={() => setAggregation('median')}
              >
                Median
              </button>
            </div>
            <p className="compare-field-hint">
              Median applies to count, distance, and word-count metrics. Share metrics always use their
              observed mean proportion.
            </p>
            <div className="compare-field-row">
              <label className="compare-field">
                <span>Minimum support per step</span>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={minSupport}
                  onChange={(event) => {
                    const next = Number(event.target.value)
                    if (Number.isFinite(next)) {
                      setMinSupport(Math.max(1, Math.min(500, Math.round(next))))
                    }
                  }}
                />
              </label>
              <label className="compare-field">
                <span>Maximum action index</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={maxStep}
                  onChange={(event) => {
                    const next = Number(event.target.value)
                    if (Number.isFinite(next)) {
                      setMaxStep(Math.max(1, Math.min(100, Math.round(next))))
                    }
                  }}
                />
              </label>
            </div>
            <div className="segmented-control compare-segmented" role="group" aria-label="Highlight a group">
              <button
                type="button"
                className={highlightedGroup === null ? 'is-active' : ''}
                onClick={() => setHighlightedGroup(null)}
              >
                Both
              </button>
              <button
                type="button"
                className={highlightedGroup === 'a' ? 'is-active' : ''}
                onClick={() => setHighlightedGroup('a')}
              >
                Group A
              </button>
              <button
                type="button"
                className={highlightedGroup === 'b' ? 'is-active' : ''}
                onClick={() => setHighlightedGroup('b')}
              >
                Group B
              </button>
            </div>
          </section>
        </aside>

        <div className="compare-results">
          <section className="panel compare-overview" aria-label="Comparison overview">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Overview</p>
                <h2>What is being compared?</h2>
              </div>
              <span className="badge">{prepared.overview.sharedFiltered.toLocaleString()} shared-filtered sessions</span>
            </div>
            <div className="compare-overview-grid">
              <div className="compare-overview-card compare-group-a">
                <span className="compare-group-swatch" style={{ background: GROUP_COLORS.a }} aria-hidden="true" />
                <div>
                  <strong>Group A · {groupAStats.total.toLocaleString()} sessions</strong>
                  <span>{prepared.a.description}</span>
                  <small>{groupAStats.finished.toLocaleString()} finished · {formatPercent(groupAStats.completion)} completion</small>
                </div>
              </div>
              <div className="compare-overview-card compare-group-b">
                <span className="compare-group-swatch" style={{ background: GROUP_COLORS.b }} aria-hidden="true" />
                <div>
                  <strong>Group B · {groupBStats.total.toLocaleString()} sessions</strong>
                  <span>{prepared.b.description}</span>
                  <small>{groupBStats.finished.toLocaleString()} finished · {formatPercent(groupBStats.completion)} completion</small>
                </div>
              </div>
            </div>
            <dl className="compare-summary-list">
              <div>
                <dt>Shared filters</dt>
                <dd>{prepared.overview.sharedFiltersDescription}</dd>
              </div>
              <div>
                <dt>Group overlap</dt>
                <dd>
                  {prepared.overview.overlap.toLocaleString()} sessions
                  {prepared.overview.overlap > 0
                    ? excludeOverlap ? ' (removed from both groups)' : ' (kept in both; groups are not independent)'
                    : ''}
                </dd>
              </div>
              <div>
                <dt>Contributing cohort</dt>
                <dd>
                  Sessions end at different steps; counts are shown per step rather than padded with
                  artificial zeros or carried forward.
                </dd>
              </div>
            </dl>
            {caveat ? <p className="compare-warning">{caveat}</p> : null}
            {prepared.a.records.length === 0 || prepared.b.records.length === 0 ? (
              <p className="empty-state">
                One group is empty after the current definition and shared filters. Adjust the groups or
                filters to compare supported observations.
              </p>
            ) : null}
          </section>

          <section className="panel compare-sequential" aria-labelledby="compare-sequential-title">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Sequential comparison</p>
                <h2 id="compare-sequential-title">Strategy trajectories by action index</h2>
              </div>
              <div className="compare-legend" aria-label="Group legend">
                <span><i style={{ background: GROUP_COLORS.a }} />Group A</span>
                <span><i style={{ background: GROUP_COLORS.b }} />Group B</span>
              </div>
            </div>
            <div className="compare-step-controls">
              <button type="button" onClick={() => selectStep(0)}>Start</button>
              <button type="button" onClick={() => selectStep(currentStep - 1)} disabled={currentStep <= 0}>− Step</button>
              <input
                type="range"
                min={0}
                max={comparison.maxStep}
                step={1}
                value={currentStep}
                aria-label="Selected action index"
                onChange={(event) => selectStep(Number(event.target.value))}
              />
              <button type="button" onClick={() => selectStep(currentStep + 1)} disabled={currentStep >= comparison.maxStep}>Step +</button>
              <span className="compare-step-readout">
                Action index <strong>{currentStep}</strong>
                {currentStep === 0 ? ' · starting article' : ` · ${stepSupport?.presentA ?? 0} A / ${stepSupport?.presentB ?? 0} B present`}
              </span>
            </div>
            <p className="compare-field-hint">
              Action index 0 is the starting article and contains no navigation action. The step range
              ends at the last action with data. Click a chart or use the slider to inspect a step.
            </p>
            <div className="compare-chart-grid">
              {metrics.map((key) => {
                const definition = COMPARE_METRIC_BY_KEY[key]
                const series = comparison.series[key]
                return (
                  <CompareLineChart
                    key={key}
                    definition={definition}
                    pointsA={series.a}
                    pointsB={series.b}
                    maxStep={comparison.maxStep}
                    aggregation={aggregation}
                    minSupport={minSupport}
                    selectedStep={currentStep}
                    highlightedGroup={highlightedGroup}
                    onSelectStep={selectStep}
                  />
                )
              })}
            </div>
            <CompareSupportChart
              support={comparison.support}
              maxStep={comparison.maxStep}
              minSupport={minSupport}
              selectedStep={currentStep}
              highlightedGroup={highlightedGroup}
              onSelectStep={selectStep}
            />
            <div className="compare-step-inspector" aria-label={`Values at action index ${currentStep}`}>
              <div className="compare-step-inspector-heading">
                <h3>Action index {currentStep}{currentStep === 0 ? ' · starting article' : ''}</h3>
                <span className="compare-field-hint">Metric-specific contributing counts</span>
              </div>
              <div className="metric-table-scroll">
                <table className="metric-table compare-step-table">
                  <thead>
                    <tr>
                      <th scope="col">Measure</th>
                      <th scope="col">Group A</th>
                      <th scope="col">Group B</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row">Sessions present at step</th>
                      <td>{stepSupport?.presentA.toLocaleString() ?? '—'}</td>
                      <td>{stepSupport?.presentB.toLocaleString() ?? '—'}</td>
                    </tr>
                    <tr>
                      <th scope="row">Forward/revisit decisions</th>
                      <td>{stepSupport?.decisionsA.toLocaleString() ?? '—'}</td>
                      <td>{stepSupport?.decisionsB.toLocaleString() ?? '—'}</td>
                    </tr>
                    <tr>
                      <th scope="row">Decisions with known distance change</th>
                      <td>{stepSupport?.observedKnownA.toLocaleString() ?? '—'}</td>
                      <td>{stepSupport?.observedKnownB.toLocaleString() ?? '—'}</td>
                    </tr>
                    <tr>
                      <th scope="row">Decisions with opportunity data</th>
                      <td>{stepSupport?.opportunityKnownA.toLocaleString() ?? '—'}</td>
                      <td>{stepSupport?.opportunityKnownB.toLocaleString() ?? '—'}</td>
                    </tr>
                    {metrics.map((key) => {
                      const definition = COMPARE_METRIC_BY_KEY[key]
                      const pointA = comparison.series[key].a[currentStep]
                      const pointB = comparison.series[key].b[currentStep]
                      return (
                        <tr key={key}>
                          <th scope="row">{definition.shortLabel}</th>
                          <td>
                            {formatChartValue(definition, pointValue(pointA, key, aggregation))}
                            <small className="compare-cell-support"> n={pointA?.count.toLocaleString() ?? 0}</small>
                          </td>
                          <td>
                            {formatChartValue(definition, pointValue(pointB, key, aggregation))}
                            <small className="compare-cell-support"> n={pointB?.count.toLocaleString() ?? 0}</small>
                          </td>
                        </tr>
                      )
                    })}
                    <tr>
                      <th scope="row">Available progress share</th>
                      <td>
                        {formatChartValue(COMPARE_METRIC_BY_KEY.availableProgressShare, opportunityPoint?.availableA ?? null)}
                        <small className="compare-cell-support"> n={opportunityPoint?.countA.toLocaleString() ?? 0}</small>
                      </td>
                      <td>
                        {formatChartValue(COMPARE_METRIC_BY_KEY.availableProgressShare, opportunityPoint?.availableB ?? null)}
                        <small className="compare-cell-support"> n={opportunityPoint?.countB.toLocaleString() ?? 0}</small>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
            <p className="footnote">
              Points with fewer than {minSupport.toLocaleString()} contributing sessions are omitted and
              lines break rather than connect unsupported observations. Missing distances are excluded,
              not zero-filled. Finished sessions necessarily reach zero remaining distance at their final
              action; that drop is an outcome, not a discovery. Later steps may describe a different subset
              of sessions.
            </p>
          </section>

          <section className="panel compare-opportunity" aria-labelledby="compare-opportunity-title">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Opportunity versus choice</p>
                <h2 id="compare-opportunity-title">Did players choose progress-making links more often than available?</h2>
              </div>
              <span className="badge">Compatible decisions only</span>
            </div>
            <CompareOpportunityChart
              points={comparison.opportunityChoice}
              maxStep={comparison.maxStep}
              minSupport={minSupport}
              selectedStep={currentStep}
              highlightedGroup={highlightedGroup}
              onSelectStep={selectStep}
            />
            <p className="footnote">
              Available opportunities are the share of outgoing hyperlinks at the decision article whose
              shortest-path distance to the target is smaller than that article&apos;s remaining distance.
              Observed choices are the share of actual forward/revisit clicks that reduce the remaining
              distance. Both are calculated only for decisions where the distance before and after the
              click is known and the decision article has outgoing links with known distances. Unreachable
              neighbours remain in the denominator but never count as progress. The comparison does not
              assume that players knew shortest-path distances or that all links were equally visible.
            </p>
          </section>

          <section className="panel compare-pairs" aria-labelledby="compare-pairs-title">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Task summaries</p>
                <h2 id="compare-pairs-title">Start–target pairs in the comparison</h2>
              </div>
              <div className="compare-pair-controls">
                <label className="compare-inline-field">
                  <span>Min support per group</span>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={pairMinSupport}
                    onChange={(event) => {
                      const next = Number(event.target.value)
                      if (Number.isFinite(next)) {
                        setPairMinSupport(Math.max(1, Math.min(500, Math.round(next))))
                      }
                    }}
                  />
                </label>
                <label className="compare-toggle">
                  <input
                    type="checkbox"
                    checked={pairRequireBoth}
                    onChange={(event) => setPairRequireBoth(event.target.checked)}
                  />
                  <span>Require both groups</span>
                </label>
              </div>
            </div>
            {pairRows.length === 0 ? (
              <p className="empty-state">
                No start–target pair meets the current support requirement. Lower the minimum support
                or relax the shared filters.
              </p>
            ) : (
              <div className="metric-table-scroll">
                <table className="metric-table compare-pair-table">
                  <thead>
                    <tr>
                      <th scope="col">Start → target</th>
                      <th scope="col">Distance</th>
                      <th scope="col">A n</th>
                      <th scope="col">B n</th>
                      <th scope="col">A completion</th>
                      <th scope="col">B completion</th>
                      <th scope="col">A progress</th>
                      <th scope="col">B progress</th>
                      <th scope="col"><span className="visually-hidden">Open</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {pairRows.map((row) => (
                      <tr key={row.key}>
                        <th scope="row">
                          {articleLabel(options, row.start)} → {articleLabel(options, row.target)}
                        </th>
                        <td>{row.initialDistance ?? '—'}</td>
                        <td>{row.aCount.toLocaleString()}</td>
                        <td>{row.bCount.toLocaleString()}</td>
                        <td>{formatPercent(row.aCompletion)}</td>
                        <td>{formatPercent(row.bCompletion)}</td>
                        <td>{formatPercent(row.aProgress)}</td>
                        <td>{formatPercent(row.bProgress)}</td>
                        <td>
                          <button
                            type="button"
                            className="link-button"
                            onClick={() => onOpenPairInExplore(row.start, row.target)}
                          >
                            Explore
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="footnote">
              Pairs are sorted by combined support only, not by an unexplained interestingness score.
              Completion and progress differences are descriptive; they are not causal effects and may
              partly follow from the group definitions. Progress is the mean session-level share of
              progress-making forward clicks. Use Explore to inspect the concrete routes and alternatives.
            </p>
          </section>
        </div>
      </div>
    </div>
  )
}
