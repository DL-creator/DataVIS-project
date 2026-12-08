import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { PatternsDetailsPanel } from '../components/PatternsDetailsPanel'
import { PatternsFocusedView } from '../components/PatternsFocusedView'
import {
  MATRIX_OUTER_HEIGHT,
  MATRIX_OUTER_WIDTH,
  PatternsScatterMatrix,
} from '../components/PatternsScatterMatrix'
import {
  buildSessionAttributeData,
  computeAttributeDomain,
  createAttributeAxis,
  DEFAULT_PATTERN_ATTRIBUTES,
  filterRecordsByIds,
  filterRecordsByOutcome,
  MAX_PATTERN_ATTRIBUTES,
  MIN_PATTERN_ATTRIBUTES,
  SESSION_ATTRIBUTES,
  SESSION_ATTRIBUTE_BY_KEY,
} from '../lib/sessionAttributes'
import type {
  AttributeAxis,
  AttributeDomain,
  PatternColorScale,
  PatternDensityMode,
  PatternRepresentation,
  SessionAttributeData,
  SessionAttributeKey,
  SessionOutcomeFilter,
} from '../lib/sessionAttributes'
import type { ArticleOption, CompareSelectionTransfer, SessionRecord } from '../types'

interface PatternsPageProps {
  options: ArticleOption[]
  records: SessionRecord[]
  articleOutDegree: Array<number | null>
  articleOutLinks: Array<string[] | null>
  articleTextWordCount: Array<number | null>
  onSendSessionToExplore: (record: SessionRecord) => void
  onSendSessionToCompare: (sessionId: string) => void
  onTransferSelectionToCompare: (transfer: CompareSelectionTransfer) => void
}

// The 14 primary attributes for the Patterns page, organized into four categories.
// These replace the previous 21-attribute selector while preserving underlying computations
// in Compare, Explore and session details where relevant.
export const PRIMARY_PATTERN_ATTRIBUTE_KEYS: SessionAttributeKey[] = [
  // Navigation behaviour
  'actions',
  'uniqueArticles',
  'duration',
  'backRate',
  'revisitRate',
  // Task difficulty and efficiency
  'initialDistance',
  'excessSteps',
  // Network and article characteristics
  'startOutDegree',
  'firstClickOutDegreeChange',
  'firstClickHubQuality',
  'meanVisitedOutDegree',
  'meanVisitedWordCount',
  // Navigation progress
  'firstClickProgress',
  'progressMakingClickShare',
]
const CATEGORY_LABELS: Record<SessionAttributeKey, string> = {
  'actions': 'Navigation behaviour',
  'uniqueArticles': 'Navigation behaviour',
  'duration': 'Navigation behaviour',
  'backRate': 'Navigation behaviour',
  'revisitRate': 'Navigation behaviour',
  'initialDistance': 'Task difficulty and efficiency',
  'excessSteps': 'Task difficulty and efficiency',
  'startOutDegree': 'Network and article characteristics',
  'firstClickOutDegreeChange': 'Network and article characteristics',
  'firstClickHubQuality': 'Network and article characteristics',
  'meanVisitedOutDegree': 'Network and article characteristics',
  'meanVisitedWordCount': 'Network and article characteristics',
  'firstClickProgress': 'Navigation progress',
  'progressMakingClickShare': 'Navigation progress',
}
// Overview resolution controls the SPLOM bin count (default: 20).
// Focused resolution controls the focused scatterplot bin count (default: 48).
// They are independent settings; changing one does not affect the other.
const DEFAULT_BIN_COUNT = 48
const DEFAULT_OVERVIEW_BIN_COUNT = 20
const SPLIT_GAP = 12
const SPLIT_TITLE_HEIGHT = 26

function selectionIndexes(source: SessionAttributeData | null, ids: ReadonlySet<string>): number[] {
  const result: number[] = []
  if (!source) {
    return result
  }
  for (const id of ids) {
    const index = source.indexById.get(id)
    if (index !== undefined) {
      result.push(index)
    }
  }
  return result
}

// An empty field means "no bound", not 0.
function parseBound(value: string): number | null {
  if (value.trim() === '') {
    return null
  }
  const next = Number(value)
  return Number.isFinite(next) ? Math.max(0, Math.round(next)) : null
}

export function PatternsPage({ options, records, articleOutDegree, articleOutLinks, articleTextWordCount, onSendSessionToExplore, onSendSessionToCompare, onTransferSelectionToCompare }: PatternsPageProps) {
  // 'split' shows finished and unfinished sessions side by side; the other values show one matrix.
  const [outcomeView, setOutcomeView] = useState<'split' | SessionOutcomeFilter>('split')
  const splitView = outcomeView === 'split'
  const outcome: SessionOutcomeFilter = splitView ? 'all' : outcomeView
  const [attributes, setAttributes] = useState<SessionAttributeKey[]>(DEFAULT_PATTERN_ATTRIBUTES)
  const [focusedPair, setFocusedPair] = useState<{ x: SessionAttributeKey; y: SessionAttributeKey; display: 'standard' | 'binned' | 'histogram' } | null>(null)
  const [focusedOutcome, setFocusedOutcome] = useState<'finished' | 'unfinished' | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set<string>())
  const [filterToSelection, setFilterToSelection] = useState(false)
  const [display, setDisplay] = useState<'binned'>('binned')
  const [colorScale, setColorScale] = useState<PatternColorScale>('log')
  const [densityMode, setDensityMode] = useState<PatternDensityMode>('count')
  const [binCount, setBinCount] = useState(DEFAULT_BIN_COUNT)
  const [overviewBinCount, setOverviewBinCount] = useState(DEFAULT_OVERVIEW_BIN_COUNT)
  const [fullRange, setFullRange] = useState(false)
  const [controlsOpen, setControlsOpen] = useState(true)
  const [attributesOpen, setAttributesOpen] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [maximized, setMaximized] = useState(false)
  const [distanceMin, setDistanceMin] = useState<number | null>(null)
  const [distanceMax, setDistanceMax] = useState<number | null>(null)
  const [startArticle, setStartArticle] = useState<number | null>(null)
  const [targetArticle, setTargetArticle] = useState<number | null>(null)
  const [matrixMax, setMatrixMax] = useState(0)
  const [unfinishedMatrixMax, setUnfinishedMatrixMax] = useState(0)
  const matrixAreaRef = useRef<HTMLDivElement | null>(null)
  const [matrixViewport, setMatrixViewport] = useState({ width: 960, height: 720 })

  const outcomeRecords = useMemo(
    () => filterRecordsByOutcome(records, outcome),
    [outcome, records],
  )
  const scopedRecords = useMemo(
    () => (filterToSelection
      ? filterRecordsByIds(outcomeRecords, selectedIds)
      : outcomeRecords),
    [filterToSelection, outcomeRecords, selectedIds],
  )

  const filteredRecords = useMemo(() => {
    let result = scopedRecords
    if (distanceMin !== null || distanceMax !== null) {
      const low = distanceMin ?? -Infinity
      const high = distanceMax ?? Infinity
      result = result.filter(
        (record) => record.initialDistance !== null
          && record.initialDistance >= low
          && record.initialDistance <= high,
      )
    }
    if (startArticle !== null) {
      result = result.filter((record) => record.start === startArticle)
    }
    if (targetArticle !== null) {
      result = result.filter((record) => record.target === targetArticle)
    }
    return result
  }, [scopedRecords, distanceMin, distanceMax, startArticle, targetArticle])

  const attrContext = useMemo(() => ({ articleOutDegree, articleOutLinks, articleTextWordCount }), [articleOutDegree, articleOutLinks, articleTextWordCount])
  const data = useMemo(() => buildSessionAttributeData(filteredRecords, attrContext), [filteredRecords, attrContext])
  const allData = useMemo(() => buildSessionAttributeData(records, attrContext), [records, attrContext])
  // Split mode: the same filters, divided by outcome. Axes and domains stay shared (see `axes`).
  const finishedData = useMemo(
    () => (splitView
      ? buildSessionAttributeData(filterRecordsByOutcome(filteredRecords, 'finished'), attrContext)
      : null),
    [splitView, filteredRecords, attrContext],
  )
  const unfinishedData = useMemo(
    () => (splitView
      ? buildSessionAttributeData(filterRecordsByOutcome(filteredRecords, 'unfinished'), attrContext)
      : null),
    [splitView, filteredRecords, attrContext],
  )

  const recordsById = useMemo(
    () => new Map(records.map((record) => [record.id, record])),
    [records],
  )

  const domains = useMemo(() => {
    const result = {} as Record<SessionAttributeKey, AttributeDomain>
    for (const key of attributes) {
      result[key] = computeAttributeDomain(allData.columns[key], { fullRange })
    }
    return result
  }, [allData, attributes, fullRange])

  const axes = useMemo(() => {
    const result = {} as Record<SessionAttributeKey, AttributeAxis>
    for (const key of attributes) {
      result[key] = createAttributeAxis(data.columns[key], domains[key], overviewBinCount)
    }
    return result
  }, [attributes, overviewBinCount, data, domains])

  const selectedIndexes = useMemo(() => selectionIndexes(data, selectedIds), [data, selectedIds])
  const finishedIndexes = useMemo(() => selectionIndexes(finishedData, selectedIds), [finishedData, selectedIds])
  const unfinishedIndexes = useMemo(() => selectionIndexes(unfinishedData, selectedIds), [unfinishedData, selectedIds])

  const selectedIdList = useMemo(() => [...selectedIds], [selectedIds])

  const effectiveFocusedPair = focusedPair
  const focusRequiresFinished = effectiveFocusedPair
    ? SESSION_ATTRIBUTE_BY_KEY[effectiveFocusedPair.x].requiresFinished
      || SESSION_ATTRIBUTE_BY_KEY[effectiveFocusedPair.y].requiresFinished
    : false

  useEffect(() => {
    const element = matrixAreaRef.current
    if (!element) {
      return
    }
    const update = () => setMatrixViewport({
      width: element.clientWidth,
      height: element.clientHeight,
    })
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    window.addEventListener('resize', update)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [effectiveFocusedPair, controlsOpen, attributesOpen, advancedOpen, detailsOpen, maximized, splitView])

  const matrixSize = useMemo(() => {
    const count = Math.max(1, attributes.length)
    const isFocused = !!focusedPair
    const effectiveFocusedOutcome = focusedOutcome ?? (splitView ? 'all' : outcomeView)
    const panelCount = isFocused ? 1 : (splitView ? 2 : 1)
    const outcomeDataKey = effectiveFocusedOutcome === 'finished' ? 'finished' : effectiveFocusedOutcome === 'unfinished' ? 'unfinished' : 'all'
    const hasOutcomeData = effectiveFocusedOutcome !== null && outcomeDataKey === 'finished' ? finishedData !== null : 
                          effectiveFocusedOutcome !== null && outcomeDataKey === 'unfinished' ? unfinishedData !== null : true
    const widthBudget = Math.max(280, (matrixViewport.width - 4 - (panelCount - 1) * SPLIT_GAP) / panelCount)
    const heightBudget = Math.max(280, matrixViewport.height - 4 - (splitView ? SPLIT_TITLE_HEIGHT : 0))
    const cell = Math.floor(Math.max(44, Math.min(
      (widthBudget - MATRIX_OUTER_WIDTH) / count,
      (heightBudget - MATRIX_OUTER_HEIGHT) / count,
    )))
    return {
      width: MATRIX_OUTER_WIDTH + cell * count,
      height: MATRIX_OUTER_HEIGHT + cell * count,
      cell,
    }
  }, [attributes.length, matrixViewport.height, matrixViewport.width, splitView, focusedPair, focusedOutcome, finishedData, unfinishedData])

  const clippedAttributes = attributes.filter((key) => domains[key].clipped)

  const handleSelectPair = useCallback((x: SessionAttributeKey, y: SessionAttributeKey, display: 'standard' | 'binned' | 'histogram', outcome: 'finished' | 'unfinished' | null) => {
    setFocusedPair({ x, y, display })
    setFocusedOutcome(outcome)
    setMaximized(false)
  }, [])

  const handleSelectionChange = useCallback((indexes: number[]) => {
    const ids = new Set<string>()
    for (const index of indexes) {
      const record = data.records[index]
      if (record) {
        ids.add(record.id)
      }
    }
    setSelectedIds(ids)
    if (ids.size > 0) {
      setDetailsOpen(true)
    }
  }, [data.records])

  function toggleAttribute(key: SessionAttributeKey) {
    if (attributes.includes(key)) {
      if (attributes.length <= MIN_PATTERN_ATTRIBUTES) {
        return
      }
      setAttributes((previous) => previous.filter((candidate) => candidate !== key))
      if (focusedPair && (focusedPair.x === key || focusedPair.y === key)) {
        setFocusedPair(null)
      }
      return
    }
    if (attributes.length >= MAX_PATTERN_ATTRIBUTES) {
      return
    }
    setAttributes((previous) => [...previous, key])
  }

  function clearSelection() {
    setSelectedIds(new Set<string>())
    if (filterToSelection) {
      setFilterToSelection(false)
    }
  }

  function resetControls() {
    setOutcomeView('split')
    setAttributes(DEFAULT_PATTERN_ATTRIBUTES)
    setFocusedPair(null)
    setSelectedIds(new Set<string>())
    setFilterToSelection(false)
    setDisplay('binned')
    setColorScale('log')
    setDensityMode('count')
    setBinCount(DEFAULT_BIN_COUNT)
    setFullRange(false)
    setDistanceMin(null)
    setDistanceMax(null)
    setStartArticle(null)
    setTargetArticle(null)
    setAttributesOpen(false)
    setAdvancedOpen(false)
    setDetailsOpen(false)
    setMaximized(false)
  }

  // The legend always sits below the matrices: the upper triangle holds the points plots,
  // so anything drawn there would cover data.
  const sharedMax = splitView ? Math.max(matrixMax, unfinishedMatrixMax) : matrixMax
  const hasFinishedOnlyAttribute = attributes.some((key) => SESSION_ATTRIBUTE_BY_KEY[key].requiresFinished)
  const legendMax = densityMode === 'count'
    ? Math.max(1, Math.round(sharedMax)).toLocaleString()
    : `${(sharedMax * 100).toFixed(sharedMax < 0.1 ? 1 : 0)}%`
  const legendMin = densityMode === 'count' ? '1' : '0%'
  const legendContent = (
    <>
      <span className="patterns-matrix-legend-title">
        {densityMode === 'count' ? 'Sessions per cell' : 'Share of sessions per cell'}
      </span>
      <span className="patterns-matrix-legend-bar">
        <span className="patterns-legend-swatch is-empty">none</span>
        <span>{legendMin}</span>
        <i className="patterns-matrix-gradient" />
        <span>{legendMax}</span>
      </span>
      <span className="patterns-matrix-legend-note">
        {colorScale === 'log' ? 'Logarithmic color scale. ' : ''}
        Diagonal histograms are scaled separately for each attribute. Selected sessions are orange.
        Click a cell to open it.
      </span>
      {splitView ? (
        <span className="patterns-matrix-legend-note">
          Finished and unfinished matrices share the same axes and color scale.
        </span>
      ) : null}
      {hasFinishedOnlyAttribute ? (
        <span className="patterns-matrix-legend-note">
          Some attributes exist only for finished sessions; missing values are left out, not counted as zero.
        </span>
      ) : null}
    </>
  )
  const outcomeLabel = outcome === 'all' ? 'All sessions' : outcome === 'finished' ? 'Finished' : 'Unfinished'
  const selectedMissingByAttribute = attributes
    .map((key) => {
      const definition = SESSION_ATTRIBUTE_BY_KEY[key]
      let missing = 0
      for (const id of selectedIds) {
        const record = recordsById.get(id)
        if (record && definition.getValue(record) === null) {
          missing += 1
        }
      }
      return { key, missing, shortLabel: definition.shortLabel }
    })
    .filter((entry) => entry.missing > 0)

  function transferSelection(target: 'a' | 'b' | 'complement') {
    const scope = filterToSelection ? 'filtered Patterns selection' : 'Patterns selection'
    onTransferSelectionToCompare({
      target,
      sessionIds: selectedIdList,
      label: `${scope} · ${outcomeLabel.toLowerCase()} · ${selectedIdList.length.toLocaleString()} sessions`,
    })
  }

  function renderMatrix(
    title: string | null,
    matrixData: SessionAttributeData,
    indexes: readonly number[],
    onScale: (max: number) => void,
    matrixOutcome: 'finished' | 'unfinished' | null,
  ) {
    const stage = (
      <div
        className="patterns-matrix-stage"
        style={{ width: matrixSize.width, height: matrixSize.height }}
      >
        <PatternsScatterMatrix
          data={matrixData}
          attributes={attributes}
          axes={axes}
          selectedIndexes={indexes}
          focusedPair={effectiveFocusedPair}
          densityMode={densityMode}
          colorScale={colorScale}
          size={matrixSize}
          onSelectPair={handleSelectPair}
          outcome={matrixOutcome}
          onScaleChange={onScale}
          sharedMax={splitView ? sharedMax : undefined}
        />
      </div>
    )
    if (title === null) {
      return stage
    }
    return (
      <div className="patterns-matrix-column" key={title}>
        <h3 className="patterns-matrix-title">
          {title}
          <span>{matrixData.records.length.toLocaleString()} sessions</span>
        </h3>
        {stage}
      </div>
    )
  }

  return (
    <div className="page-layout patterns-page">
      {!controlsOpen ? (
        <section className="explore-summary-strip patterns-summary-strip" aria-label="Patterns filters summary">
          <span className="explore-summary-task">Patterns</span>
          <span>{outcomeLabel}</span>
          <span>{filteredRecords.length.toLocaleString()} of {records.length.toLocaleString()} sessions</span>
          <span>{attributes.length} attributes</span>
          {selectedIds.size > 0 ? <span className="filter-note is-warn">{selectedIds.size.toLocaleString()} selected</span> : null}
          {filterToSelection ? <span className="filter-note is-warn">Filtered to selection</span> : null}
          <button type="button" className="text-button" onClick={() => setControlsOpen(true)}>Edit filters</button>
          <button type="button" className="text-button" onClick={() => setDetailsOpen((value) => !value)}>
            {detailsOpen ? 'Hide details' : 'Details'}
          </button>
        </section>
      ) : (
        <section className="patterns-controls" aria-label="Patterns filters">
          <div className="patterns-controls-row">
            <label className="patterns-select">
              <span>Outcome</span>
              <select
                value={outcomeView}
                onChange={(event) => setOutcomeView(event.target.value as 'split' | SessionOutcomeFilter)}
              >
                <option value="split">Finished vs unfinished</option>
                <option value="all">All sessions</option>
                <option value="finished">Finished</option>
                <option value="unfinished">Unfinished</option>
              </select>
            </label>
            <div className="patterns-select" role="group" aria-label="Initial distance">
              <span>Initial distance (links)</span>
              <div className="patterns-range">
                <input
                  type="number"
                  min={0}
                  step={1}
                  placeholder="min"
                  aria-label="Minimum initial distance"
                  value={distanceMin ?? ''}
                  onChange={(event) => setDistanceMin(parseBound(event.target.value))}
                />
                <span aria-hidden="true">to</span>
                <input
                  type="number"
                  min={0}
                  step={1}
                  placeholder="max"
                  aria-label="Maximum initial distance"
                  value={distanceMax ?? ''}
                  onChange={(event) => setDistanceMax(parseBound(event.target.value))}
                />
              </div>
            </div>
            <label className="patterns-select patterns-select-article">
              <span>Start article</span>
              <select
                value={startArticle ?? ''}
                onChange={(event) => setStartArticle(event.target.value === '' ? null : Number(event.target.value))}
              >
                <option value="">Any start</option>
                {options.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </select>
            </label>
            <label className="patterns-select patterns-select-article">
              <span>Target article</span>
              <select
                value={targetArticle ?? ''}
                onChange={(event) => setTargetArticle(event.target.value === '' ? null : Number(event.target.value))}
              >
                <option value="">Any target</option>
                {options.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </select>
            </label>
            <div className="patterns-controls-actions">
              <span className="pattern-scope">
                <strong>{filteredRecords.length.toLocaleString()}</strong>
                {filteredRecords.length === records.length ? '' : ` of ${records.length.toLocaleString()}`}
                {' '}sessions
              </span>
              <button type="button" className="secondary-button" aria-expanded={attributesOpen} onClick={() => { setAttributesOpen((value) => !value); setAdvancedOpen(false) }}>
                Attributes ({attributes.length})
              </button>
              <button type="button" className="secondary-button" aria-expanded={advancedOpen} onClick={() => { setAdvancedOpen((value) => !value); setAttributesOpen(false) }}>
                Settings
              </button>
              <button type="button" className="secondary-button" aria-expanded={detailsOpen} onClick={() => setDetailsOpen((value) => !value)}>
                Details
              </button>
              <button type="button" className="text-button" onClick={resetControls}>Reset</button>
              <button type="button" className="text-button" onClick={() => setControlsOpen(false)}>Hide filters</button>
            </div>
          </div>
          {selectedIds.size > 0 || filterToSelection || selectedMissingByAttribute.length > 0 ? (
            <p className="patterns-selection-note">
              {selectedIds.size > 0 ? <span className="filter-note is-warn">{selectedIds.size.toLocaleString()} selected</span> : null}
              {filterToSelection ? <span className="filter-note is-warn">Filtered to selection</span> : null}
              {selectedMissingByAttribute.length > 0 ? (
                <span className="pattern-missing-note">
                  Missing in some plots: {selectedMissingByAttribute.map((entry) => `${entry.shortLabel} (${entry.missing.toLocaleString()})`).join(', ')}
                </span>
              ) : null}
            </p>
          ) : null}
          {attributesOpen ? (
            <section className="panel patterns-attributes" aria-label="Attribute selection">
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">Attribute selection</p>
                  <h2>Choose 2–6 navigation attributes</h2>
                </div>
                <span className="footnote">* Only defined for finished sessions</span>
              </div>
              <div className="pattern-attribute-grid">
                {PRIMARY_PATTERN_ATTRIBUTE_KEYS.map((key, index) => {
                  const definition = SESSION_ATTRIBUTE_BY_KEY[key]
                  const checked = attributes.includes(key)
                  const disabled = checked
                    ? attributes.length <= MIN_PATTERN_ATTRIBUTES
                    : attributes.length >= MAX_PATTERN_ATTRIBUTES
                  if (!definition) {
                    return null
                  }
                  const category = CATEGORY_LABELS[key]
                  const prevKey = PRIMARY_PATTERN_ATTRIBUTE_KEYS[index - 1]
                  const nextKey = PRIMARY_PATTERN_ATTRIBUTE_KEYS[index + 1]
                  const categoryChange = index === 0 || CATEGORY_LABELS[prevKey] !== category
                  if (categoryChange) {
                    return (
                      <div key={`category-${key}`} className="pattern-attribute-category">
                        <span className="pattern-attribute-category-label">{category}</span>
                      </div>
                    )
                  }
                  return (
                    <label
                      key={key}
                      className={`pattern-attribute-option${checked ? ' is-checked' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={disabled}
                        onChange={() => toggleAttribute(key)}
                      />
                      <span className="pattern-attribute-name">
                        {definition.label}{definition.requiresFinished ? ' *' : ''}
                      </span>
                      <small>{definition.description}</small>
                    </label>
                  )
                })}
              </div>
            </section>
          ) : null}

          {advancedOpen ? (
            <section className="panel patterns-advanced" aria-label="Visualization settings">
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">Settings</p>
                  <h2>Binning and color</h2>
                </div>
                <button type="button" className="text-button" onClick={() => setAdvancedOpen(false)}>
                  Close
                </button>
              </div>
              <div className="patterns-advanced-grid">
                <label className="patterns-select">
                  <span>Color scale</span>
                  <select
                    value={colorScale}
                    onChange={(event) => setColorScale(event.target.value as PatternColorScale)}
                  >
                    <option value="log">Logarithmic</option>
                    <option value="linear">Linear</option>
                  </select>
                </label>
                <label className="patterns-select">
                  <span>Color value</span>
                  <select
                    value={densityMode}
                    onChange={(event) => setDensityMode(event.target.value as PatternDensityMode)}
                  >
                    <option value="count">Session count</option>
                    <option value="proportion">Share of plotted sessions</option>
                  </select>
                </label>
                <label className="patterns-select">
                  <span>Overview resolution</span>
                  <input
                    type="number"
                    min={6}
                    max={48}
                    value={overviewBinCount}
                    onChange={(event) => {
                      const next = Number(event.target.value)
                      if (Number.isFinite(next)) {
                        setOverviewBinCount(Math.max(6, Math.min(48, Math.round(next))))
                      }
                    }}
                  />
                </label>
                <label className="patterns-select">
                  <span>Bin resolution</span>
                  <input
                    type="number"
                    min={6}
                    max={48}
                    value={binCount}
                    onChange={(event) => {
                      const next = Number(event.target.value)
                      if (Number.isFinite(next)) {
                        setBinCount(Math.max(6, Math.min(48, Math.round(next))))
                      }
                    }}
                  />
                </label>
                <label className="pattern-toggle">
                  <input
                    type="checkbox"
                    checked={fullRange}
                    onChange={(event) => setFullRange(event.target.checked)}
                  />
                  <span>Use full axis ranges (no 98th percentile cap)</span>
                </label>
              </div>
              <p className="footnote">
                Color encodes {densityMode === 'count' ? 'session count per bin' : 'share of sessions plotted in that pairwise view'}.
                Log color scaling is independent from axis scaling. Domains are computed over all sessions for stable comparison.
                {clippedAttributes.length > 0
                  ? ` Capped axes: ${clippedAttributes.map((key) => {
                    const domain = domains[key]
                    return `${SESSION_ATTRIBUTE_BY_KEY[key].shortLabel} (>${domain.max.toLocaleString()}: ${domain.clippedHigh.toLocaleString()})`
                  }).join(', ')}. Capped values remain in the top bin and can be inspected with full range.`
                  : ' Axes use full observed ranges.'}
              </p>
            </section>
          ) : null}
        </section>
      )}

      <div className={`patterns-main${effectiveFocusedPair ? ' has-focus' : ''}${maximized ? ' is-maximized' : ''}`}>
        <section className="panel patterns-matrix-panel" aria-label="Scatterplot matrix">
          <div
            ref={matrixAreaRef}
            className={`patterns-matrix-area${splitView ? ' is-split' : ''}`}
          >
  {focusedPair ? (
    // Show only the focused outcome's SPLOM, expanded to fill left panel
    renderMatrix(focusedOutcome === 'finished' ? 'Finished' : 'Unfinished',
      focusedOutcome === 'finished' ? finishedData : unfinishedData,
      focusedOutcome === 'finished' ? finishedIndexes : unfinishedIndexes,
      setMatrixMax,
      focusedOutcome)
  ) : splitView && finishedData && unfinishedData ? (
    <>
      {renderMatrix('Finished', finishedData, finishedIndexes, setMatrixMax, 'finished')}
      {renderMatrix('Unfinished', unfinishedData, unfinishedIndexes, setUnfinishedMatrixMax, 'unfinished')}
    </>
  ) : renderMatrix(null, data, selectedIndexes, setMatrixMax, outcome === 'all' ? null : outcome)}
          </div>
          <div className="patterns-matrix-legend" aria-label="Matrix color legend">
            {legendContent}
          </div>
        </section>

        {focusedPair ? (
          <section className="panel patterns-focus-panel" aria-label="Focused relationship">
            <div className="panel-heading">
              <div>
                <h2>
                  {SESSION_ATTRIBUTE_BY_KEY[effectiveFocusedPair.y].label}
                  {' × '}
                  {SESSION_ATTRIBUTE_BY_KEY[effectiveFocusedPair.x].label}
                </h2>
              </div>
              <div className="heading-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => setMaximized((value) => !value)}
                >
                  {maximized ? 'Restore split' : 'Maximize'}
                </button>
                <button type="button" className="text-button" onClick={() => setFocusedPair(null)}>
                  Close
                </button>
              </div>
            </div>
            {focusRequiresFinished && focusedOutcome !== 'finished' ? (
              <p className="footnote pattern-focus-warning">
                One attribute is only defined for finished sessions. Switch the outcome filter or
                choose another attribute to compare groups fairly.
              </p>
            ) : null}
            <PatternsFocusedView
              data={focusedOutcome === 'finished' ? finishedData : focusedOutcome === 'unfinished' ? unfinishedData : data}
              xKey={effectiveFocusedPair.x}
              yKey={effectiveFocusedPair.y}
              baseXAxis={axes[effectiveFocusedPair.x]}
              baseYAxis={axes[effectiveFocusedPair.y]}
              selectedIndexes={focusedOutcome === 'finished' ? finishedIndexes : focusedOutcome === 'unfinished' ? unfinishedIndexes : selectedIndexes}
              display={display}
              densityMode={densityMode}
              colorScale={colorScale}
              binCount={binCount}
              onDisplayChange={setDisplay}
              onSelectionChange={handleSelectionChange}
              outcome={focusedOutcome}
              canSwitchOutcome={focusedOutcome !== null}
            />
          </section>
        ) : null}

        {detailsOpen ? (
          <PatternsDetailsPanel
            recordsById={recordsById}
            selectedIds={selectedIdList}
            attributes={attributes}
            options={options}
            isFilteredToSelection={filterToSelection}
            onClose={() => setDetailsOpen(false)}
            onClearSelection={clearSelection}
            onFilterToSelection={() => setFilterToSelection(true)}
            onOpenInExplore={onSendSessionToExplore}
            onSendSelectionToCompare={transferSelection}
          />
        ) : null}
      </div>
    </div>
  )
}