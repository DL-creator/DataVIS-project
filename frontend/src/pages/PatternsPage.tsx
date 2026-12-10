import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FilterChip, FilterToolbar } from '../components/FilterToolbar'
import { PatternsDetailsPanel } from '../components/PatternsDetailsPanel'
import { PatternsFocusedView } from '../components/PatternsFocusedView'
import { MATRIX_OUTER_HEIGHT, MATRIX_OUTER_WIDTH, PatternsScatterMatrix } from '../components/PatternsScatterMatrix'
import {
  buildSessionAttributeData, computeAttributeDomain, createAttributeAxis, DEFAULT_PATTERN_ATTRIBUTES, filterRecordsByIds, filterRecordsByOutcome,
  MAX_PATTERN_ATTRIBUTES, MIN_PATTERN_ATTRIBUTES, SESSION_ATTRIBUTE_BY_KEY,
} from '../lib/sessionAttributes'
import { savePatternsState, loadPatternsState } from '../lib/pageState'
import { PATTERN_DENSITY_COLOR } from '../lib/visualEncoding'
import type { AttributeAxis, AttributeDomain, PatternColorScale, PatternDensityMode, SessionAttributeData, SessionAttributeKey, SessionOutcomeFilter } from '../lib/sessionAttributes'
import { articleLabel } from '../lib/sessionRecords'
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

export const PRIMARY_PATTERN_ATTRIBUTE_KEYS: SessionAttributeKey[] = [
  'actions','uniqueArticles','duration','backRate','revisitRate','initialDistance','excessSteps','startOutDegree','firstClickOutDegreeChange','firstClickHubQuality','meanVisitedOutDegree','meanVisitedWordCount','firstClickProgress','progressMakingClickShare',
]
const CATEGORY_LABELS: Partial<Record<SessionAttributeKey, string>> = {
  actions:'Navigation behaviour', uniqueArticles:'Navigation behaviour', duration:'Navigation behaviour', backRate:'Navigation behaviour', revisitRate:'Navigation behaviour',
  initialDistance:'Task difficulty and efficiency', excessSteps:'Task difficulty and efficiency',
  startOutDegree:'Network and article characteristics', firstClickOutDegreeChange:'Network and article characteristics', firstClickHubQuality:'Network and article characteristics', meanVisitedOutDegree:'Network and article characteristics', meanVisitedWordCount:'Network and article characteristics',
  firstClickProgress:'Navigation progress', progressMakingClickShare:'Navigation progress',
}
const DEFAULT_BIN_COUNT = 48
const DEFAULT_OVERVIEW_BIN_COUNT = 20
const SPLIT_GAP = 8
const SPLIT_TITLE_HEIGHT = 24

function selectionIndexes(source: SessionAttributeData | null, ids: ReadonlySet<string>): number[] {
  const result: number[] = []
  if (!source) return result
  for (const id of ids) { const index = source.indexById.get(id); if (index !== undefined) result.push(index) }
  return result
}
function parseBound(value: string): number | null {
  if (value.trim() === '') return null
  const next = Number(value)
  return Number.isFinite(next) ? Math.max(0, Math.round(next)) : null
}

export function PatternsPage({ options, records, articleOutDegree, articleOutLinks, articleTextWordCount, onSendSessionToExplore, onTransferSelectionToCompare }: PatternsPageProps) {
  const [outcomeView, setOutcomeView] = useState<'split' | SessionOutcomeFilter>('split')
  const splitView = outcomeView === 'split'
  const outcome: SessionOutcomeFilter = splitView ? 'all' : outcomeView
  const [attributes, setAttributes] = useState<SessionAttributeKey[]>(DEFAULT_PATTERN_ATTRIBUTES)
  const [focusedPair, setFocusedPair] = useState<{ x: SessionAttributeKey; y: SessionAttributeKey; display: 'standard' | 'binned' | 'histogram' } | null>(null)
  const [focusedOutcome, setFocusedOutcome] = useState<'finished' | 'unfinished' | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set<string>())
  const [filterToSelection, setFilterToSelection] = useState(false)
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
  const [stateRestored, setStateRestored] = useState(false)

  const outcomeRecords = useMemo(() => filterRecordsByOutcome(records, outcome), [outcome, records])
  const scopedRecords = useMemo(() => (filterToSelection ? filterRecordsByIds(outcomeRecords, selectedIds) : outcomeRecords), [filterToSelection, outcomeRecords, selectedIds])
  const filteredRecords = useMemo(() => {
    let result = scopedRecords
    if (distanceMin !== null || distanceMax !== null) {
      const low = distanceMin ?? -Infinity; const high = distanceMax ?? Infinity
      result = result.filter((record) => record.initialDistance !== null && record.initialDistance >= low && record.initialDistance <= high)
    }
    if (startArticle !== null) result = result.filter((record) => record.start === startArticle)
    if (targetArticle !== null) result = result.filter((record) => record.target === targetArticle)
    return result
  }, [scopedRecords, distanceMin, distanceMax, startArticle, targetArticle])

  const attrContext = useMemo(() => ({ articleOutDegree, articleOutLinks, articleTextWordCount }), [articleOutDegree, articleOutLinks, articleTextWordCount])
  const data = useMemo(() => buildSessionAttributeData(filteredRecords, attrContext), [filteredRecords, attrContext])
  const allData = useMemo(() => buildSessionAttributeData(records, attrContext), [records, attrContext])
  const finishedData = useMemo(() => (splitView ? buildSessionAttributeData(filterRecordsByOutcome(filteredRecords, 'finished'), attrContext) : null), [splitView, filteredRecords, attrContext])
  const unfinishedData = useMemo(() => (splitView ? buildSessionAttributeData(filterRecordsByOutcome(filteredRecords, 'unfinished'), attrContext) : null), [splitView, filteredRecords, attrContext])
  const recordsById = useMemo(() => new Map(records.map((record) => [record.id, record])), [records])

  const domains = useMemo(() => {
    const result = {} as Record<SessionAttributeKey, AttributeDomain>
    for (const key of attributes) result[key] = computeAttributeDomain(allData.columns[key], { fullRange })
    return result
  }, [allData, attributes, fullRange])
  const fullDomains = useMemo(() => {
    const result = {} as Record<SessionAttributeKey, AttributeDomain>
    for (const key of attributes) result[key] = computeAttributeDomain(allData.columns[key], { fullRange: true })
    return result
  }, [allData, attributes])

  const axes = useMemo(() => {
    const result = {} as Record<SessionAttributeKey, AttributeAxis>
    for (const key of attributes) result[key] = createAttributeAxis(data.columns[key], domains[key], overviewBinCount)
    return result
  }, [attributes, overviewBinCount, data, domains])
  const fullAxes = useMemo(() => {
    const result = {} as Record<SessionAttributeKey, AttributeAxis>
    for (const key of attributes) result[key] = createAttributeAxis(data.columns[key], fullDomains[key], overviewBinCount)
    return result
  }, [attributes, overviewBinCount, data, fullDomains])

  const selectedIndexes = useMemo(() => selectionIndexes(data, selectedIds), [data, selectedIds])
  const finishedIndexes = useMemo(() => selectionIndexes(finishedData, selectedIds), [finishedData, selectedIds])
  const unfinishedIndexes = useMemo(() => selectionIndexes(unfinishedData, selectedIds), [unfinishedData, selectedIds])
  const focusedData = focusedOutcome === 'finished' ? (finishedData ?? data) : focusedOutcome === 'unfinished' ? (unfinishedData ?? data) : data
  const focusedSelectedIndexes = focusedOutcome === 'finished' && finishedData ? finishedIndexes : focusedOutcome === 'unfinished' && unfinishedData ? unfinishedIndexes : selectedIndexes
  const selectedIdList = useMemo(() => [...selectedIds], [selectedIds])
  const effectiveFocusedPair = focusedPair
  const focusRequiresFinished = effectiveFocusedPair ? (SESSION_ATTRIBUTE_BY_KEY[effectiveFocusedPair.x].requiresFinished || SESSION_ATTRIBUTE_BY_KEY[effectiveFocusedPair.y].requiresFinished) : false

  useEffect(() => {
    const element = matrixAreaRef.current
    if (!element) return
    const update = () => setMatrixViewport({ width: element.clientWidth, height: element.clientHeight })
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    window.addEventListener('resize', update)
    return () => { observer.disconnect(); window.removeEventListener('resize', update) }
  }, [effectiveFocusedPair, controlsOpen, attributesOpen, advancedOpen, detailsOpen, maximized, splitView])

  useEffect(() => {
    const storedPatternsState = loadPatternsState()
    if (storedPatternsState) {
      setOutcomeView(storedPatternsState.outcome as 'split' | SessionOutcomeFilter)
      setAttributes(storedPatternsState.attributes)
      setFocusedPair(storedPatternsState.focusedPair)
      setFocusedOutcome(storedPatternsState.focusedOutcome)
      setSelectedIds(new Set(Array.isArray(storedPatternsState.selectedIds) ? storedPatternsState.selectedIds : []))
      setFilterToSelection(storedPatternsState.filterToSelection)
      setColorScale(storedPatternsState.colorScale)
      setDensityMode(storedPatternsState.densityMode)
      setBinCount(storedPatternsState.binCount)
      setOverviewBinCount(storedPatternsState.overviewBinCount)
      setFullRange(storedPatternsState.fullRange)
      setControlsOpen(storedPatternsState.controlsOpen)
      setAttributesOpen(storedPatternsState.attributesOpen)
      setAdvancedOpen(storedPatternsState.advancedOpen)
      setDetailsOpen(storedPatternsState.detailsOpen)
      setMaximized(storedPatternsState.maximized)
      setDistanceMin(storedPatternsState.distanceMin)
      setDistanceMax(storedPatternsState.distanceMax)
      setStartArticle(storedPatternsState.startArticle)
      setTargetArticle(storedPatternsState.targetArticle)
      setMatrixViewport(storedPatternsState.matrixViewport)
    }
    setStateRestored(true)
  }, [])

  useEffect(() => {
    if (!stateRestored) return
    savePatternsState({
      outcome: outcomeView,
      attributes,
      focusedPair,
      focusedOutcome,
      selectedIds: [...selectedIds],
      filterToSelection,
      colorScale,
      densityMode,
      binCount,
      overviewBinCount,
      fullRange,
      controlsOpen,
      attributesOpen,
      advancedOpen,
      detailsOpen,
      maximized,
      distanceMin,
      distanceMax,
      startArticle,
      targetArticle,
      matrixViewport,
    })
  }, [stateRestored, outcomeView, attributes, focusedPair, focusedOutcome, selectedIds, filterToSelection, colorScale, densityMode, binCount, overviewBinCount, fullRange, controlsOpen, attributesOpen, advancedOpen, detailsOpen, maximized, distanceMin, distanceMax, startArticle, targetArticle, matrixViewport])

  const matrixSize = useMemo(() => {
    const count = Math.max(1, attributes.length)
    const panelCount = focusedPair ? 1 : (splitView ? 2 : 1)
    const widthBudget = Math.max(240, (matrixViewport.width - 4 - (panelCount - 1) * SPLIT_GAP) / panelCount)
    const heightBudget = Math.max(220, matrixViewport.height - 4 - (splitView && !focusedPair ? SPLIT_TITLE_HEIGHT : 0))
    const cell = Math.floor(Math.max(36, Math.min((widthBudget - MATRIX_OUTER_WIDTH) / count, (heightBudget - MATRIX_OUTER_HEIGHT) / count)))
    return { width: MATRIX_OUTER_WIDTH + cell * count, height: MATRIX_OUTER_HEIGHT + cell * count, cell }
  }, [attributes.length, matrixViewport.height, matrixViewport.width, splitView, focusedPair])

  const clippedAttributes = attributes.filter((key) => domains[key].clipped)
  const handleSelectPair = useCallback((x: SessionAttributeKey, y: SessionAttributeKey, displayMode: 'standard' | 'binned' | 'histogram', outcomeMode: 'finished' | 'unfinished' | null) => {
    setFocusedPair({ x, y, display: displayMode })
    setFocusedOutcome(outcomeMode)
    setMaximized(false)
  }, [])
  const handleSelectionChange = useCallback((indexes: number[]) => {
    const ids = new Set<string>()
    for (const index of indexes) { const record = focusedData.records[index]; if (record) ids.add(record.id) }
    setSelectedIds(ids)
    if (ids.size > 0) setDetailsOpen(true)
  }, [focusedData.records])

  function toggleAttribute(key: SessionAttributeKey) {
    if (attributes.includes(key)) {
      if (attributes.length <= MIN_PATTERN_ATTRIBUTES) return
      setAttributes((previous) => previous.filter((candidate) => candidate !== key))
      if (focusedPair && (focusedPair.x === key || focusedPair.y === key)) setFocusedPair(null)
      return
    }
    if (attributes.length >= MAX_PATTERN_ATTRIBUTES) return
    setAttributes((previous) => [...previous, key])
  }
  function clearSelection() { setSelectedIds(new Set<string>()); if (filterToSelection) setFilterToSelection(false) }
  function resetControls() {
    setOutcomeView('split'); setAttributes(DEFAULT_PATTERN_ATTRIBUTES); setFocusedPair(null); setSelectedIds(new Set<string>()); setFilterToSelection(false)
    setColorScale('log'); setDensityMode('count'); setBinCount(DEFAULT_BIN_COUNT); setOverviewBinCount(DEFAULT_OVERVIEW_BIN_COUNT); setFullRange(false)
    setDistanceMin(null); setDistanceMax(null); setStartArticle(null); setTargetArticle(null); setAttributesOpen(false); setAdvancedOpen(false); setDetailsOpen(false); setMaximized(false)
  }

  const sharedMax = splitView ? Math.max(matrixMax, unfinishedMatrixMax) : matrixMax
  const legendMax = densityMode === 'count' ? Math.max(1, Math.round(sharedMax)).toLocaleString() : `${(sharedMax * 100).toFixed(sharedMax < 0.1 ? 1 : 0)}%`
  const legendMin = densityMode === 'count' ? '1' : '0%'
  const legendHelpText = ['White cells mark ranges with no sessions (missing values are never counted as zero). Cells marked N/A involve an attribute that is only defined for finished sessions, so the unfinished matrix has nothing to plot there.', splitView ? 'In outcome comparison the finished and unfinished matrices share the same axes and color scale.' : null, 'Diagonal histograms are scaled independently per attribute.', 'Selected sessions are highlighted in orange.', 'Click any cell to open a focused view.'].filter(Boolean).join(' ')
  const densityColorGradient = useMemo(() => `linear-gradient(to right, ${Array.from({ length: 12 }, (_, index) => `${PATTERN_DENSITY_COLOR(index / 11)} ${(index / 11 * 100).toFixed(1)}%`).join(', ')})`, [])
  const legendContent = (
    <>
      <span className="patterns-matrix-legend-title">{densityMode === 'count' ? 'Sessions per bin' : 'Share of sessions per cell'}</span>
      <span className="patterns-matrix-legend-bar"><span className="patterns-legend-swatch is-empty">none</span><span>{legendMin}</span><i className="patterns-matrix-gradient" style={{ background: densityColorGradient }} /><span>{legendMax}</span></span>
      <span className="patterns-matrix-legend-note">{colorScale === 'log' ? 'Logarithmic' : 'Linear'} color{splitView ? ' · Shared axes & scale' : ''} · {fullRange ? 'Full ranges' : 'Focused ranges'}</span>
      {selectedIds.size > 0 ? <span className="patterns-legend-swatch is-selection">{selectedIds.size.toLocaleString()} selected</span> : null}
      <span className="patterns-matrix-legend-help" role="note" tabIndex={0} aria-label={legendHelpText} title={legendHelpText}>?</span>
    </>
  )
  const outcomeLabel = outcome === 'all' ? 'All sessions' : outcome === 'finished' ? 'Finished' : 'Unfinished'
  const selectedMissingByAttribute = attributes.map((key) => { const definition = SESSION_ATTRIBUTE_BY_KEY[key]; let missing = 0; for (const id of selectedIds) { const record = recordsById.get(id); if (record && definition.getValue(record) === null) missing += 1 } return { key, missing, shortLabel: definition.shortLabel } }).filter((entry) => entry.missing > 0)
  const activeFilterLabels: string[] = [splitView ? 'Finished vs unfinished' : outcomeLabel]
  if (distanceMin !== null || distanceMax !== null) {
    activeFilterLabels.push(distanceMin !== null && distanceMax !== null ? `Distance ${distanceMin}–${distanceMax}` : distanceMin !== null ? `Distance ≥ ${distanceMin}` : `Distance ≤ ${distanceMax}`)
  }
  if (startArticle !== null) activeFilterLabels.push(`Start: ${articleLabel(options, startArticle)}`)
  if (targetArticle !== null) activeFilterLabels.push(`Target: ${articleLabel(options, targetArticle)}`)
  function transferSelection(target: 'a' | 'b' | 'complement') {
    const scope = filterToSelection ? 'filtered Patterns selection' : 'Patterns selection'
    onTransferSelectionToCompare({ target, sessionIds: selectedIdList, label: `${scope} - ${outcomeLabel.toLowerCase()} - ${selectedIdList.length.toLocaleString()} sessions` })
  }

  function renderMatrix(title: string | null, matrixData: SessionAttributeData, indexes: readonly number[], onScale: (max: number) => void, matrixOutcome: 'finished' | 'unfinished' | null) {
    const stage = (
      <div className="patterns-matrix-stage" style={{ width: matrixSize.width, height: matrixSize.height }}>
        <PatternsScatterMatrix data={matrixData} attributes={attributes} axes={axes} selectedIndexes={indexes} focusedPair={effectiveFocusedPair ? { x: effectiveFocusedPair.x, y: effectiveFocusedPair.y, display: effectiveFocusedPair.display } : null} densityMode={densityMode} colorScale={colorScale} size={matrixSize} onSelectPair={handleSelectPair} outcome={matrixOutcome} onScaleChange={onScale} sharedMax={splitView ? sharedMax : undefined} />
      </div>
    )
    if (title === null) return stage
    return <div className="patterns-matrix-column" key={title}><h3 className="patterns-matrix-title">{title}<span>{matrixData.records.length.toLocaleString()} sessions</span></h3>{stage}</div>
  }
  const isDiagonalFocus = effectiveFocusedPair ? effectiveFocusedPair.x === effectiveFocusedPair.y : false
  const allowedDisplays = isDiagonalFocus ? (['histogram'] as ('standard' | 'binned' | 'histogram')[]) : (['standard', 'binned'] as ('standard' | 'binned' | 'histogram')[])

  return (
    <div className="page-layout patterns-page">
      <section className="patterns-controls" aria-label="Patterns filters">
        <FilterToolbar
          id="patterns-filters"
          open={controlsOpen}
          onToggle={() => setControlsOpen((value) => !value)}
          ariaLabel="Patterns filters"
          status={<span className="pattern-scope"><strong>{filteredRecords.length.toLocaleString()}</strong>{filteredRecords.length === records.length ? '' : ` of ${records.length.toLocaleString()}`} sessions</span>}
          collapsedSummary={activeFilterLabels.map((label) => <FilterChip key={label} tone="neutral" title={label}>{label}</FilterChip>)}
          actions={(
            <>
              <button type="button" className="secondary-button" aria-expanded={attributesOpen} onClick={() => { setAttributesOpen((value) => !value); setAdvancedOpen(false) }}>Attributes ({attributes.length})</button>
              <button type="button" className="secondary-button" aria-expanded={advancedOpen} onClick={() => { setAdvancedOpen((value) => !value); setAttributesOpen(false) }}>Settings</button>
              <button type="button" className="secondary-button" aria-expanded={detailsOpen} onClick={() => setDetailsOpen((value) => !value)}>{detailsOpen ? 'Hide details' : `Selected sessions${selectedIds.size > 0 ? ` (${selectedIds.size.toLocaleString()})` : ''}`}</button>
              <button type="button" className="text-button" onClick={resetControls}>Reset</button>
            </>
          )}
        >
          <div className="patterns-controls-row">
            <label className="patterns-select"><span>Outcome</span>
              <select value={outcomeView} onChange={(event) => setOutcomeView(event.target.value as 'split' | SessionOutcomeFilter)}>
                <option value="split">Finished vs unfinished</option><option value="all">All sessions</option><option value="finished">Finished</option><option value="unfinished">Unfinished</option>
              </select>
            </label>
            <div className="patterns-select" role="group" aria-label="Initial distance"><span>Initial distance (links)</span>
              <div className="patterns-range">
                <input type="number" min={0} step={1} placeholder="min" aria-label="Minimum initial distance" value={distanceMin ?? ''} onChange={(event) => setDistanceMin(parseBound(event.target.value))} />
                <span aria-hidden="true">to</span>
                <input type="number" min={0} step={1} placeholder="max" aria-label="Maximum initial distance" value={distanceMax ?? ''} onChange={(event) => setDistanceMax(parseBound(event.target.value))} />
              </div>
            </div>
            <label className="patterns-select patterns-select-article"><span>Start article</span>
              <select value={startArticle ?? ''} onChange={(event) => setStartArticle(event.target.value === '' ? null : Number(event.target.value))}>
                <option value="">Any start</option>{options.map((opt) => (<option key={opt.id} value={opt.id}>{opt.label}</option>))}
              </select>
            </label>
            <label className="patterns-select patterns-select-article"><span>Target article</span>
              <select value={targetArticle ?? ''} onChange={(event) => setTargetArticle(event.target.value === '' ? null : Number(event.target.value))}>
                <option value="">Any target</option>{options.map((opt) => (<option key={opt.id} value={opt.id}>{opt.label}</option>))}
              </select>
            </label>
          </div>
        </FilterToolbar>
        {selectedIds.size > 0 || filterToSelection || selectedMissingByAttribute.length > 0 ? (
          <p className="patterns-selection-note">
            {selectedIds.size > 0 ? <span className="filter-note is-warn">{selectedIds.size.toLocaleString()} selected</span> : null}
            {filterToSelection ? <span className="filter-note is-warn">Filtered to selection</span> : null}
            {selectedMissingByAttribute.length > 0 ? <span className="pattern-missing-note">Missing in some plots: {selectedMissingByAttribute.map((entry) => `${entry.shortLabel} (${entry.missing.toLocaleString()})`).join(', ')}</span> : null}
          </p>
        ) : null}
        {attributesOpen ? (
          <section className="panel patterns-attributes" aria-label="Attribute selection">
            <div className="panel-heading"><div><p className="eyebrow">Attribute selection</p><h2>Choose 2-6 navigation attributes</h2></div><span className="footnote">* Only defined for finished sessions</span></div>
            <div className="pattern-attribute-grid">
              {PRIMARY_PATTERN_ATTRIBUTE_KEYS.map((key, index) => {
                const definition = SESSION_ATTRIBUTE_BY_KEY[key]; const checked = attributes.includes(key); const disabled = checked ? attributes.length <= MIN_PATTERN_ATTRIBUTES : attributes.length >= MAX_PATTERN_ATTRIBUTES
                if (!definition) return null
                const category = CATEGORY_LABELS[key]; const prevKey = PRIMARY_PATTERN_ATTRIBUTE_KEYS[index - 1]; const categoryChange = index === 0 || CATEGORY_LABELS[prevKey] !== category
                const option = (
                  <label key={key} className={`pattern-attribute-option${checked ? ' is-checked' : ''}`} title={`${definition.label} - ${definition.description}`}>
                    <input type="checkbox" checked={checked} disabled={disabled} onChange={() => toggleAttribute(key)} />
                    <span className="pattern-attribute-name">{definition.shortLabel}{definition.requiresFinished ? ' *' : ''}</span>
                    <span className="pattern-attribute-fullname">{definition.label}</span>
                    <small>{definition.description}</small>
                  </label>
                )
                if (categoryChange) return <Fragment key={`category-group-${key}`}><div className="pattern-attribute-category" style={{ gridColumn: '1 / -1' }}><span className="pattern-attribute-category-label">{category}</span></div>{option}</Fragment>
                return option
              })}
            </div>
          </section>
        ) : null}
        {advancedOpen ? (
          <section className="panel patterns-advanced" aria-label="Visualization settings">
            <div className="panel-heading"><div><p className="eyebrow">Settings</p><h2>Binning and color</h2></div><button type="button" className="text-button" onClick={() => setAdvancedOpen(false)}>Close</button></div>
            <div className="patterns-advanced-grid">
              <label className="patterns-select"><span>Color scale</span><select value={colorScale} onChange={(event) => setColorScale(event.target.value as PatternColorScale)}><option value="log">Logarithmic</option><option value="linear">Linear</option></select></label>
              <label className="patterns-select"><span>Color value</span><select value={densityMode} onChange={(event) => setDensityMode(event.target.value as PatternDensityMode)}><option value="count">Session count</option><option value="proportion">Share of plotted sessions</option></select></label>
              <label className="patterns-select"><span>Overview resolution</span><input type="number" min={6} max={48} value={overviewBinCount} onChange={(event) => { const next = Number(event.target.value); if (Number.isFinite(next)) setOverviewBinCount(Math.max(6, Math.min(48, Math.round(next)))) }} /></label>
              <label className="patterns-select"><span>Bin resolution</span><input type="number" min={6} max={48} value={binCount} onChange={(event) => { const next = Number(event.target.value); if (Number.isFinite(next)) setBinCount(Math.max(6, Math.min(48, Math.round(next)))) }} /></label>
              <label className="pattern-toggle"><input type="checkbox" checked={fullRange} onChange={(event) => setFullRange(event.target.checked)} /><span>Use full axis ranges (no 98th percentile cap)</span></label>
            </div>
            <p className="footnote">Color encodes {densityMode === 'count' ? 'session count per bin' : 'share of sessions plotted in that pairwise view'}. Log color scaling is independent from axis scaling. Domains are computed over all sessions for stable comparison.{clippedAttributes.length > 0 ? ` Capped axes: ${clippedAttributes.map((key) => { const domain = domains[key]; return `${SESSION_ATTRIBUTE_BY_KEY[key].shortLabel} (>${domain.max.toLocaleString()}: ${domain.clippedHigh.toLocaleString()})` }).join(', ')}. Capped values remain visible in Full range mode.` : ' Axes use full observed ranges.'}</p>
          </section>
        ) : null}
      </section>

      <div className={`patterns-main${effectiveFocusedPair ? ' has-focus' : ''}${maximized ? ' is-maximized' : ''}${detailsOpen ? ' has-details' : ''}`}>
        {detailsOpen ? (
          <PatternsDetailsPanel recordsById={recordsById} selectedIds={selectedIdList} attributes={attributes} options={options} isFilteredToSelection={filterToSelection}
            onClose={() => setDetailsOpen(false)} onClearSelection={clearSelection} onFilterToSelection={() => setFilterToSelection(true)}
            onOpenInExplore={onSendSessionToExplore} onSendSelectionToCompare={transferSelection} />
        ) : null}

        <section className="panel patterns-matrix-panel" aria-label="Scatterplot matrix">
          <div ref={matrixAreaRef} className={`patterns-matrix-area${splitView ? ' is-split' : ''}`}>
            {focusedPair
              ? renderMatrix(focusedOutcome === 'finished' ? 'Finished' : focusedOutcome === 'unfinished' ? 'Unfinished' : null, focusedData, focusedSelectedIndexes, setMatrixMax, focusedOutcome)
              : splitView && finishedData && unfinishedData
                ? (<>{renderMatrix('Finished', finishedData, finishedIndexes, setMatrixMax, 'finished')}{renderMatrix('Unfinished', unfinishedData, unfinishedIndexes, setUnfinishedMatrixMax, 'unfinished')}</>)
                : renderMatrix(null, data, selectedIndexes, setMatrixMax, outcome === 'all' ? null : outcome)}
          </div>
          <div className="patterns-matrix-legend" aria-label="Matrix color legend">{legendContent}</div>
        </section>

        {focusedPair ? (
          <section className="panel patterns-focus-panel" aria-label="Focused relationship">
            <div className="panel-heading">
              <div>
                <h2>{isDiagonalFocus ? SESSION_ATTRIBUTE_BY_KEY[focusedPair.x].label : `${SESSION_ATTRIBUTE_BY_KEY[focusedPair.y].label} × ${SESSION_ATTRIBUTE_BY_KEY[focusedPair.x].label}`}</h2>
                {isDiagonalFocus ? (
                  <p className="panel-subtitle">Univariate distribution of the selected attribute.</p>
                ) : null}
              </div>
              <div className="heading-actions">
                <button type="button" className="secondary-button" onClick={() => setMaximized((value) => !value)}>{maximized ? 'Restore split' : 'Maximize'}</button>
                <button type="button" className="text-button" onClick={() => setFocusedPair(null)}>Close</button>
              </div>
            </div>
            {focusRequiresFinished && focusedOutcome !== 'finished' ? (
              <p className="footnote pattern-focus-warning">One attribute is only defined for finished sessions. Switch the outcome filter or choose another attribute to compare groups fairly.</p>
            ) : null}
            <PatternsFocusedView data={focusedData} xKey={focusedPair.x} yKey={focusedPair.y}
              baseXAxis={axes[focusedPair.x]} baseYAxis={axes[focusedPair.y]} fullXAxis={fullAxes[focusedPair.x]} fullYAxis={fullAxes[focusedPair.y]}
              selectedIndexes={focusedSelectedIndexes} display={isDiagonalFocus ? 'histogram' : focusedPair.display} densityMode={densityMode} colorScale={colorScale} binCount={binCount}
              onDisplayChange={(next) => { if (isDiagonalFocus) return; setFocusedPair((current) => current ? { ...current, display: next } : current) }}
              onSelectionChange={handleSelectionChange} outcome={focusedOutcome}
              canSwitchOutcome={focusedOutcome !== null && !(focusRequiresFinished)}
              allowedDisplays={allowedDisplays}
              onSwitchOutcome={() => {
                if (focusedOutcome === null) return
                const nextOutcome = focusedOutcome === 'finished' ? 'unfinished' : 'finished'
                setFocusedOutcome(nextOutcome)
              }} />
          </section>
        ) : null}
      </div>
    </div>
  )
}