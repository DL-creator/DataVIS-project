import { useEffect, useMemo, useState } from 'react'
import { CompareLane } from '../components/CompareLane'
import { ComparisonMetrics } from '../components/ComparisonMetrics'
import { OverlapPanel } from '../components/OverlapPanel'
import { PairSelector } from '../components/PairSelector'
import { SuggestedPairs } from '../components/SuggestedPairs'
import { DEFAULT_EXPLORE_FILTERS } from '../lib/exploreSessions'
import {
  buildLane,
  compareRecords,
  suggestComparisonRecord,
} from '../lib/sessionComparison'
import type {
  AppPage,
  ArticleOption,
  ExploreFilters,
  FocusedTransition,
  PairCount,
  SelectionState,
  SessionRecord,
  ShortestRouteReference,
  SuggestedPair,
} from '../types'
import { articleLabel } from '../lib/sessionRecords'

interface ComparePageProps {
  options: ArticleOption[]
  selection: SelectionState
  pairCount: PairCount | null
  route: ShortestRouteReference | null
  records: SessionRecord[]
  comparisonRecords: SessionRecord[]
  suggestions: SuggestedPair[]
  onChangePair: (startId: number | null, targetId: number | null) => void
  onChangeFilters: (filters: ExploreFilters) => void
  onNavigate: (page: AppPage) => void
  onSelectSession: (sessionId: string) => void
  onSelectComparison: (sessionId: string) => void
  onFocusArticle: (articleId: number | null) => void
  onChangeStepIndex: (stepIndex: number | null) => void
}

function sessionPairLabel(record: SessionRecord, options: ArticleOption[]): string {
  return `${articleLabel(options, record.start)} → ${articleLabel(options, record.target)}`
}

function sessionOptionLabel(
  record: SessionRecord,
  options: ArticleOption[],
  includePair = false,
): string {
  const base = `${record.id} · ${record.status} · ${record.rawLength} actions · ${record.backClicks} back`
  return includePair ? `${base} · ${sessionPairLabel(record, options)}` : base
}

function describeFilters(filters: ExploreFilters): string[] {
  const statuses = filters.statuses.length === 2
    ? 'all statuses'
    : filters.statuses.join(' / ')
  const length = filters.minSteps === null && filters.maxSteps === null
    ? 'any steps'
    : filters.minSteps === null
      ? `≤ ${filters.maxSteps} steps`
      : filters.maxSteps === null
        ? `≥ ${filters.minSteps} steps`
        : `${filters.minSteps}–${filters.maxSteps} steps`
  const backtracking = filters.backtracking === 'all'
    ? 'any backtracking'
    : filters.backtracking === 'with'
      ? 'with back clicks'
      : 'without back clicks'
  return [statuses, length, backtracking]
}

export function ComparePage({
  options,
  selection,
  pairCount,
  route,
  records,
  comparisonRecords,
  suggestions,
  onChangePair,
  onChangeFilters,
  onNavigate,
  onSelectSession,
  onSelectComparison,
  onFocusArticle,
  onChangeStepIndex,
}: ComparePageProps) {
  const [focusedTransition, setFocusedTransition] = useState<FocusedTransition | null>(null)
  const [showRoute, setShowRoute] = useState(false)
  const stepIndex = selection.stepIndex
  const focusedArticleId = selection.focusedArticleId

  const crossPairComparison = records.length < 2
  const comparisonPool = useMemo(
    () => crossPairComparison ? comparisonRecords : records,
    [crossPairComparison, comparisonRecords, records],
  )
  const primary = records.find((record) => record.id === selection.primarySessionId) ?? null
  const chosenComparison = comparisonPool.find(
    (record) => record.id === selection.comparisonSessionId && record.id !== primary?.id,
  ) ?? null
  const suggested = useMemo(
    () => suggestComparisonRecord(comparisonPool, primary?.id ?? null),
    [comparisonPool, primary?.id],
  )
  const comparison = chosenComparison ?? suggested

  useEffect(() => {
    if (!primary && records.length > 0) {
      onSelectSession(records[0].id)
    }
  }, [primary, records, onSelectSession])

  useEffect(() => {
    if (primary && !chosenComparison && suggested) {
      onSelectComparison(suggested.id)
    }
  }, [primary, chosenComparison, suggested, onSelectComparison])

  useEffect(() => {
    onChangeStepIndex(null)
    onFocusArticle(null)
    setFocusedTransition(null)
  }, [primary?.id, comparison?.id])

  const comparisonResult = primary && comparison ? compareRecords(primary, comparison) : null
  const primaryLane = primary && comparisonResult
    ? buildLane(primary, comparisonResult.columnCount)
    : []
  const comparisonLane = comparison && comparisonResult
    ? buildLane(comparison, comparisonResult.columnCount)
    : []
  const distances = [...primaryLane, ...comparisonLane]
    .filter((cell) => cell !== null)
    .map((cell) => cell.distance)
    .filter((distance): distance is number => distance !== null)
  const maxDistance = Math.max(1, ...distances)
  const columnCount = comparisonResult?.columnCount ?? 0

  const stepBack = () => onChangeStepIndex(stepIndex === null
    ? 0
    : Math.max(0, stepIndex - 1))
  const stepForward = () => onChangeStepIndex(stepIndex === null
    ? 0
    : Math.min(Math.max(0, columnCount - 1), stepIndex + 1))

  return (
    <div className="page-layout compare-layout">
      <section className="page-intro">
        <p className="eyebrow">Compare</p>
        <h1>Compare two navigation sessions</h1>
        <p>
          Same-pair sessions, aligned action indices, shared remaining-distance scale, and
          synchronized article highlights for overlap and divergence.
        </p>
      </section>

      <div className="compare-dashboard">
        <aside className="compare-sidebar" aria-label="Comparison inputs">
          <PairSelector
            options={options}
            selection={selection}
            pairCount={pairCount}
            onChange={onChangePair}
          />

          <section className="panel compare-session-panel" aria-labelledby="session-input-title">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">C1</p>
                <h2 id="session-input-title">Session inputs</h2>
              </div>
              <span className="badge">{crossPairComparison ? 'Cross-pair B' : 'Same pair'}</span>
            </div>
            <label className="field-label" htmlFor="compare-primary">A · primary session</label>
            <select
              id="compare-primary"
              className="session-select"
              value={primary?.id ?? ''}
              disabled={records.length === 0}
              onChange={(event) => onSelectSession(event.target.value)}
            >
              {records.length === 0 ? <option value="">No detailed sessions</option> : null}
              {records.map((record) => (
                <option key={record.id} value={record.id} disabled={record.id === comparison?.id}>
                  {sessionOptionLabel(record, options)}
                </option>
              ))}
            </select>

            <label className="field-label" htmlFor="compare-comparison">B · comparison session</label>
            <select
              id="compare-comparison"
              className="session-select"
              value={comparison?.id ?? ''}
              disabled={comparisonPool.length < 2}
              onChange={(event) => onSelectComparison(event.target.value)}
            >
              {comparisonPool.length < 2 ? <option value="">Need two sessions</option> : null}
              {comparisonPool.map((record) => (
                <option key={record.id} value={record.id} disabled={record.id === primary?.id}>
                  {sessionOptionLabel(record, options, crossPairComparison)}
                </option>
              ))}
            </select>

            {comparisonPool.length < 2 ? (
              <p className="callout">
                At least two detailed sessions are needed for this task. Choose a higher-support
                pair or return to Explore.
              </p>
            ) : crossPairComparison ? (
              <p className="callout">
                This pair has only one detailed session, so B was suggested from another pair to keep
                the Compare handoff usable. Distance comparisons are descriptive, not same-pair.
              </p>
            ) : (
              <p className="callout">
                B was suggested by strongest available contrast: more back clicks, longer path, or
                higher excess where defined.
              </p>
            )}
            <button type="button" className="secondary-button" onClick={() => onNavigate('explore')}>
              Back to Explore
            </button>
          </section>

          <section className="panel carried-filters" aria-labelledby="carried-filters-title">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Carried from Explore</p>
                <h2 id="carried-filters-title">Active filters</h2>
              </div>
              <button
                type="button"
                className="text-button"
                onClick={() => onChangeFilters(DEFAULT_EXPLORE_FILTERS)}
              >
                Reset
              </button>
            </div>
            <div className="overlap-chips">
              {describeFilters(selection.filters).map((label) => (
                <span className="overlap-chip is-static" key={label}>{label}</span>
              ))}
            </div>
            <p className="footnote">
              Returning to Explore preserves these filters with the originating pair.
            </p>
          </section>

          <SuggestedPairs
            suggestions={suggestions}
            selection={selection}
            onSelect={onChangePair}
          />
        </aside>

        <div className="compare-results">
          {primary && comparison && comparisonResult ? (
            <>
              <p className="callout compare-handoff-note">
                Comparing <strong>{primary.id}</strong> with <strong>{comparison.id}</strong>
                {crossPairComparison ? ' using a cross-pair fallback' : ''}.
              </p>
              <ComparisonMetrics primary={primary} comparison={comparison} />

              <section className="panel compare-timeline" aria-labelledby="compare-timeline-title">
                <div className="panel-heading">
                  <div>
                    <p className="eyebrow">C2 / C4 / C6</p>
                    <h2 id="compare-timeline-title">Synchronized action lanes</h2>
                  </div>
                  <div className="heading-actions">
                    <span className="badge">Shared x = action index</span>
                    <button
                      type="button"
                      className={showRoute ? 'secondary-button is-active' : 'secondary-button'}
                      disabled={!route}
                      onClick={() => setShowRoute((current) => !current)}
                    >
                      {!route
                        ? 'No route reference'
                        : showRoute
                          ? 'Hide shortest route'
                          : 'Show one shortest route'}
                    </button>
                  </div>
                </div>

                <div className="step-controls" aria-label="Synchronized step controls">
                  <button type="button" onClick={() => onChangeStepIndex(0)} disabled={columnCount === 0}>
                    Start
                  </button>
                  <button type="button" onClick={stepBack} disabled={columnCount === 0}>
                    − Step
                  </button>
                  <span className="step-readout">
                    {stepIndex === null
                      ? 'No step selected'
                      : `Step ${stepIndex + 1} of ${columnCount}`}
                  </span>
                  <button type="button" onClick={stepForward} disabled={columnCount === 0}>
                    Step +
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onChangeStepIndex(null)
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
                  sharedArticles={comparisonResult.sharedArticles}
                  focusedArticleId={focusedArticleId}
                  focusedTransition={focusedTransition}
                  stepIndex={stepIndex}
                  onFocusArticle={onFocusArticle}
                  onFocusTransition={setFocusedTransition}
                  onStep={onChangeStepIndex}
                />
                <CompareLane
                  title="B · comparison"
                  recordId={comparison.id}
                  startId={comparison.start}
                  lane={comparisonLane}
                  maxDistance={maxDistance}
                  options={options}
                  sharedArticles={comparisonResult.sharedArticles}
                  focusedArticleId={focusedArticleId}
                  focusedTransition={focusedTransition}
                  stepIndex={stepIndex}
                  onFocusArticle={onFocusArticle}
                  onFocusTransition={setFocusedTransition}
                  onStep={onChangeStepIndex}
                />

                <p className="footnote">
                  Distance bars share one scale across both lanes. Forward, revisit, and back clicks
                  stay distinct; “—” means no aligned distance is available.
                </p>
              </section>

              {showRoute && route ? (
                <section className="panel route-reference" aria-labelledby="route-reference-title">
                  <div className="panel-heading">
                    <div>
                      <p className="eyebrow">C7 · optional reference</p>
                      <h2 id="route-reference-title">One shortest route</h2>
                    </div>
                    <span className="badge">
                      {route.verification === 'verified'
                        ? `BFS verified · distance ${route.distance ?? '—'}`
                        : 'No directed route'}
                    </span>
                  </div>
                  <div className="overlap-chips">
                    {route.articleIds.map((articleId, index) => (
                      <button
                        type="button"
                        key={`${index}-${articleId}`}
                        className={articleId === focusedArticleId ? 'overlap-chip is-focused' : 'overlap-chip'}
                        onClick={() => onFocusArticle(articleId)}
                      >
                        {articleLabel(options, articleId)}
                      </button>
                    ))}
                  </div>
                  <p className="footnote">
                    This BFS route is verified against the distance matrix. Other shortest routes
                    may exist; this is a reference, never an observed route or a substitute for
                    either session.
                  </p>
                </section>
              ) : null}

              <OverlapPanel
                comparison={comparisonResult}
                options={options}
                primaryId={primary.id}
                comparisonId={comparison.id}
                focusedArticleId={focusedArticleId}
                focusedTransition={focusedTransition}
                onFocusArticle={onFocusArticle}
                onFocusTransition={setFocusedTransition}
              />
            </>
          ) : (
            <section className="panel workspace-placeholder">
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">Iteration 4 workspace</p>
                  <h2>Choose two same-pair sessions</h2>
                </div>
              </div>
              <p>
                Detailed records are only exported for high-support pairs. Use the suggested pairs
                or return to Explore to inspect a task with enough sessions.
              </p>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
