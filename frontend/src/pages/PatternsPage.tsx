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

const DEFAULT_BIN_COUNT = 24

export function PatternsPage({ options, records, articleOutDegree, articleOutLinks, articleTextWordCount, onSendSessionToExplore, onTransferSelectionToCompare }: PatternsPageProps) {
  const [outcome, setOutcome] = useState<SessionOutcomeFilter>('all')
  const [attributes, setAttributes] = useState<SessionAttributeKey[]>(DEFAULT_PATTERN_ATTRIBUTES)
  const [focusedPair, setFocusedPair] = useState<{ x: SessionAttributeKey; y: SessionAttributeKey } | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set<string>())
  const [filterToSelection, setFilterToSelection] = useState(false)
  const [display, setDisplay] = useState<PatternRepresentation>('binned')
  const [colorScale, setColorScale] = useState<PatternColorScale>('log')
  const [densityMode, setDensityMode] = useState<PatternDensityMode>('count')
  const [binCount, setBinCount] = useState(DEFAULT_BIN_COUNT)
  const [fullRange, setFullRange] = useState(false)
  const [splatterThreshold, setSplatterThreshold] = useState<number | null>(null)
  const [controlsOpen, setControlsOpen] = useState(true)
  const [attributesOpen, setAttributesOpen] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [maximized, setMaximized] = useState(false)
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
  const attrContext = useMemo(() => ({ articleOutDegree, articleOutLinks, articleTextWordCount }), [articleOutDegree, articleOutLinks, articleTextWordCount])
  const data = useMemo(() => buildSessionAttributeData(scopedRecords, attrContext), [scopedRecords, attrContext])
  const allData = useMemo(() => buildSessionAttributeData(records, attrContext), [records, attrContext])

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
      result[key] = createAttributeAxis(data.columns[key], domains[key], binCount)
    }
    return result
  }, [attributes, binCount, data, domains])

  const selectedIndexes = useMemo(() => {
    const result: number[] = []
    for (const id of selectedIds) {
      const index = data.indexById.get(id)
      if (index !== undefined) {
        result.push(index)
      }
    }
    return result
  }, [data, selectedIds])

  const selectedIdList = useMemo(() => [...selectedIds], [selectedIds])
  const effectiveFocusedPair = focusedPair
    && attributes.includes(focusedPair.x)
    && attributes.includes(focusedPair.y)
    ? focusedPair
    : null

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
  }, [effectiveFocusedPair, controlsOpen, attributesOpen, advancedOpen, detailsOpen, maximized])

  const matrixSize = useMemo(() => {
    const count = Math.max(1, attributes.length)
    const widthBudget = Math.max(280, matrixViewport.width - 4)
    const heightBudget = Math.max(280, matrixViewport.height - 4)
    const cell = Math.floor(Math.max(44, Math.min(
      (widthBudget - MATRIX_OUTER_WIDTH) / count,
      (heightBudget - MATRIX_OUTER_HEIGHT) / count,
    )))
    return {
      width: MATRIX_OUTER_WIDTH + cell * count,
      height: MATRIX_OUTER_HEIGHT + cell * count,
      cell,
    }
  }, [attributes.length, matrixViewport.height, matrixViewport.width])

  const clippedAttributes = attributes.filter((key) => domains[key].clipped)
  const focusRequiresFinished = effectiveFocusedPair
    ? SESSION_ATTRIBUTE_BY_KEY[effectiveFocusedPair.x].requiresFinished
      || SESSION_ATTRIBUTE_BY_KEY[effectiveFocusedPair.y].requiresFinished
    : false

  const handleSelectPair = useCallback((x: SessionAttributeKey, y: SessionAttributeKey) => {
    setFocusedPair({ x, y })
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
    setOutcome('all')
    setAttributes(DEFAULT_PATTERN_ATTRIBUTES)
    setFocusedPair(null)
    setSelectedIds(new Set<string>())
    setFilterToSelection(false)
    setDisplay('binned')
    setColorScale('log')
    setDensityMode('count')
    setBinCount(DEFAULT_BIN_COUNT)
    setFullRange(false)
    setSplatterThreshold(null)
    setAttributesOpen(false)
    setAdvancedOpen(false)
    setDetailsOpen(false)
    setMaximized(false)
  }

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

  return (
    <div className="page-layout patterns-page">
      {!controlsOpen ? (
        <section className="explore-summary-strip patterns-summary-strip" aria-label="Patterns filters summary">
          <span className="explore-summary-task">Patterns</span>
          <span>{outcomeLabel}</span>
          <span>{scopedRecords.length.toLocaleString()} of {records.length.toLocaleString()} sessions</span>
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
              <span className="filter-field-title">Outcome</span>
              <select
                value={outcome}
                onChange={(event) => setOutcome(event.target.value as SessionOutcomeFilter)}
              >
                <option value="all">All sessions</option>
                <option value="finished">Finished</option>
                <option value="unfinished">Unfinished</option>
              </select>
            </label>
            <div className="patterns-toolbar-meta">
              <span className="pattern-scope">
                <strong>{scopedRecords.length.toLocaleString()}</strong>
                {scopedRecords.length === records.length ? '' : ` of ${records.length.toLocaleString()}`}
                {' '}sessions
              </span>
              {selectedIds.size > 0 ? <span className="filter-note is-warn">{selectedIds.size.toLocaleString()} selected</span> : null}
              {filterToSelection ? <span className="filter-note is-warn">Filtered to selection</span> : null}
              {selectedMissingByAttribute.length > 0 ? (
                <span className="pattern-missing-note">
                  Selected missing in some plots: {selectedMissingByAttribute.map((entry) => `${entry.shortLabel} (${entry.missing.toLocaleString()})`).join(', ')}
                </span>
              ) : null}
            </div>
            <div className="patterns-controls-actions">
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
                {SESSION_ATTRIBUTES.map((definition) => {
                  const checked = attributes.includes(definition.key)
                  const disabled = checked
                    ? attributes.length <= MIN_PATTERN_ATTRIBUTES
                    : attributes.length >= MAX_PATTERN_ATTRIBUTES
                  return (
                    <label
                      key={definition.key}
                      className={`pattern-attribute-option${checked ? ' is-checked' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={disabled}
                        onChange={() => toggleAttribute(definition.key)}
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
                <label className="patterns-select">
                  <span>Splatter threshold</span>
                  <input
                    type="number"
                    min={2}
                    placeholder="auto"
                    value={splatterThreshold ?? ''}
                    onChange={(event) => {
                      const next = Number(event.target.value)
                      setSplatterThreshold(
                        event.target.value === '' || !Number.isFinite(next)
                          ? null
                          : Math.max(2, Math.round(next)),
                      )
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
          <div ref={matrixAreaRef} className="patterns-matrix-area">
            <PatternsScatterMatrix
              data={data}
              attributes={attributes}
              axes={axes}
              selectedIndexes={selectedIndexes}
              focusedPair={effectiveFocusedPair}
              densityMode={densityMode}
              colorScale={colorScale}
              size={matrixSize}
              onSelectPair={handleSelectPair}
            />
          </div>
          <div className="patterns-matrix-legend" aria-label="Matrix color legend">
            <span>{densityMode === 'count' ? 'Sessions per bin' : 'Share of plotted sessions'}</span>
            <span className="patterns-legend-swatch is-empty">empty</span>
            <i className="patterns-matrix-gradient" />
            <span>low → high ({colorScale})</span>
            <span className="patterns-matrix-legend-note">
              Diagonal = univariate count · orange = selection · click a cell to focus
            </span>
            <span
              className="patterns-matrix-legend-note"
              title="Attributes marked * are defined only for finished sessions. Missing values are excluded, not zero-filled."
            >
              * finished sessions only; missing values excluded
            </span>
          </div>
        </section>

        {effectiveFocusedPair ? (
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
            {focusRequiresFinished ? (
              <p className="footnote pattern-focus-warning">
                One attribute is only defined for finished sessions. Switch the outcome filter or
                choose another attribute to compare groups fairly.
              </p>
            ) : null}
            <PatternsFocusedView
              data={data}
              xKey={effectiveFocusedPair.x}
              yKey={effectiveFocusedPair.y}
              baseXAxis={axes[effectiveFocusedPair.x]}
              baseYAxis={axes[effectiveFocusedPair.y]}
              selectedIndexes={selectedIndexes}
              display={display}
              densityMode={densityMode}
              colorScale={colorScale}
              binCount={binCount}
              splatterThreshold={splatterThreshold}
              onDisplayChange={setDisplay}
              onSelectionChange={handleSelectionChange}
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
