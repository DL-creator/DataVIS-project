import { useMemo } from 'react'
import { ExploreFilterPanel } from '../components/ExploreFilterPanel'
import { ExploreStepDiagram } from '../components/ExploreStepDiagram'
import { PairSelector } from '../components/PairSelector'
import { buildExploreStepData } from '../lib/exploreGraph'
import { observedArticleOptions, pairKey } from '../lib/pairs'
import {
  DEFAULT_EXPLORE_FILTERS,
  filterRecords,
  filteredStatusCounts,
} from '../lib/explore'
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
  minSupport,
  onChangePair,
  onChangeFilters,
  onFocusArticle,
  onSelectSession,
  onSendSessionToCompare,
  onClearSelection,
}: ExplorePageProps) {
  const filters = selection.filters

  const filtered = useMemo(() => filterRecords(records, filters), [records, filters])
  const counts = useMemo(() => filteredStatusCounts(filtered), [filtered])
  const hasEnoughSessions = (pairCount?.totalCount ?? 0) >= minSupport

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
        .map((count) => pairKey(count.start, count.target)),
    ),
    [pairCounts],
  )

  function handleChangePair(startId: number | null, targetId: number | null) {
    const valid = startId !== null && targetId !== null
      && observedPairKeys.has(pairKey(startId, targetId))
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

  const stepData = useMemo(() => buildExploreStepData(filtered, {
    minTransitionSessions: filters.minTransitionSessions,
    maxSteps: filters.maxSteps,
    requiredArticleIds,
  }), [filtered, filters.minTransitionSessions, filters.maxSteps, requiredArticleIds])

  return (
    <div className="page-layout explore-layout">
      <section className="explore-controls" aria-label="Selected task and filters">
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
          minSupport={minSupport}
          defaultStepCount={stepData.totalStepCount}
          onChange={onChangeFilters}
          onReset={() => onChangeFilters(DEFAULT_EXPLORE_FILTERS)}
        />
      </section>

      <div className="explore-dashboard explore-graph-dashboard">
        <div className="explore-results">
          <div className="explore-views">
          {filtered.length === 0 && !route ? (
            <section className="panel workspace-placeholder">
              <div className="panel-heading">
                <div>
                  <p className="eyebrow">Observed navigation views</p>
                  <h2>No detailed sessions for this pair</h2>
                </div>
              </div>
              <p>
                {selection.startId === selection.targetId
                  ? 'Choose two different articles to inspect a navigation task.'
                  : 'Choose another start–target combination from the dropdowns.'}
              </p>
            </section>
          ) : (
            <>
              {!hasEnoughSessions ? (
                <p className="callout">
                  Exploratory view: fewer than {minSupport} resolvable sessions are available.
                  Counts may not support reliable pattern claims.
                </p>
              ) : null}
              <ExploreStepDiagram
                data={stepData}
                options={options}
                startId={selection.startId}
                targetId={selection.targetId}
                primarySessionId={selection.primarySessionId}
                focusedArticleId={selection.focusedArticleId}
                onFocusArticle={onFocusArticle}
                onSelectSession={onSelectSession}
                onSendSessionToCompare={onSendSessionToCompare}
                onClearSelection={onClearSelection}
              />
            </>
          )}

          </div>
        </div>
      </div>
    </div>
  )
}
