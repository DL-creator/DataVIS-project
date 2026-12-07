import { useEffect, useMemo, useRef, useState } from 'react'
import { ExplorePage } from './pages/ExplorePage'
import { OverviewPage } from './pages/OverviewPage'
import { PatternsPage } from './pages/PatternsPage'
import { MatrixPage } from './pages/MatrixPage'
import {
  buildPairCountLookup,
  createArticleOptions,
  findArticleId,
  chooseDefaultPair,
  filterSessionsByPair,
} from './lib/articlePairs'
import {
  DEFAULT_EXPLORE_FILTERS,
  filterSessionRecords,
  findPairCount,
  findShortestRoute,
} from './lib/exploreSessions'
import { suggestComparisonRecord } from './lib/sessionComparison'
import type { AppData, AppPage, ExploreFilters, OverviewFocusRequest, SelectionState, SessionRecord } from './types'

function pageFromHash(hash: string): AppPage {
  if (hash === '#/patterns') {
    return 'patterns'
  }
  if (hash === '#/overview') {
    return 'overview'
  }
  if (hash === '#/matrix') {
    return 'matrix'
  }
  return 'explore'
}

const EMPTY_SELECTION: SelectionState = {
  startId: null,
  targetId: null,
  filters: DEFAULT_EXPLORE_FILTERS,
  primarySessionId: null,
  comparisonSessionId: null,
  focusedArticleId: null,
  stepIndex: null,
}

export default function App() {
  const [data, setData] = useState<AppData | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [page, setPage] = useState<AppPage>(() => pageFromHash(window.location.hash))
  const [selection, setSelection] = useState<SelectionState>(EMPTY_SELECTION)
  const [overviewFocusRequest, setOverviewFocusRequest] = useState<OverviewFocusRequest | null>(null)
  const selectionInitialized = useRef(false)

  useEffect(() => {
    let active = true
    fetch('data/app-data.json')
      .then((response) => {
        if (!response.ok) {
          throw new Error(`Data request failed: ${response.status}`)
        }
        return response.json() as Promise<AppData>
      })
      .then((json) => {
        if (!active) {
          return
        }
        if (json.schemaVersion !== 4) {
          throw new Error(`Unsupported data schema: ${json.schemaVersion}`)
        }
        setData(json)
      })
      .catch((error: unknown) => {
        if (active) {
          setLoadError(error instanceof Error ? error.message : String(error))
        }
      })
    return () => { active = false }
  }, [])

  useEffect(() => {
    function handleHashChange() {
      setPage(pageFromHash(window.location.hash))
    }
    window.addEventListener('hashchange', handleHashChange)
    return () => window.removeEventListener('hashchange', handleHashChange)
  }, [])

  const options = useMemo(
    () => data ? createArticleOptions(data.articles) : [],
    [data],
  )
  const pairCountsIndex = useMemo(
    () => data ? buildPairCountLookup(data.pairCounts) : new Map<string, number>(),
    [data],
  )
  const currentPairCount = useMemo(
    () => data
      ? findPairCount(data.pairCounts, selection.startId, selection.targetId)
      : null,
    [data, selection.startId, selection.targetId],
  )
  const currentRecords = useMemo(
    () => data ? filterSessionsByPair(data.records, selection.startId, selection.targetId) : [],
    [data, selection.startId, selection.targetId],
  )
  const currentRoute = useMemo(
    () => data
      ? findShortestRoute(data.shortestRoutes, selection.startId, selection.targetId)
      : null,
    [data, selection.startId, selection.targetId],
  )
  useEffect(() => {
    if (!data || selectionInitialized.current) {
      return
    }
    const startId = findArticleId(options, 'Bird')
    const targetId = findArticleId(options, 'Great_white_shark')
    const fallback = chooseDefaultPair(options, pairCountsIndex)
    const chosen = startId !== null && targetId !== null && pairCountsIndex.has(`${startId}-${targetId}`)
      ? { startId, targetId }
      : fallback
    if (chosen) {
      setSelection({ ...EMPTY_SELECTION, startId: chosen.startId, targetId: chosen.targetId })
    }
    selectionInitialized.current = true
  }, [data, options, pairCountsIndex])

  function changePair(startId: number | null, targetId: number | null) {
    setSelection((previous) => {
      if (previous.startId === startId && previous.targetId === targetId) {
        return previous
      }
      return {
        ...previous,
        startId,
        targetId,
        primarySessionId: null,
        comparisonSessionId: null,
        focusedArticleId: null,
        stepIndex: null,
      }
    })
  }

  function selectSession(sessionId: string) {
    setSelection((previous) => ({
      ...previous,
      primarySessionId: sessionId,
      comparisonSessionId: previous.comparisonSessionId === sessionId
        ? null
        : previous.comparisonSessionId,
      focusedArticleId: null,
      stepIndex: null,
    }))
  }

  function selectComparisonSession(sessionId: string) {
    setSelection((previous) => ({
      ...previous,
      comparisonSessionId: sessionId === previous.primarySessionId ? null : sessionId,
      focusedArticleId: null,
      stepIndex: null,
    }))
  }

  function sendSessionToCompare(sessionId: string) {
    const record = data?.records.find((candidate) => candidate.id === sessionId)
      ?? currentRecords.find((candidate) => candidate.id === sessionId)
    const pairRecords = record && data
      ? filterSessionsByPair(data.records, record.start, record.target)
      : currentRecords
    const suggested = suggestComparisonRecord(
      filterSessionRecords(pairRecords, selection.filters),
      sessionId,
    )
    setSelection((previous) => ({
      ...previous,
      startId: record?.start ?? previous.startId,
      targetId: record?.target ?? previous.targetId,
      primarySessionId: sessionId,
      comparisonSessionId: suggested?.id ?? null,
      focusedArticleId: null,
      stepIndex: null,
    }))
    navigate('explore')
  }

  function closeComparison() {
    setSelection((previous) => ({ ...previous, comparisonSessionId: null }))
  }

  function sendSessionToExplore(record: SessionRecord) {
    setSelection((previous) => ({
      ...previous,
      startId: record.start,
      targetId: record.target,
      primarySessionId: record.id,
      comparisonSessionId: null,
      focusedArticleId: null,
      stepIndex: null,
    }))
    navigate('explore')
  }

  function sendSessionIdToExplore(sessionId: string) {
    const record = data?.records.find((candidate) => candidate.id === sessionId)
    if (!record) {
      return
    }
    sendSessionToExplore(record)
  }

  function openOverviewArticle(articleId: number) {
    setOverviewFocusRequest({ articleId, transition: null, nonce: Date.now() })
    navigate('overview')
  }

  function openOverviewTransition(source: number, target: number) {
    setOverviewFocusRequest({ articleId: source, transition: { source, target }, nonce: Date.now() })
    navigate('overview')
  }

  function openPairInExplore(startId: number, targetId: number) {
    setSelection((previous) => ({
      ...previous,
      startId,
      targetId,
      primarySessionId: null,
      comparisonSessionId: null,
      focusedArticleId: null,
      stepIndex: null,
    }))
    navigate('explore')
  }

  function changeFilters(filters: ExploreFilters) {
    setSelection((previous) => ({ ...previous, filters }))
  }

  function focusArticle(focusedArticleId: number | null) {
    setSelection((previous) => ({ ...previous, focusedArticleId }))
  }

  function navigate(nextPage: AppPage) {
    const nextHash = `#/${nextPage}`
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash
    }
    setPage(nextPage)
    window.scrollTo(0, 0)
  }

  function clearExploreSelection() {
    setSelection((previous) => ({
      ...previous,
      primarySessionId: null,
      comparisonSessionId: null,
      focusedArticleId: null,
      stepIndex: null,
    }))
  }

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="brand">
          <h1>Wikispeedia</h1>
          <p className="brand-subtitle">
            Inspect routes, compare sessions, and discover statistical patterns.
          </p>
        </div>
        <nav className="page-nav" aria-label="Application pages">
          <a
            href="#/overview"
            className={page === 'overview' ? 'page-nav-link is-active' : 'page-nav-link'}
            aria-current={page === 'overview' ? 'page' : undefined}
            onClick={() => setPage('overview')}
          >
            Overview
          </a>
          <a
            href="#/explore"
            className={page === 'explore' ? 'page-nav-link is-active' : 'page-nav-link'}
            aria-current={page === 'explore' ? 'page' : undefined}
            onClick={() => setPage('explore')}
          >
            Explore
          </a>
          <a
            href="#/matrix"
            className={page === 'matrix' ? 'page-nav-link is-active' : 'page-nav-link'}
            aria-current={page === 'matrix' ? 'page' : undefined}
            onClick={() => setPage('matrix')}
          >
            Matrix
          </a>
          <a
            href="#/patterns"
            className={page === 'patterns' ? 'page-nav-link is-active' : 'page-nav-link'}
            aria-current={page === 'patterns' ? 'page' : undefined}
            onClick={() => setPage('patterns')}
          >
            Patterns
          </a>
        </nav>
      </header>

      <main className="app app-main">
        {loadError ? (
          <p className="error-state">Could not load the application data: {loadError}</p>
        ) : null}

        {!data && !loadError ? (
          <p className="empty-state">Loading Lost in Wikispeedia data…</p>
        ) : null}

        {data ? (
          page === 'explore' ? (
            <ExplorePage
              options={options}
              selection={selection}
              pairCount={currentPairCount}
              pairCounts={data.pairCounts}
              route={currentRoute}
              records={currentRecords}
              articleIdentifiers={data.articles}
              articleOutDegree={data.articleOutDegree}
              articleOutLinks={data.articleOutLinks}
              articleCategories={data.articleCategories}
              articleTextWordCount={data.articleTextWordCount}
              minSupport={data.exploreConfig.minSummarySupport}
              onChangePair={changePair}
              onChangeFilters={changeFilters}
              onFocusArticle={focusArticle}
              onSelectSession={selectSession}
              onSelectComparison={selectComparisonSession}
              onSendSessionToCompare={sendSessionToCompare}
              onClearSelection={clearExploreSelection}
              onCloseComparison={closeComparison}
            />
          ) : page === 'overview' ? (
            <OverviewPage
              options={options}
              allRecords={data.records}
              pairCounts={data.pairCounts}
              quality={data.quality}
              articleOutDegree={data.articleOutDegree}
              focusRequest={overviewFocusRequest}
            />
          ) : page === 'matrix' ? (
            <MatrixPage
              options={options}
              allRecords={data.records}
              articles={data.articles}
              articleOutLinks={data.articleOutLinks}
              articleCategories={data.articleCategories}
              onOpenArticleInOverview={openOverviewArticle}
              onOpenTransitionInOverview={openOverviewTransition}
              onOpenPairInExplore={openPairInExplore}
              onSendSessionToExplore={sendSessionIdToExplore}
              onSendSessionToCompare={sendSessionToCompare}
            />
          ) : (
            <PatternsPage
              options={options}
              records={data.records}
              selection={selection}
              onSendSessionToExplore={sendSessionToExplore}
              onSendSessionToCompare={sendSessionToCompare}
            />
          )
        ) : null}
      </main>
    </div>
  )
}
