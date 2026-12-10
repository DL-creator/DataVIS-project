import { useEffect, useMemo, useRef, useState } from 'react'
import { CompareLane } from './CompareLane'
import { ComparisonMetrics } from './ComparisonMetrics'
import { OverlapPanel } from './OverlapPanel'
import { articleLabel } from '../lib/sessionRecords'
import { buildLane, compareRecords } from '../lib/sessionComparison'
import type {
  ArticleOption,
  FocusedTransition,
  SessionRecord,
} from '../types'

interface ExploreSessionComparisonProps {
  options: ArticleOption[]
  records: SessionRecord[]
  primary: SessionRecord
  comparison: SessionRecord
  focusedArticleId: number | null
  onSelectPrimary: (sessionId: string) => void
  onSelectComparison: (sessionId: string) => void
  onFocusArticle: (articleId: number | null) => void
  onClose: () => void
}

function sessionOptionLabel(record: SessionRecord): string {
  return `${record.id} · ${record.status} · ${record.rawLength} actions · ${record.backClicks} back`
}

export function ExploreSessionComparison({
  options,
  records,
  primary,
  comparison,
  focusedArticleId,
  onSelectPrimary,
  onSelectComparison,
  onFocusArticle,
  onClose,
}: ExploreSessionComparisonProps) {
  const [focusedTransition, setFocusedTransition] = useState<FocusedTransition | null>(null)
  const [stepIndex, setStepIndex] = useState<number | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    containerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  useEffect(() => {
    setStepIndex(null)
    setFocusedTransition(null)
    onFocusArticle(null)
    // Reset the local lane focus only when the compared pair changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primary.id, comparison.id])

  const result = useMemo(
    () => compareRecords(primary, comparison),
    [primary, comparison],
  )
  const primaryLane = useMemo(
    () => buildLane(primary, result.columnCount),
    [primary, result.columnCount],
  )
  const comparisonLane = useMemo(
    () => buildLane(comparison, result.columnCount),
    [comparison, result.columnCount],
  )
  const distances = [...primaryLane, ...comparisonLane]
    .filter((cell) => cell !== null)
    .map((cell) => cell.distance)
    .filter((distance): distance is number => distance !== null)
  const maxDistance = Math.max(1, ...distances)
  const columnCount = result.columnCount

  function stepBack() {
    setStepIndex(stepIndex === null ? 0 : Math.max(0, stepIndex - 1))
  }

  function stepForward() {
    setStepIndex(stepIndex === null
      ? 0
      : Math.min(Math.max(0, columnCount - 1), stepIndex + 1))
  }

  return (
    <div className="explore-session-comparison" ref={containerRef}>
      <section className="panel compare-session-controls" aria-labelledby="explore-compare-title">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">Compare sessions</p>
            <h2 id="explore-compare-title">How do these two sessions differ?</h2>
          </div>
          <button type="button" className="text-button" onClick={onClose}>
            Close comparison
          </button>
        </div>
        <div className="compare-session-selectors">
          <div className="compare-session-field">
            <label className="field-label" htmlFor="explore-compare-primary">
              A · primary session
            </label>
            <select
              id="explore-compare-primary"
              className="session-select"
              value={primary.id}
              onChange={(event) => onSelectPrimary(event.target.value)}
            >
              {records.map((record) => (
                <option key={record.id} value={record.id} disabled={record.id === comparison.id}>
                  {sessionOptionLabel(record)}
                </option>
              ))}
            </select>
          </div>
          <div className="compare-session-field">
            <label className="field-label" htmlFor="explore-compare-comparison">
              B · comparison session
            </label>
            <select
              id="explore-compare-comparison"
              className="session-select"
              value={comparison.id}
              onChange={(event) => onSelectComparison(event.target.value)}
            >
              {records.map((record) => (
                <option key={record.id} value={record.id} disabled={record.id === primary.id}>
                  {sessionOptionLabel(record)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <p className="footnote">
          Both sessions belong to {articleLabel(options, primary.start)} →{' '}
          {articleLabel(options, primary.target)}. Active Explore filters still apply.
        </p>
      </section>

      <ComparisonMetrics primary={primary} comparison={comparison} />

      <section className="panel compare-timeline" aria-labelledby="explore-compare-timeline-title">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">Synchronized action lanes</p>
            <h2 id="explore-compare-timeline-title">Aligned by action index</h2>
          </div>
          <span className="badge">Shared x = action index</span>
        </div>
        <div className="step-controls" aria-label="Synchronized step controls">
          <button type="button" onClick={() => setStepIndex(0)} disabled={columnCount === 0}>
            Start
          </button>
          <button type="button" onClick={stepBack} disabled={columnCount === 0}>
            − Step
          </button>
          <span className="step-readout">
            {stepIndex === null ? 'No step selected' : `Step ${stepIndex + 1} of ${columnCount}`}
          </span>
          <button type="button" onClick={stepForward} disabled={columnCount === 0}>
            Step +
          </button>
          <button
            type="button"
            onClick={() => {
              setStepIndex(null)
              onFocusArticle(null)
              setFocusedTransition(null)
            }}
          >
            Clear
          </button>
        </div>

        <CompareLane
          title="A · primary"
          recordId={primary.id}
          startId={primary.start}
          lane={primaryLane}
          maxDistance={maxDistance}
          options={options}
          sharedArticles={result.sharedArticles}
          focusedArticleId={focusedArticleId}
          focusedTransition={focusedTransition}
          stepIndex={stepIndex}
          onFocusArticle={onFocusArticle}
          onFocusTransition={setFocusedTransition}
          onStep={setStepIndex}
        />
        <CompareLane
          title="B · comparison"
          recordId={comparison.id}
          startId={comparison.start}
          lane={comparisonLane}
          maxDistance={maxDistance}
          options={options}
          sharedArticles={result.sharedArticles}
          focusedArticleId={focusedArticleId}
          focusedTransition={focusedTransition}
          stepIndex={stepIndex}
          onFocusArticle={onFocusArticle}
          onFocusTransition={setFocusedTransition}
          onStep={setStepIndex}
        />
        <p className="footnote">
          Distance bars share one scale across both lanes. Forward, revisit, and back clicks stay
          distinct; “—” means no aligned distance is available.
        </p>
      </section>

      <OverlapPanel
        comparison={result}
        options={options}
        primaryId={primary.id}
        comparisonId={comparison.id}
        focusedArticleId={focusedArticleId}
        focusedTransition={focusedTransition}
        onFocusArticle={onFocusArticle}
        onFocusTransition={setFocusedTransition}
      />
    </div>
  )
}
