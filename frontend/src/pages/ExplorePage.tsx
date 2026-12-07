import { useEffect, useMemo, useState } from 'react'
import { ExploreFilterPanel } from '../components/ExploreFilterPanel'
import type { FilterPanelNote } from '../components/ExploreFilterPanel'
import { ExploreStepDiagram } from '../components/ExploreStepDiagram'
import { ExploreSessionComparison } from '../components/ExploreSessionComparison'
import { articleLabel } from '../lib/sessionRecords'
import { PairSelector } from '../components/PairSelector'
import { buildNavigationStepData, shortestRouteInfo } from '../lib/navigationGraph'
import { buildLinkGraph } from '../lib/shortestPath'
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

export interface SelectedOccurrence {
  key: string
  step: number
  articleId: number
}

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
  onSelectComparison: (sessionId: string) => void
  onSendSessionToCompare: (sessionId: string) => void
  onClearSelection: () => void
  onCloseComparison: () => void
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
  onSelectComparison,
  onSendSessionToCompare,
  onClearSelection,
  onCloseComparison,
}: ExplorePageProps) {
  const filters = selection.filters
  const [controlsOpen, setControlsOpen] = useState(true)
  const [selectedOccurrences, setSelectedOccurrences] = useState<SelectedOccurrence[]>([])
  const [inspectedRouteSessionId, setInspectedRouteSessionId] = useState<string | null>(null)

  const filtered = useMemo(() => filterSessionRecords(records, filters), [records, filters])
  const counts = useMemo(() => countSessionStatuses(filtered), [filtered])
  const primaryRecord = useMemo(
    () => filtered.find((record) => record.id === selection.primarySessionId) ?? null,
    [filtered, selection.primarySessionId],
  )
  const comparisonRecord = useMemo(
    () => filtered.find((record) => record.id === selection.comparisonSessionId) ?? null,
    [filtered, selection.comparisonSessionId],
  )

  useEffect(() => {
    setSelectedOccurrences([])
    setInspectedRouteSessionId(null)
  }, [selection.startId, selection.targetId])

  useEffect(() => {
    const validKeys = new Set(filtered.map((record) => record.id))
    setInspectedRouteSessionId((current) => current && validKeys.has(current) ? current : null)
  }, [filtered])
  const hasEnoughSessions = filtered.length >= minSupport
  const routeInfo = useMemo(
    () => shortestRouteInfo(route, pairCount),
    [route, pairCount],
  )
  const linkGraph = useMemo(
    () => buildLinkGraph(articleIdentifiers, articleOutLinks),
    [articleIdentifiers, articleOutLinks],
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
    ...selectedOccurrences.map((o) => o.articleId),
  ], [selection.startId, selection.targetId, route, selectedOccurrences])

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

  // matching session ids are computed inside the diagram from selected occurrences + node session sets.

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

  // The filter notes summarise the shortest distance; the full route is available from the graph toolbar.
  const notes: FilterPanelNote[] = []
  if (routeInfo.status === 'verified') {
    const distance = routeInfo.distance
    notes.push({
      label: `Shortest: ${distance ?? '—'} ${distance === 1 ? 'click' : 'clicks'}`,
      tone: 'good',
      title: routeInfo.note,
    })
  } else if (routeInfo.status === 'unreachable') {
    notes.push({ label: 'No directed route', tone: 'neutral', title: routeInfo.note })
  } else if (routeInfo.status === 'mismatch') {
    notes.push({ label: 'Route failed verification', tone: 'warn', title: routeInfo.note })
  } else if (pairCount?.initialDistance != null) {
    notes.push({
      label: `Shortest: ${pairCount.initialDistance} ${pairCount.initialDistance === 1 ? 'click' : 'clicks'}`,
      tone: 'neutral',
    })
  }
  if (!emptyState && !hasEnoughSessions) {
    notes.push({
      label: `Under ${minSupport} sessions: exploratory`,
      tone: 'warn',
      title: `Fewer than ${minSupport} sessions match, so treat patterns here as exploratory.`,
    })
  }

  // An unfinished task selection can't be hidden: the user has to be able to pick a pair.
  const showControls = controlsOpen || emptyState !== null
  const normalizeFilters = (value: ExploreFilters) => JSON.stringify({
    ...value,
    minTransitionSessions: 0,
    statuses: [...value.statuses].sort(),
  })
  const filtersActive = normalizeFilters(filters) !== normalizeFilters(DEFAULT_EXPLORE_FILTERS)

  return (
    <div className="page-layout explore-layout">
      {!showControls ? (
        <section className="explore-summary-strip" aria-label="Current task and filters">
          <span className="explore-summary-task">
            {selection.startId !== null ? articleLabel(options, selection.startId) : '—'}
            {' → '}
            {selection.targetId !== null ? articleLabel(options, selection.targetId) : '—'}
          </span>
          <span>
            {counts.total.toLocaleString()} {counts.total === 1 ? 'session' : 'sessions'}
            {' · '}{counts.finished.toLocaleString()} finished
            {' · '}{counts.unfinished.toLocaleString()} unfinished
          </span>
          {notes.map((note) => (
            <span key={note.label} className={`filter-note is-${note.tone}`} title={note.title}>
              {note.label}
            </span>
          ))}
          {filtersActive ? <span className="filter-note is-warn">Filters active</span> : null}
          <button type="button" className="text-button" onClick={() => setControlsOpen(true)}>Edit</button>
        </section>
      ) : (
      <section className="explore-controls" aria-label="Task and filters">
        <PairSelector
          options={options}
          startOptions={startOptions}
          targetOptions={targetOptions}
          showSwap={false}
          compact
          selection={selection}
          pairCount={pairCount}
          onChange={handleChangePair}
        />

        <ExploreFilterPanel
          filters={filters}
          filteredTotal={counts.total}
          filteredFinished={counts.finished}
          filteredUnfinished={counts.unfinished}
          pairTotal={pairCount?.totalCount ?? null}
          defaultStepCount={stepData.totalStepCount}
          notes={notes}
          onChange={onChangeFilters}
          onReset={() => onChangeFilters(DEFAULT_EXPLORE_FILTERS)}
        />
      </section>
      )}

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
                  controlsOpen={showControls}
                  onToggleControls={() => setControlsOpen((open) => !open)}
                  minTransitionSessions={filters.minTransitionSessions}
                  onChangeMinTransitionSessions={(minTransitionSessions) => onChangeFilters({
                    ...filters,
                    minTransitionSessions,
                  })}
                  articleIdentifiers={articleIdentifiers}
                  articleOutLinks={articleOutLinks}
                  articleCategories={articleCategories}
                  articleTextWordCount={articleTextWordCount}
                  linkGraph={linkGraph}
                  selectedOccurrences={selectedOccurrences}
                  onChangeSelectedOccurrences={setSelectedOccurrences}
                  inspectedRouteSessionId={inspectedRouteSessionId}
                  onInspectRoute={setInspectedRouteSessionId}
                  onFocusArticle={onFocusArticle}
                  onSelectSession={onSelectSession}
                  onSendSessionToCompare={onSendSessionToCompare}
                  onClearSelection={() => { setSelectedOccurrences([]); setInspectedRouteSessionId(null); onClearSelection() }}
                />
                {primaryRecord && comparisonRecord ? (
                  <ExploreSessionComparison
                    options={options}
                    records={filtered}
                    primary={primaryRecord}
                    comparison={comparisonRecord}
                    focusedArticleId={selection.focusedArticleId}
                    onSelectPrimary={onSelectSession}
                    onSelectComparison={onSelectComparison}
                    onFocusArticle={onFocusArticle}
                    onClose={onCloseComparison}
                  />
                ) : null}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
