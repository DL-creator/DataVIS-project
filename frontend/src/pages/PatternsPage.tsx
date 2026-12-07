import { useCallback, useMemo, useState } from 'react'
import { PatternsDetailsPanel } from '../components/PatternsDetailsPanel'
import { PatternsFocusedView } from '../components/PatternsFocusedView'
import { PatternsScatterMatrix } from '../components/PatternsScatterMatrix'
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
import type { ArticleOption, SessionRecord } from '../types'

interface PatternsPageProps {
  options: ArticleOption[]
  records: SessionRecord[]
  selection: unknown
  onSendSessionToExplore: (record: SessionRecord) => void
  onSendSessionToCompare: (sessionId: string) => void
}

const DEFAULT_BIN_COUNT = 24

export function PatternsPage({ options, records, onSendSessionToExplore }: PatternsPageProps) {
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
  const [attributesOpen, setAttributesOpen] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [maximized, setMaximized] = useState(false)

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
  const data = useMemo(() => buildSessionAttributeData(scopedRecords), [scopedRecords])
  const allData = useMemo(() => buildSessionAttributeData(records), [records])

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

  return (
    <div className="page-layout patterns-page">
      <section className="panel patterns-toolbar" aria-label="Patterns toolbar">
        <div className="patterns-toolbar-row">
          <div className="patterns-title">
            <p className="eyebrow">Patterns · exploratory session analysis</p>
            <h2>Relationships in human navigation</h2>
            <p className="footnote">
              Each observation is one recorded session. Look for regularities, gaps, and unusually
              large or small observations, then open an interesting session in Explore.
            </p>
          </div>
          <div className="patterns-toolbar-controls">
            <label className="patterns-select">
              <span>Outcome</span>
              <select
                value={outcome}
                onChange={(event) => setOutcome(event.target.value as SessionOutcomeFilter)}
              >
                <option value="all">All sessions</option>
                <option value="finished">Finished</option>
                <option value="unfinished">Unfinished</option>
              </select>
            </label>
            <button
              type="button"
              className="secondary-button"
              aria-expanded={attributesOpen}
              onClick={() => setAttributesOpen((value) => !value)}
            >
              Attributes ({attributes.length}/{MAX_PATTERN_ATTRIBUTES})
            </button>
            <button
              type="button"
              className="secondary-button"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((value) => !value)}
            >
              Settings
            </button>
            <button
              type="button"
              className="secondary-button"
              aria-expanded={detailsOpen}
              onClick={() => setDetailsOpen((value) => !value)}
            >
              Details
            </button>
            <button type="button" className="text-button" onClick={resetControls}>Reset all</button>
          </div>
        </div>
        <div className="patterns-chip-row">
          <span className="pattern-active-chip">{outcomeLabel} · {outcomeRecords.length.toLocaleString()} of {records.length.toLocaleString()}</span>
          <span className="pattern-active-chip">{scopedRecords.length.toLocaleString()} sessions in view</span>
          <span className="pattern-active-chip">Bin resolution · {binCount}</span>
          {attributes.map((key) => {
            const definition = SESSION_ATTRIBUTE_BY_KEY[key]
            return (
              <span key={key} className="pattern-active-chip">
                {definition.shortLabel}{definition.requiresFinished ? '*' : ''}
              </span>
            )
          })}
          {selectedIds.size > 0 ? (
            <span className="pattern-active-chip is-selection">{selectedIds.size.toLocaleString()} selected</span>
          ) : null}
          {filterToSelection ? (
            <span className="pattern-active-chip is-selection">Filtered to selection</span>
          ) : null}
        </div>
      </section>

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
              <p className="eyebrow">Visualization settings</p>
              <h2>Binning, color, and density</h2>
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
              <span>Density values</span>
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
              <span>Splatter density threshold</span>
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
              <span>Use full axis ranges instead of the 98th percentile cap</span>
            </label>
          </div>
          <p className="footnote">
            Bins aggregate sessions; color encodes how many sessions fall in a bin (or the share of
            plotted sessions). Low-frequency bins stay distinguishable from empty bins. Axis
            domains and bin boundaries are computed over all sessions so outcome groups remain
            comparable. Splatter is a simplified variant: dense bins are aggregated while sessions
            in sparse bins keep individual points; the automatic threshold is the 90th percentile
            of occupied-bin counts, with a minimum of two.
            {clippedAttributes.length > 0
              ? ` Heavy-tailed axes currently capped: ${clippedAttributes.map((key) => SESSION_ATTRIBUTE_BY_KEY[key].shortLabel).join(', ')}. Capped values are aggregated into the top bin and remain selectable through the focused view or full-range setting.`
              : ' Axis ranges currently use the full observed values.'}
          </p>
        </section>
      ) : null}

      <div className={`patterns-main${effectiveFocusedPair ? ' has-focus' : ''}${maximized ? ' is-maximized' : ''}`}>
        <section className="panel patterns-matrix-panel" aria-label="Scatterplot matrix">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Scatterplot matrix</p>
              <h2>{attributes.length} attributes · binned lower triangle</h2>
            </div>
            <div className="heading-actions">
              <span className="badge">{scopedRecords.length.toLocaleString()} sessions</span>
              {effectiveFocusedPair ? (
                <button type="button" className="text-button" onClick={() => setFocusedPair(null)}>
                  Close focus
                </button>
              ) : null}
            </div>
          </div>
          <PatternsScatterMatrix
            data={data}
            attributes={attributes}
            axes={axes}
            selectedIndexes={selectedIndexes}
            focusedPair={effectiveFocusedPair}
            densityMode={densityMode}
            colorScale={colorScale}
            onSelectPair={handleSelectPair}
          />
          <div className="patterns-matrix-legend" aria-label="Matrix color legend">
            <span>
              Color: {densityMode === 'count' ? 'sessions per bin' : 'share of plotted sessions'}
            </span>
            <i className="patterns-matrix-gradient" />
            <span>fewer → more</span>
            <span className="patterns-matrix-legend-note">
              {colorScale === 'log' ? 'logarithmic' : 'linear'} scale · diagonal bars show
              univariate counts · orange marks selected sessions
            </span>
          </div>
          <p className="footnote patterns-matrix-note">
            Diagonal histograms show univariate distributions; the lower triangle shows pairwise
            binned density; the upper triangle is intentionally empty to avoid redundant views.
            Hover for bin ranges and click a cell to enlarge the relationship. Attributes marked *
            are only defined for finished sessions; sessions without a value are omitted from those
            axes rather than zero-filled. No sampling or statistical outlier detection is applied,
            so visually unusual observations may be rare valid sessions or data-quality issues.
          </p>
        </section>

        {effectiveFocusedPair ? (
          <section className="panel patterns-focus-panel" aria-label="Focused relationship">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Focused relationship</p>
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
          />
        ) : null}
      </div>
    </div>
  )
}
