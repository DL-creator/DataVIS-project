import { useMemo } from 'react'
import { ExploreFilterPanel } from '../components/ExploreFilterPanel'
import { ExploreStepDiagram } from '../components/ExploreStepDiagram'
import { articleLabel } from '../lib/sessionRecords'
import { PairSelector } from '../components/PairSelector'
import { buildNavigationStepData, shortestRouteInfo } from '../lib/navigationGraph'
import { observedArticleOptions, formatPairKey } from '../lib/articlePairs'
import {
  DEFAULT_EXPLORE_FILTERS,
  filterSessionRecords,
  countSessionStatuses,
} from '../lib/exploreSessions'
import type {
  ArticleOption,
  ExploreFilters,
  PairCount,
  SelectionState,
  SessionRecord,
  ShortestRouteReference,
} from '../types'

interface ExplorePageProps {
  options: ArticleOption[]
  selection: SelectionState
  pairCount: PairCount | null
  pairCounts: PairCount[]
  route: ShortestRouteReference | null
  records: SessionRecord[]
  articleIdentifiers: string[]
  articleOutDegree: Array<number | null>
  articleOutLinks: Array<string[] | null>
  articleCategories: Array<string[] | null>
  articleTextWordCount: Array<number | null>
  minSupport: number
  onChangePair: (startId: number | null, targetId: number | null) => void
  onChangeFilters: (filters: ExploreFilters) => void
  onFocusArticle: (articleId: number | null) => void
  onSelectSession: (sessionId: string) => void
  onSendSessionToCompare: (sessionId: string) => void
  onClearSelection: () => void
}

export function ExplorePage({
  options,
  selection,
  pairCount,
  pairCounts,
  route,
  records,
  articleIdentifiers,
  articleOutDegree,
  articleOutLinks,
  articleCategories,
  articleTextWordCount,
  minSupport,
  onChangePair,
  onChangeFilters,
  onFocusArticle,
  onSelectSession,
  onSendSessionToCompare,
  onClearSelection,
}: ExplorePageProps) {
  const filters = selection.filters

  const filtered = useMemo(() => filterSessionRecords(records, filters), [records, filters])
  const counts = useMemo(() => countSessionStatuses(filtered), [filtered])
  const hasEnoughSessions = filtered.length >= minSupport
  const routeInfo = useMemo(
    () => shortestRouteInfo(route, pairCount),
    [route, pairCount],
  )

  const startOptions = useMemo(
    () => observedArticleOptions(options, pairCounts, 'start', selection.targetId),
    [options, pairCounts, selection.targetId],
  )
  const targetOptions = useMemo(
    () => observedArticleOptions(options, pairCounts, 'target', selection.startId),
    [options, pairCounts, selection.startId],
  )
  const observedPairKeys = useMemo(
    () => new Set(
      pairCounts
        .filter((count) => count.totalCount > 0)
        .map((count) => formatPairKey(count.start, count.target)),
    ),
    [pairCounts],
  )

  function handleChangePair(startId: number | null, targetId: number | null) {
    const valid = startId !== null && targetId !== null
      && observedPairKeys.has(formatPairKey(startId, targetId))
    if (startId !== null && targetId !== null && !valid) {
      if (startId !== selection.startId) {
        onChangePair(startId, null)
      } else if (targetId !== selection.targetId) {
        onChangePair(null, targetId)
      }
      return
    }
    onChangePair(startId, targetId)
  }

  const requiredArticleIds = useMemo(() => [
    selection.startId ?? -1,
    selection.targetId ?? -1,
    ...(route?.articleIds ?? []),
  ], [selection.startId, selection.targetId, route])

  const outDegreeDomainMax = useMemo(
    () => articleOutDegree.reduce<number>((maximum, degree) => (
      typeof degree === 'number' && Number.isFinite(degree)
        ? Math.max(maximum, degree)
        : maximum
    ), 0),
    [articleOutDegree],
  )

  const stepData = useMemo(() => buildNavigationStepData(filtered, {
    minTransitionSessions: filters.minTransitionSessions,
    maxSteps: filters.maxSteps,
    requiredArticleIds,
    outDegreeByArticle: articleOutDegree,
  }), [filtered, filters.minTransitionSessions, filters.maxSteps, requiredArticleIds, articleOutDegree])

  function describeEmptyState(): { title: string; body: string; canReset?: boolean } {
    if (selection.startId === null || selection.targetId === null) {
      return {
        title: 'Choose a start and a target article',
        body: 'Pick both above to see how people navigated between them.',
      }
    }
    if (selection.startId === selection.targetId) {
      return {
        title: 'Choose two different articles',
        body: 'A navigation task needs a start and a target that differ.',
      }
    }
    if (records.length === 0) {
      return {
        title: 'No recorded sessions for this pair',
        body: 'Try another start and target combination.',
      }
    }
    return {
      title: 'No sessions match these filters',
      body: 'Loosen the filters, or reset them to see every session for this pair.',
      canReset: true,
    }
  }

  const emptyState = filtered.length === 0 && !route ? describeEmptyState() : null

  const routeBadge = routeInfo.status === 'verified'
    ? `${routeInfo.distance ?? '—'} ${routeInfo.distance === 1 ? 'click' : 'clicks'}`
    : routeInfo.status === 'unreachable'
      ? 'No directed route'
      : 'Route failed verification'

  return (
    <div className="page-layout explore-layout">
      <section className="explore-controls" aria-label="Task and filters">
        <PairSelector
          options={options}
          startOptions={startOptions}
          targetOptions={targetOptions}
          showSwap={false}
          selection={selection}
          pairCount={pairCount}
          onChange={handleChangePair}
        />

        <ExploreFilterPanel
          filters={filters}
          filteredTotal={counts.total}
          filteredFinished={counts.finished}
          filteredUnfinished={counts.unfinished}
          defaultStepCount={stepData.totalStepCount}
          onChange={onChangeFilters}
          onReset={() => onChangeFilters(DEFAULT_EXPLORE_FILTERS)}
        />
      </section>

      <div className="explore-dashboard explore-graph-dashboard">
        <div className="explore-results">
          <div className="explore-views">
            {emptyState ? (
              <section className="panel workspace-placeholder">
                <div className="panel-heading">
                  <h2>{emptyState.title}</h2>
                </div>
                <p>{emptyState.body}</p>
                {emptyState.canReset ? (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => onChangeFilters(DEFAULT_EXPLORE_FILTERS)}
                  >
                    Reset filters
                  </button>
                ) : null}
              </section>
            ) : (
              <>
                {!hasEnoughSessions ? (
                  <p className="callout">
                    Fewer than {minSupport} sessions match, so treat patterns here as exploratory.
                  </p>
                ) : null}

                <ExploreStepDiagram
                  data={stepData}
                  options={options}
                  records={filtered}
                  startId={selection.startId}
                  targetId={selection.targetId}
                  primarySessionId={selection.primarySessionId}
                  focusedArticleId={selection.focusedArticleId}
                  statusFilter={filters.statuses}
                  outDegreeDomainMax={outDegreeDomainMax}
                  articleIdentifiers={articleIdentifiers}
                  articleOutLinks={articleOutLinks}
                  articleCategories={articleCategories}
                  articleTextWordCount={articleTextWordCount}
                  onFocusArticle={onFocusArticle}
                  onSelectSession={onSelectSession}
                  onSendSessionToCompare={onSendSessionToCompare}
                  onClearSelection={onClearSelection}
                />

                {routeInfo.status !== 'missing' ? (
                  <section className="panel explore-route-reference" aria-labelledby="explore-route-title">
                    <div className="panel-heading">
                      <div>
                        <h2 id="explore-route-title">Shortest route</h2>
                        <p className="subtle">A reference for comparison, not a recorded session.</p>
                      </div>
                      <span className={routeInfo.status === 'verified' ? 'badge badge-good' : 'badge'}>
                        {routeBadge}
                      </span>
                    </div>

                    {routeInfo.status === 'verified' ? (
                      <ol className="shortest-route-sequence">
                        {routeInfo.articleIds.map((articleId, index) => (
                          <li key={`${index}-${articleId}`}>
                            <span className="shortest-route-index">{index}</span>
                            <span>{articleLabel(options, articleId)}</span>
                          </li>
                        ))}
                      </ol>
                    ) : null}

                    <p className={routeInfo.status === 'mismatch' ? 'callout' : 'footnote'}>
                      {routeInfo.note}
                    </p>
                  </section>
                ) : null}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
