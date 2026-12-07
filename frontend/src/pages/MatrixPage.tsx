import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArticleSelect } from '../components/ArticleSelect'
import { MatrixCanvas } from '../components/MatrixCanvas'
import {
  buildMatrixData,
  collectMatrixCategories,
  formatMatrixValue,
  matrixArticleLabel,
  matrixCellValue,
  matrixMetricLabel,
} from '../lib/matrixData'
import type { MatrixActionFilter, MatrixCell, MatrixMetric, MatrixMode, MatrixOrdering, MatrixOutcome, MatrixScale } from '../lib/matrixData'
import { articleLabel } from '../lib/sessionRecords'
import type { ArticleOption, SessionRecord } from '../types'

interface MatrixPageProps {
  options: ArticleOption[]
  allRecords: SessionRecord[]
  articles: string[]
  articleOutLinks: Array<string[] | null>
  articleCategories: Array<string[] | null>
  onOpenArticleInOverview: (articleId: number) => void
  onOpenTransitionInOverview: (source: number, target: number) => void
  onOpenPairInExplore: (startId: number, targetId: number) => void
  onSendSessionToExplore: (sessionId: string) => void
  onSendSessionToCompare: (sessionId: string) => void
}

interface HoverState {
  cell: MatrixCell
  x: number
  y: number
}

export function MatrixPage({
  options,
  allRecords,
  articles,
  articleOutLinks,
  articleCategories,
  onOpenArticleInOverview,
  onOpenTransitionInOverview,
  onOpenPairInExplore,
  onSendSessionToExplore,
  onSendSessionToCompare,
}: MatrixPageProps) {
  const [mode, setMode] = useState<MatrixMode>('observed')
  const [outcome, setOutcome] = useState<MatrixOutcome>('all')
  const [action, setAction] = useState<MatrixActionFilter>('all')
  const [metric, setMetric] = useState<MatrixMetric>('sessions')
  const [scale, setScale] = useState<MatrixScale>('linear')
  const [ordering, setOrdering] = useState<MatrixOrdering>('alphabetical')
  const [minTransition, setMinTransition] = useState(1)
  const [category, setCategory] = useState<string | null>(null)
  const [searchArticleId, setSearchArticleId] = useState<number | null>(null)
  const [selectedArticleId, setSelectedArticleId] = useState<number | null>(null)
  const [selectedCellKey, setSelectedCellKey] = useState<string | null>(null)
  const [controlsOpen, setControlsOpen] = useState(false)
  const [hover, setHover] = useState<HoverState | null>(null)

  const categories = useMemo(() => collectMatrixCategories(articleCategories), [articleCategories])

  useEffect(() => {
    if (mode === 'structural') {
      if (metric === 'proportion') setMetric('sessions')
      if (action !== 'all') setAction('all')
    }
  }, [action, metric, mode])

  const data = useMemo(() => buildMatrixData(allRecords, articles, articleOutLinks, articleCategories, {
    mode,
    outcome,
    action,
    metric,
    scale,
    ordering,
    minTransition,
    category,
  }), [action, allRecords, articleCategories, articleOutLinks, articles, category, metric, minTransition, mode, ordering, outcome, scale])

  const selectedCell = useMemo(
    () => selectedCellKey ? data.cellByKey.get(selectedCellKey) ?? null : null,
    [data, selectedCellKey],
  )

  const selectedOutgoing = useMemo(
    () => selectedArticleId === null ? [] : [...(data.outgoingByArticle.get(selectedArticleId) ?? [])]
      .sort((left, right) => matrixCellValue(right, metric, mode) - matrixCellValue(left, metric, mode) || left.target - right.target)
      .slice(0, 20),
    [data, metric, mode, selectedArticleId],
  )
  const selectedIncoming = useMemo(
    () => selectedArticleId === null ? [] : [...(data.incomingByArticle.get(selectedArticleId) ?? [])]
      .sort((left, right) => matrixCellValue(right, metric, mode) - matrixCellValue(left, metric, mode) || left.source - right.source)
      .slice(0, 20),
    [data, metric, mode, selectedArticleId],
  )

  const handleHover = useCallback((value: HoverState | null) => {
    setHover(value)
  }, [])

  function clearSelection() {
    setSelectedArticleId(null)
    setSelectedCellKey(null)
    setSearchArticleId(null)
  }

  function inspectCell(cell: MatrixCell) {
    setSelectedCellKey(cell.key)
    setSelectedArticleId(cell.source)
  }

  const modeNote = mode === 'observed'
    ? 'Observed direct navigation transitions reconstructed from session action logs.'
    : mode === 'startTarget'
      ? 'Intended start-target pairs from recorded sessions (not observed transitions).'
      : 'Structural hyperlinks from the Wikispeedia article network (not observed navigation).'

  return (
    <div className="page-layout matrix-layout" aria-label="Matrix page">
      <section className="panel matrix-toolbar" aria-label="Matrix toolbar">
        <div className="matrix-toolbar-row">
          <div className="overview-field overview-field-wide">
            <span className="field-label">Find article</span>
            <ArticleSelect
              label="Find article"
              options={options}
              value={searchArticleId}
              placeholder="Search article name…"
              onChange={(articleId) => {
                setSearchArticleId(articleId)
                if (articleId !== null) {
                  setSelectedArticleId(articleId)
                  setSelectedCellKey(null)
                }
              }}
            />
          </div>
          <label className="overview-field">
            <span className="field-label">Matrix mode</span>
            <select value={mode} onChange={(event) => setMode(event.target.value as MatrixMode)}>
              <option value="observed">Observed transitions</option>
              <option value="startTarget">Start-target pairs</option>
              <option value="structural">Structural hyperlinks</option>
            </select>
          </label>
          <label className="overview-field">
            <span className="field-label">Ordering</span>
            <select value={ordering} onChange={(event) => setOrdering(event.target.value as MatrixOrdering)}>
              <option value="alphabetical">Alphabetical</option>
              <option value="incoming">Incoming frequency</option>
              <option value="outgoing">Outgoing frequency</option>
              <option value="visits">Article visits</option>
              <option value="category">Category</option>
              <option value="community">Structural/community</option>
            </select>
          </label>
          <label className="overview-field">
            <span className="field-label">Color metric</span>
            <select value={metric} onChange={(event) => setMetric(event.target.value as MatrixMetric)} disabled={mode === 'structural'}>
              <option value="sessions">Unique sessions</option>
              <option value="occurrences">Total occurrences</option>
              <option value="proportion">Outgoing proportion</option>
            </select>
          </label>
          <div className="overview-field overview-field-actions">
            <span className="field-label">View</span>
            <div className="overview-actions">
              <button type="button" className="secondary-button" onClick={() => setControlsOpen((value) => !value)}>
                {controlsOpen ? 'Hide controls' : 'Controls'}
              </button>
              <button type="button" className="secondary-button" onClick={clearSelection}>Clear selection</button>
            </div>
          </div>
        </div>
        <p className="footnote matrix-mode-note">{modeNote}</p>
      </section>

      {controlsOpen ? (
        <section className="panel matrix-controls" aria-label="Matrix controls">
          <div className="panel-heading">
            <h2>Controls</h2>
            <button type="button" className="text-button" onClick={() => setControlsOpen(false)}>Close</button>
          </div>
          <div className="overview-filter-content">
            <label className="overview-field">
              <span className="field-label">Outcome</span>
              <select value={outcome} onChange={(event) => setOutcome(event.target.value as MatrixOutcome)} disabled={mode === 'structural'}>
                <option value="all">All sessions</option>
                <option value="finished">Finished</option>
                <option value="unfinished">Unfinished</option>
              </select>
            </label>
            <label className="overview-field">
              <span className="field-label">Transition type</span>
              <select value={action} onChange={(event) => setAction(event.target.value as MatrixActionFilter)} disabled={mode !== 'observed'}>
                <option value="all">All actions</option>
                <option value="forward">Forward/revisit only</option>
                <option value="back">Backtracking only</option>
              </select>
            </label>
            <label className="overview-field">
              <span className="field-label">Color scale</span>
              <select value={scale} onChange={(event) => setScale(event.target.value as MatrixScale)}>
                <option value="linear">Linear</option>
                <option value="log">Logarithmic</option>
              </select>
            </label>
            <label className="overview-field">
              <span className="field-label">Min transition ({metric === 'occurrences' ? 'occurrences' : 'sessions'})</span>
              <input
                type="number"
                min={1}
                value={minTransition}
                disabled={mode === 'structural'}
                onChange={(event) => setMinTransition(Math.max(1, Number(event.target.value) || 1))}
              />
            </label>
            <label className="overview-field overview-field-wide">
              <span className="field-label">Category subset</span>
              <select value={category ?? ''} onChange={(event) => setCategory(event.target.value || null)}>
                <option value="">All articles</option>
                {categories.map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </select>
            </label>
          </div>
        </section>
      ) : null}

      <div className="matrix-main">
        <section className="panel matrix-visual-panel">
          <div className="panel-heading">
            <h2>Adjacency matrix</h2>
            <p className="footnote">Rows = source, columns = destination. Hover for details. Click a cell to inspect; click diagonal to select an article.</p>
          </div>
          <MatrixCanvas
            data={data}
            articles={articles}
            selectedCellKey={selectedCellKey}
            selectedArticleId={selectedArticleId}
            onHover={handleHover}
            onSelectCell={inspectCell}
            onSelectArticle={(articleId) => { setSelectedArticleId(articleId); setSelectedCellKey(null); setSearchArticleId(articleId) }}
          />
        </section>

        <aside className="panel matrix-details" aria-label="Matrix details">
          <div className="panel-heading">
            <h2>Details</h2>
          </div>
          <div className="matrix-stats">
            <div><span className="matrix-stat-label">Articles</span><strong>{data.articleCount.toLocaleString()}</strong></div>
            <div><span className="matrix-stat-label">Nonzero pairs</span><strong>{data.nonzeroCount.toLocaleString()}</strong></div>
            <div><span className="matrix-stat-label">Sessions in scope</span><strong>{data.sessionCount.toLocaleString()}</strong></div>
            <div><span className="matrix-stat-label">Contributing sessions</span><strong>{data.contributingSessionCount.toLocaleString()}</strong></div>
          </div>
          <p className="footnote">Metric: {matrixMetricLabel(metric, mode)}. Ordering: {ordering}. Filters: {outcome}{mode === 'observed' ? `, ${action}` : ''}{category ? `, ${category}` : ''}. {data.nonzeroCount !== data.totalCellsBeforeThreshold ? `Threshold hides ${(data.totalCellsBeforeThreshold - data.nonzeroCount).toLocaleString()} pairs.` : 'No threshold hiding.'}</p>
          {mode === 'structural' ? <p className="footnote">Structural links missing for {data.missingSourceIds.length.toLocaleString()} source articles.</p> : null}

          {hover ? (
            <div className="matrix-hover-card" aria-live="polite">
              <strong>{matrixArticleLabel(articles, hover.cell.source)} → {matrixArticleLabel(articles, hover.cell.target)}</strong>
              <div>{matrixMetricLabel(metric, mode)}: {formatMatrixValue(matrixCellValue(hover.cell, metric, mode), metric, mode)}</div>
              <div>Unique sessions: {hover.cell.sessions.toLocaleString()}</div>
              <div>Total occurrences: {hover.cell.occurrences.toLocaleString()}</div>
              <div>Outgoing proportion: {(hover.cell.proportion * 100).toFixed(2)}%</div>
            </div>
          ) : <p className="footnote">Hover an individual cell to see exact values.</p>}

          {selectedCell ? (
            <div className="matrix-selection">
              <h3 className="ov-detail-title">{matrixArticleLabel(articles, selectedCell.source)} → {matrixArticleLabel(articles, selectedCell.target)}</h3>
              <dl className="overview-detail-dl matrix-detail-dl">
                <div><dt>Unique sessions</dt><dd>{selectedCell.sessions.toLocaleString()}</dd></div>
                <div><dt>Total occurrences</dt><dd>{selectedCell.occurrences.toLocaleString()}</dd></div>
                <div><dt>Outgoing proportion</dt><dd>{(selectedCell.proportion * 100).toFixed(2)}%</dd></div>
              </dl>
              <div className="overview-detail-actions">
                {mode === 'observed' ? (
                  <button type="button" className="secondary-button" onClick={() => onOpenTransitionInOverview(selectedCell.source, selectedCell.target)}>Highlight in Overview</button>
                ) : null}
                {mode === 'startTarget' ? (
                  <button type="button" className="secondary-button" onClick={() => onOpenPairInExplore(selectedCell.source, selectedCell.target)}>Open pair in Explore</button>
                ) : null}
                {selectedCell.sampleSessionId ? (
                  <>
                    <button type="button" className="secondary-button" onClick={() => onSendSessionToExplore(selectedCell.sampleSessionId!)}>Sample session in Explore</button>
                    <button type="button" className="text-button" onClick={() => onSendSessionToCompare(selectedCell.sampleSessionId!)}>Compare sample</button>
                  </>
                ) : null}
              </div>
            </div>
          ) : null}

          {selectedArticleId !== null ? (
            <div className="matrix-selection">
              <h3 className="ov-detail-title">{articleLabel(options, selectedArticleId)}</h3>
              <div className="overview-detail-actions">
                <button type="button" className="secondary-button" onClick={() => onOpenArticleInOverview(selectedArticleId)}>Open in Overview</button>
                <button type="button" className="text-button" onClick={() => setSelectedCellKey(null)}>Keep article only</button>
              </div>
              <div className="matrix-adjacency-lists">
                <div>
                  <h4 className="matrix-subheading">Outgoing ({selectedOutgoing.length})</h4>
                  <ul className="matrix-list">
                    {selectedOutgoing.map((cell) => (
                      <li key={cell.key}>
                        <button type="button" className="matrix-list-button" onClick={() => inspectCell(cell)}>
                          <span>{matrixArticleLabel(articles, cell.target)}</span>
                          <strong>{formatMatrixValue(matrixCellValue(cell, metric, mode), metric, mode)}</strong>
                        </button>
                      </li>
                    ))}
                    {selectedOutgoing.length === 0 ? <li className="footnote">No outgoing values in current view.</li> : null}
                  </ul>
                </div>
                <div>
                  <h4 className="matrix-subheading">Incoming ({selectedIncoming.length})</h4>
                  <ul className="matrix-list">
                    {selectedIncoming.map((cell) => (
                      <li key={cell.key}>
                        <button type="button" className="matrix-list-button" onClick={() => inspectCell(cell)}>
                          <span>{matrixArticleLabel(articles, cell.source)}</span>
                          <strong>{formatMatrixValue(matrixCellValue(cell, metric, mode), metric, mode)}</strong>
                        </button>
                      </li>
                    ))}
                    {selectedIncoming.length === 0 ? <li className="footnote">No incoming values in current view.</li> : null}
                  </ul>
                </div>
              </div>
            </div>
          ) : (
            <p className="empty-state">Select an article or cell to inspect relationships.</p>
          )}
        </aside>
      </div>
    </div>
  )
}
