import { useEffect, useMemo, useRef, useState } from 'react'
import { drag, forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, select, zoom } from 'd3'
import type { SimulationLinkDatum, SimulationNodeDatum, ZoomBehavior, D3ZoomEvent } from 'd3'
import { ArticleSelect } from '../components/ArticleSelect'
import { articleLabel } from '../lib/sessionRecords'
import { buildArticleRanking, buildOverviewGraph, edgeMetricValue } from '../lib/overviewGraph'
import type { Direction, OutcomeFilter, OverviewConfig, OverviewScope, TransitionMetric } from '../lib/overviewGraph'
import type { ArticleOption, OverviewFocusRequest, PairCount, QualityCounts, SessionRecord } from '../types'

interface Props {
  options: ArticleOption[]
  allRecords: SessionRecord[]
  pairCounts: PairCount[]
  quality: QualityCounts
  articleOutDegree: Array<number | null>
  focusRequest?: OverviewFocusRequest | null
}

interface SimNode extends SimulationNodeDatum { articleId: number; sessionCount: number; visitCount: number }
interface SimLink extends SimulationLinkDatum<SimNode> { key: string; sourceId: number; targetId: number; occurrences: number; sessionCount: number }

type RankingMetric = 'intermediateVisits' | 'totalVisits' | 'uniqueSessions' | 'backtrackCount' | 'backtrackRate' | 'revisitCount' | 'revisitRate' | 'startCount' | 'targetCount' | 'unfinishedEndpointCount'

const RANKING_OPTIONS: { value: RankingMetric; label: string; rate?: boolean }[] = [
  { value: 'intermediateVisits', label: 'Intermediate visits' },
  { value: 'uniqueSessions', label: 'Unique visiting sessions' },
  { value: 'totalVisits', label: 'Total visits' },
  { value: 'backtrackCount', label: 'Backtracking count' },
  { value: 'backtrackRate', label: 'Backtracking rate', rate: true },
  { value: 'revisitCount', label: 'Revisit count' },
  { value: 'revisitRate', label: 'Revisit rate', rate: true },
  { value: 'startCount', label: 'Start frequency' },
  { value: 'targetCount', label: 'Target frequency' },
  { value: 'unfinishedEndpointCount', label: 'Unfinished endpoint frequency' },
]

const VIEW_W = 1100
const VIEW_H = 680
const MIN_R = 4
const MAX_R = 26

function nodeR(v: number, max: number): number { return MIN_R + (MAX_R - MIN_R) * Math.sqrt(v / Math.max(1, max)) }
function edgeW(v: number, max: number): number { return 0.6 + 5.5 * Math.sqrt(v / Math.max(1, max)) }

export function OverviewPage({ options, allRecords, pairCounts, quality, articleOutDegree, focusRequest }: Props) {
  const [scope, setScope] = useState<OverviewScope>('global')
  const [selectedArticleId, setSelectedArticleId] = useState<number | null>(null)
  const [direction, setDirection] = useState<Direction>('both')
  const [outcome, setOutcome] = useState<OutcomeFilter>('all')
  const [transitionMetric, setTransitionMetric] = useState<TransitionMetric>('sessions')
  const [minTransition, setMinTransition] = useState(10)
  const [maxNodes, setMaxNodes] = useState(80)
  const neighborhoodDepth = 1
  const [filterPanelOpen, setFilterPanelOpen] = useState(false)
  const [rankingOpen, setRankingOpen] = useState(false)
  const [rankingMetric, setRankingMetric] = useState<RankingMetric>('intermediateVisits')
  const [hoveredNode, setHoveredNode] = useState<number | null>(null)
  const [hoveredEdge, setHoveredEdge] = useState<string | null>(null)
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null)

  const svgRef = useRef<SVGSVGElement | null>(null)
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null)
  const posRef = useRef<Map<number, { x: number; y: number }>>(new Map())

  const config: OverviewConfig = useMemo(() => ({
    scope, selectedArticleId, direction, outcome, minTransition, transitionMetric, maxNodes, neighborhoodDepth,
  }), [scope, selectedArticleId, direction, outcome, minTransition, transitionMetric, maxNodes, neighborhoodDepth])

  const graph = useMemo(() => buildOverviewGraph(allRecords, config, articleOutDegree), [allRecords, config, articleOutDegree])
  const ranking = useMemo(() => buildArticleRanking(allRecords, config), [allRecords, config])

  const histogram = useMemo(() => {
    const values = graph.edges.map((e) => edgeMetricValue(e, transitionMetric))
    const maxV = Math.max(1, ...values)
    const bins = 20
    const counts = Array.from({ length: bins }, () => 0)
    for (const v of values) {
      const idx = Math.min(bins - 1, Math.floor(((v - 1) / Math.max(1, maxV)) * bins))
      counts[idx] += 1
    }
    return { counts, maxV, maxCount: Math.max(1, ...counts), total: values.length }
  }, [graph, transitionMetric])

  const nodeMax = useMemo(() => Math.max(1, ...graph.nodes.map((n) => n.sessionCount)), [graph])
  const edgeMax = useMemo(() => Math.max(1, ...graph.edges.map((e) => edgeMetricValue(e, transitionMetric))), [graph, transitionMetric])

  const selectedNode = useMemo(() => graph.nodes.find((n) => n.articleId === selectedArticleId) ?? null, [graph, selectedArticleId])
  const selectedEdgeObj = useMemo(() => graph.edges.find((e) => e.key === selectedEdge) ?? null, [graph, selectedEdge])

  const ranked = useMemo(() => {
    const rows = [...ranking]
    rows.sort((a, b) => (b[rankingMetric] as number) - (a[rankingMetric] as number) || a.articleId - b.articleId)
    return rows.slice(0, 200)
  }, [ranking, rankingMetric])
  const rankMax = useMemo(() => Math.max(1, ...ranked.map((r) => r[rankingMetric] as number)), [ranked, rankingMetric])
  const isRate = RANKING_OPTIONS.find((o) => o.value === rankingMetric)?.rate

  const distinctPairs = pairCounts.length
  const activeSelectionInGraph = selectedArticleId !== null && graph.nodes.some((n) => n.articleId === selectedArticleId)

  useEffect(() => {
    if (!focusRequest) {
      return
    }
    if (focusRequest.articleId !== undefined) {
      setSelectedArticleId(focusRequest.articleId ?? null)
    }
    if (focusRequest.transition) {
      setSelectedEdge(`${focusRequest.transition.source}->${focusRequest.transition.target}`)
    } else {
      setSelectedEdge(null)
    }
  }, [focusRequest])

  useEffect(() => {
    const svgEl = svgRef.current
    if (!svgEl) return
    const svg = select(svgEl)
    svg.selectAll('*').remove()
    const defs = svg.append('defs')
    defs.append('marker').attr('id', 'ov-arrow').attr('viewBox', '0 -2 4 4').attr('refX', 1.5).attr('refY', 0)
      .attr('markerWidth', 3).attr('markerHeight', 3).attr('orient', 'auto')
      .append('path').attr('d', 'M0,-2L3,0L0,2').attr('fill', '#7b8a96')
    defs.append('marker').attr('id', 'ov-arrow-hi').attr('viewBox', '0 -2 4 4').attr('refX', 1.5).attr('refY', 0)
      .attr('markerWidth', 3).attr('markerHeight', 3).attr('orient', 'auto')
      .append('path').attr('d', 'M0,-2L3,0L0,2').attr('fill', '#1f5d87')

    const root = svg.append('g').attr('class', 'ov-root')
    const zoomBehavior: ZoomBehavior<SVGSVGElement, unknown> = zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.15, 5])
      .on('zoom', (event: D3ZoomEvent<SVGSVGElement, unknown>) => { root.attr('transform', String(event.transform)) })
    svg.call(zoomBehavior)
    zoomRef.current = zoomBehavior

    const nodes: SimNode[] = graph.nodes.map((n) => {
      const prev = posRef.current.get(n.articleId)
      const baseX = prev?.x ?? VIEW_W / 2
      const baseY = prev?.y ?? VIEW_H / 2
      // For new nodes without previous position, position near connected neighbors
      if (!prev) {
        const neighborEdge = graph.edges.find((e: any) => e.source === n.articleId || e.target === n.articleId)
        if (neighborEdge) {
          const neighborId = neighborEdge.source === n.articleId ? neighborEdge.target : neighborEdge.source
          const neighborPos = posRef.current.get(neighborId)
          if (neighborPos) {
            return { articleId: n.articleId, sessionCount: n.sessionCount, visitCount: n.visitCount, x: neighborPos.x, y: neighborPos.y }
          }
        }
      }
      return { articleId: n.articleId, sessionCount: n.sessionCount, visitCount: n.visitCount, x: baseX + (Math.random() - 0.5) * 80, y: baseY + (Math.random() - 0.5) * 80 }
    })
    const nodeById = new Map(nodes.map((n) => [n.articleId, n]))
    const links: SimLink[] = graph.edges.flatMap((e) => {
      const s = nodeById.get(e.source); const t = nodeById.get(e.target)
      if (!s || !t) return []
      return [{ key: e.key, source: s, target: t, sourceId: e.source, targetId: e.target, occurrences: e.occurrences, sessionCount: e.sessionCount }]
    })

    const linkG = root.append('g').attr('class', 'ov-links')
    const linkSel = linkG.selectAll<SVGLineElement, SimLink>('line').data(links, (d: any) => d.key).join('line')
      .attr('stroke', '#8fa1ad').attr('stroke-opacity', 0.45)
      .attr('stroke-width', (d) => edgeW(transitionMetric === 'occurrences' ? d.occurrences : d.sessionCount, edgeMax))
      .attr('marker-end', 'url(#ov-arrow)')
      .style('cursor', 'pointer')
      .on('mouseenter', (_e, d) => setHoveredEdge(d.key))
      .on('mouseleave', () => setHoveredEdge(null))
      .on('click', (event, d) => { event.stopPropagation(); setSelectedEdge(d.key); setSelectedArticleId(null) })

    const nodeG = root.append('g').attr('class', 'ov-nodes')
    const nodeSel = nodeG.selectAll<SVGCircleElement, SimNode>('circle').data(nodes, (d: any) => d.articleId).join('circle')
      .attr('r', (d) => nodeR(d.sessionCount, nodeMax))
      .attr('fill', (d) => d.articleId === selectedArticleId ? '#1f5d87' : '#6aaed6')
      .attr('stroke', (d) => d.articleId === selectedArticleId ? '#123a57' : '#ffffff')
      .attr('stroke-width', (d) => d.articleId === selectedArticleId ? 2.5 : 1.2)
      .style('cursor', 'pointer')
      .on('mouseenter', (_e, d) => setHoveredNode(d.articleId))
      .on('mouseleave', () => setHoveredNode(null))
      .on('click', (event, d) => { event.stopPropagation(); setSelectedArticleId(d.articleId); setSelectedEdge(null) })

    nodeSel.append('title').text((d) => `${articleLabel(options, d.articleId)}\n${d.sessionCount.toLocaleString()} unique sessions\n${d.visitCount.toLocaleString()} visits`)

    const labelG = root.append('g').attr('class', 'ov-labels')
    const labelSel = labelG.selectAll<SVGTextElement, SimNode>('text').data(nodes, (d: any) => d.articleId).join('text')
      .attr('font-size', 10).attr('fill', '#23333f').attr('pointer-events', 'none')
      .text((d) => articleLabel(options, d.articleId))

    const sim = forceSimulation<SimNode>(nodes)
      .force('link', forceLink<SimNode, SimLink>(links).id((d: any) => d.articleId).distance(100).strength(0.10))
      .force('charge', forceManyBody().strength(-180))
      .force('center', forceCenter(VIEW_W / 2, VIEW_H / 2))
      .force('collide', forceCollide<SimNode>().radius((d) => nodeR(d.sessionCount, nodeMax) + 6))
      .alpha(0.6)

    nodeSel.call(drag<SVGCircleElement, SimNode>()
      .on('start', (event, d) => { if (!event.active) sim.alphaTarget(0.2).restart(); d.fx = d.x; d.fy = d.y })
      .on('drag', (event, d) => { d.fx = event.x; d.fy = event.y })
      .on('end', (event, d) => { if (!event.active) sim.alphaTarget(0); d.fx = null; d.fy = null }))

    sim.on('tick', () => {
      linkSel
        .attr('x1', (d: any) => d.source.x).attr('y1', (d: any) => d.source.y)
        .attr('x2', (d: any) => d.target.x).attr('y2', (d: any) => d.target.y)
      nodeSel.attr('cx', (d: any) => d.x).attr('cy', (d: any) => d.y)
      labelSel.attr('x', (d: any) => d.x + nodeR(d.sessionCount, nodeMax) + 5).attr('y', (d: any) => d.y)
      for (const n of nodes) posRef.current.set(n.articleId, { x: n.x ?? 0, y: n.y ?? 0 })
    })

    function applyFocus() {
      const focus = hoveredNode ?? selectedArticleId
      const hasFocus = focus !== null || hoveredEdge !== null || selectedEdge !== null
      const isNeighbor = (id: number) => {
        if (focus === null) return false
        if (id === focus) return true
        return links.some((l) => (l.sourceId === focus && l.targetId === id) || (l.targetId === focus && l.sourceId === id))
      }
      const linkHighlighted = (l: SimLink) => {
        if (hoveredEdge && l.key === hoveredEdge) return true
        if (selectedEdge && l.key === selectedEdge) return true
        if (focus === null) return false
        return l.sourceId === focus || l.targetId === focus
      }
      nodeSel
        .attr('fill', (d) => d.articleId === selectedArticleId ? '#1f5d87' : (d.articleId === hoveredNode ? '#4d96c6' : '#6aaed6'))
        .attr('opacity', (d) => !hasFocus || isNeighbor(d.articleId) || d.articleId === focus ? 1 : 0.15)
        .attr('stroke', (d) => d.articleId === selectedArticleId ? '#123a57' : '#ffffff')
        .attr('stroke-width', (d) => d.articleId === selectedArticleId ? 2.5 : 1.2)
      linkSel
        .attr('stroke', (l) => linkHighlighted(l) ? '#1f5d87' : '#8fa1ad')
        .attr('stroke-opacity', (l) => !hasFocus || linkHighlighted(l) ? (linkHighlighted(l) ? 0.9 : 0.35) : 0.05)
        .attr('marker-end', (l) => linkHighlighted(l) ? 'url(#ov-arrow-hi)' : 'url(#ov-arrow)')
      labelSel.attr('opacity', (d) => {
        if (d.articleId === selectedArticleId || d.articleId === hoveredNode) return 1
        if (!hasFocus) return d.sessionCount >= nodeMax * 0.2 ? 1 : 0
        return isNeighbor(d.articleId) ? 1 : 0
      })
    }
    applyFocus()
    ;(svgEl as any).__ovApply = applyFocus

    return () => { sim.stop(); svg.on('.zoom', null); svg.selectAll('*').remove() }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, nodeMax, edgeMax, transitionMetric, options, selectedArticleId, selectedEdge, hoveredNode, hoveredEdge])

  function resetView() {
    const svgEl = svgRef.current; if (!svgEl || !zoomRef.current) return
    select(svgEl).transition().duration(200).call(zoomRef.current.transform as any, { k: 1, x: 0, y: 0 } as any)
  }
  function fitView() {
    const svgEl = svgRef.current; if (!svgEl || !zoomRef.current) return
    const g = svgEl.querySelector('.ov-root') as SVGGElement | null
    if (!g) return
    const b = g.getBBox()
    if (b.width === 0 || b.height === 0) return
    const pad = 40
    const scale = Math.min(VIEW_W / (b.width + pad), VIEW_H / (b.height + pad), 2)
    const tx = (VIEW_W - b.width * scale) / 2 - b.x * scale
    const ty = (VIEW_H - b.height * scale) / 2 - b.y * scale
    select(svgEl).transition().duration(200).call(zoomRef.current.transform as any, { k: scale, x: tx, y: ty } as any)
  }
  function toggleFilterPanel() { setFilterPanelOpen((v) => !v) }
  function resetFilters() { setScope('global'); setDirection('both'); setOutcome('all'); setMinTransition(10); setTransitionMetric('sessions'); setMaxNodes(80); setFilterPanelOpen(false) }
  const selectedLabel = selectedArticleId !== null ? articleLabel(options, selectedArticleId) : null
  return (
    <div className="page-layout overview-layout" aria-label="Overview page">
      <section className="panel overview-summary">
        <div className="panel-heading"><h2>Dataset overview</h2></div>
        <div className="overview-stats compact">
          <div className="overview-stat-item"><span>{options.length.toLocaleString()} articles</span><span>{quality.sessionsTotal.toLocaleString()} sessions</span></div>
          <div className="overview-stat-item"><span>{quality.finishedSessions.toLocaleString()} finished</span><span>{quality.unfinishedSessions.toLocaleString()} unfinished</span></div>
          <div className="overview-stat-item"><span>{distinctPairs.toLocaleString()} start-target pairs</span></div>
        </div>
        <p className="footnote">Graph/ranking counts describe the current scope and filters. Edges are observed human transitions (reconstructed from action logs), not structural hyperlinks.</p>
      </section>

      <section className="panel overview-toolbar" aria-label="Overview controls">
        <div className="overview-toolbar-row">
          <div className="overview-field overview-field-wide">
            <span className="field-label">Focus article</span>
            <ArticleSelect label="Focus article" options={options} value={selectedArticleId} onChange={(id) => { setSelectedArticleId(id); setSelectedEdge(null) }} placeholder="Search any article…" />
          </div>
          <label className="overview-field"><span className="field-label">Network scope</span>
            <select value={scope} onChange={(e) => setScope(e.target.value as OverviewScope)}>
              <option value="global">Global network</option>
              <option value="direct">Direct neighborhood</option>
              <option value="start_from">Sessions starting from article</option>
              <option value="targeting">Sessions targeting article</option>
              <option value="visiting">Sessions visiting article</option>
            </select>
          </label>
          {scope === 'direct' ? (
            <label className="overview-field"><span className="field-label">Direction</span>
              <select value={direction} onChange={(e) => setDirection(e.target.value as Direction)}>
                <option value="both">Incoming & outgoing</option>
                <option value="in">Incoming</option>
                <option value="out">Outgoing</option>
              </select>
            </label>
          ) : null}
          <label className="overview-field"><span className="field-label">Session outcome</span>
            <select value={outcome} onChange={(e) => setOutcome(e.target.value as OutcomeFilter)}>
              <option value="all">All sessions</option>
              <option value="finished">Finished</option>
              <option value="unfinished">Unfinished</option>
            </select>
          </label>
        </div>
        <div className="overview-field overview-field-actions">
          <span className="field-label">View</span>
          <div className="overview-actions">
            <button type="button" className="secondary-button" onClick={fitView}>Fit</button>
            <button type="button" className="secondary-button" onClick={resetView}>Reset view</button>
            <button type="button" className="secondary-button" onClick={resetFilters}>Reset filters</button>
            <button type="button" className={rankingOpen ? 'secondary-button is-active' : 'secondary-button'} onClick={() => setRankingOpen((v) => !v)}>{rankingOpen ? 'Hide ranking' : 'Article ranking'}</button>
            <button type="button" className="secondary-button" onClick={toggleFilterPanel}>{filterPanelOpen ? 'Hide filters' : 'Filters'}</button>
          </div>
        </div>
      </section>

      {filterPanelOpen ? (
        <section className="panel overview-filter-panel" aria-label="Filter panel">
          <div className="panel-heading">
            <h2>Filters</h2>
            <button type="button" className="text-button" onClick={toggleFilterPanel}>Close</button>
          </div>
          <div className="overview-filter-content">
            {scope === 'direct' ? (
              <label className="overview-field"><span className="field-label">Direction</span>
                <select value={direction} onChange={(e) => setDirection(e.target.value as Direction)}>
                  <option value="both">Incoming & outgoing</option>
                  <option value="in">Incoming</option>
                  <option value="out">Outgoing</option>
                </select>
              </label>
            ) : null}
            <label className="overview-field"><span className="field-label">Session outcome</span>
              <select value={outcome} onChange={(e) => setOutcome(e.target.value as OutcomeFilter)}>
                <option value="all">All sessions</option>
                <option value="finished">Finished</option>
                <option value="unfinished">Unfinished</option>
              </select>
            </label>
            <label className="overview-field"><span className="field-label">Edge weight</span>
              <select value={transitionMetric} onChange={(e) => setTransitionMetric(e.target.value as TransitionMetric)}>
                <option value="sessions">Unique sessions</option>
                <option value="occurrences">Occurrences</option>
              </select>
            </label>
            <label className="overview-field"><span className="field-label">Min transition ({transitionMetric})</span>
              <input type="number" min={1} value={minTransition} onChange={(e) => setMinTransition(Math.max(1, Number(e.target.value) || 1))} />
            </label>
            <label className="overview-field"><span className="field-label">Max nodes</span>
              <input type="number" min={10} value={maxNodes} onChange={(e) => setMaxNodes(Math.max(10, Number(e.target.value) || 10))} />
            </label>
            <div className="overview-histogram" aria-label="Transition frequency distribution">
              <span className="field-label">Transition frequency distribution (current scope/outcome)</span>
              <div className="ov-hist-bars">
                {histogram.counts.map((c, i) => (
                  <div key={i} className="ov-hist-bar-wrap" title={`${c} transitions`}>
                    <div className="ov-hist-bar" style={{ height: `${(c / histogram.maxCount) * 100}%` }} />
                  </div>
                ))}
              </div>
              <div className="ov-hist-meta"><span>1</span><span>max {histogram.maxV.toLocaleString()}</span><span>{histogram.total.toLocaleString()} transitions total</span><span className="ov-hist-note">in current display</span></div>
            </div>
          </div>
        </section>
      ) : null}

      <div className={rankingOpen ? 'overview-main is-ranking-open' : 'overview-main'}>
        <section className="panel overview-graph-panel">
          <div className="panel-heading overview-graph-heading">
            <h2>Navigation network</h2>
            <p className="footnote">Node area = unique visiting sessions. Edge width = {transitionMetric}. Arrow = observed transition direction. Click node/edge for details.</p>
          </div>
          {graph.nodes.length === 0 ? (
            <div className="workspace-placeholder">
              <p className="empty-state">No data matches the current scope/filters.</p>
              <p className="footnote">{selectedArticleId === null && scope !== 'global' ? 'Pick a focus article, or switch scope to Global.' : 'Try lowering the minimum transition threshold or resetting filters.'}</p>
              <button type="button" className="text-button" onClick={resetFilters}>Reset filters</button>
            </div>
          ) : (
            <div className="overview-graph-wrap">
              <svg ref={svgRef} className="overview-svg" viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} role="img" aria-label="Observed navigation network" />
              <div className="overview-legend" aria-label="Legend">
                <span><i className="ov-leg-node" /> node area = unique sessions</span>
                <span><i className="ov-leg-edge" /> edge width = {transitionMetric}</span>
                <span><i className="ov-leg-arrow" /> direction = observed transition</span>
                <span><i className="ov-leg-sel" /> selected / neighbor highlight</span>
              </div>
            </div>
          )}
        </section>

        {rankingOpen ? (
          <aside className="panel overview-ranking" aria-label="Article ranking">
            <div className="panel-heading overview-ranking-heading">
              <h2>Article ranking</h2>
              <button type="button" className="text-button" onClick={() => setRankingOpen(false)}>Close</button>
            </div>
            <label className="overview-field"><span className="field-label">Rank by</span>
              <select value={rankingMetric} onChange={(e) => setRankingMetric(e.target.value as RankingMetric)}>
                {RANKING_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
            <p className="footnote">Ranking computed from current scope/outcome ({graph.sessionCount.toLocaleString()} sessions). Graph min-transition threshold does not remove rows. {isRate ? 'Rates use total visits as denominator; small samples are noisy.' : ''}</p>
            <div className="overview-ranking-list">
              {ranked.map((row, idx) => {
                const value = row[rankingMetric] as number
                const label = articleLabel(options, row.articleId)
                const inGraph = graph.nodes.some((n) => n.articleId === row.articleId)
                return (
                  <button key={row.articleId} type="button"
                    className={row.articleId === selectedArticleId ? 'ov-rank-row is-selected' : 'ov-rank-row'}
                    onClick={() => { setSelectedArticleId(row.articleId); setSelectedEdge(null) }}
                    title={`${label}${!inGraph ? ' (not in reduced graph)' : ''}`}>
                    <span className="ov-rank-pos">{idx + 1}</span>
                    <span className="ov-rank-name">{label}{!inGraph ? <span className="ov-rank-note"> not in graph</span> : ''}</span>
                    <span className="ov-rank-bar-wrap"><span className="ov-rank-bar" style={{ width: `${(value / rankMax) * 100}%` }} /></span>
                    <span className="ov-rank-val">{isRate ? `${(value * 100).toFixed(1)}%` : value.toLocaleString()}</span>
                  </button>
                )
              })}
              {ranked.length === 0 ? <p className="empty-state">No articles in current scope.</p> : null}
            </div>
          </aside>
        ) : null}
      </div>

      <section className="panel overview-details" aria-label="Details">
        <div className="panel-heading"><h2>Details</h2></div>
        {!selectedNode && !selectedEdgeObj ? (
          <p className="empty-state">Select a node or edge to see details. Hover highlights neighbors without changing scope.</p>
        ) : null}
        {selectedNode ? (
          <div className="overview-detail-grid">
            <div><h3 className="ov-detail-title">{selectedLabel}</h3><p className="footnote">Article in current graph/scope.</p></div>
            <dl className="overview-detail-dl">
              <div><dt>Unique visiting sessions</dt><dd>{selectedNode.sessionCount.toLocaleString()}</dd></div>
              <div><dt>Total visits</dt><dd>{selectedNode.visitCount.toLocaleString()}</dd></div>
              <div><dt>Start frequency</dt><dd>{selectedNode.startCount.toLocaleString()}</dd></div>
              <div><dt>Target frequency</dt><dd>{selectedNode.targetCount.toLocaleString()}</dd></div>
              <div><dt>Backtrack count</dt><dd>{selectedNode.backtrackCount.toLocaleString()} ({selectedNode.visitCount ? ((selectedNode.backtrackCount / selectedNode.visitCount) * 100).toFixed(1) : '0.0'}%)</dd></div>
              <div><dt>Revisit count</dt><dd>{selectedNode.revisitCount.toLocaleString()} ({selectedNode.visitCount ? ((selectedNode.revisitCount / selectedNode.visitCount) * 100).toFixed(1) : '0.0'}%)</dd></div>
              <div><dt>Observed in/out edges (graph)</dt><dd>{selectedNode.inDegree} / {selectedNode.outDegree}</dd></div>
              <div><dt>Structural out-hyperlinks (article)</dt><dd>{selectedNode.outStructural.toLocaleString()}</dd></div>
              <div><dt>Unfinished endpoint count</dt><dd>{selectedNode.unfinishedEndpointCount.toLocaleString()}</dd></div>
            </dl>
            <p className="footnote">Rates use total visits in the current scope as denominator. Structural out-hyperlinks are article metadata; observed edges are navigation transitions in selected sessions.</p>
            <div className="overview-detail-actions">
              <button type="button" className="secondary-button" onClick={() => { setScope('direct'); setDirection('both') }} disabled={selectedArticleId === null}>Direct neighborhood</button>
              <button type="button" className="secondary-button" onClick={() => setScope('start_from')} disabled={selectedArticleId === null}>Sessions starting here</button>
              <button type="button" className="secondary-button" onClick={() => setScope('targeting')} disabled={selectedArticleId === null}>Sessions targeting here</button>
              <button type="button" className="secondary-button" onClick={() => setScope('visiting')} disabled={selectedArticleId === null}>Sessions visiting here</button>
              <button type="button" className="text-button" onClick={() => { setSelectedArticleId(null); setSelectedEdge(null) }}>Clear selection</button>
            </div>
            {!activeSelectionInGraph ? <p className="callout">Selected article is outside the reduced graph; use a scope action or lower min threshold / raise max nodes to reveal it.</p> : null}
          </div>
        ) : null}
        {selectedEdgeObj ? (
          <div className="overview-detail-grid">
            <div><h3 className="ov-detail-title">{articleLabel(options, selectedEdgeObj.source)} → {articleLabel(options, selectedEdgeObj.target)}</h3><p className="footnote">Observed navigation transition.</p></div>
            <dl className="overview-detail-dl">
              <div><dt>Occurrences</dt><dd>{selectedEdgeObj.occurrences.toLocaleString()}</dd></div>
              <div><dt>Unique sessions</dt><dd>{selectedEdgeObj.sessionCount.toLocaleString()}</dd></div>
              <div><dt>Share of source outgoing (sessions)</dt><dd>{(() => { const out = graph.edges.filter(e=>e.source===selectedEdgeObj.source).reduce((s,e)=>s+e.sessionCount,0); return out? `${((selectedEdgeObj.sessionCount/out)*100).toFixed(1)}% of ${out.toLocaleString()}` : '—' })()}</dd></div>
            </dl>
            <button type="button" className="text-button" onClick={() => setSelectedEdge(null)}>Clear selection</button>
          </div>
        ) : null}
      </section>
    </div>
  )
}

