import type { ArticleOption, FocusedTransition } from '../types'
import type { LaneCell } from '../lib/sessionComparison'

interface CompareLaneProps {
  title: string
  recordId: string
  startId: number
  lane: Array<LaneCell | null>
  maxDistance: number
  options: ArticleOption[]
  sharedArticles: number[]
  focusedArticleId: number | null
  focusedTransition: FocusedTransition | null
  stepIndex: number | null
  onFocusArticle: (articleId: number | null) => void
  onFocusTransition: (transition: FocusedTransition | null) => void
  onStep: (index: number) => void
}

function shortLabel(options: ArticleOption[], articleId: number | null): string {
  if (articleId === null) {
    return 'Back'
  }
  const label = options[articleId]?.label ?? `Article ${articleId}`
  return label.length > 15 ? `${label.slice(0, 14)}…` : label
}

export function CompareLane({
  title,
  recordId,
  startId,
  lane,
  maxDistance,
  options,
  sharedArticles,
  focusedArticleId,
  focusedTransition,
  stepIndex,
  onFocusArticle,
  onFocusTransition,
  onStep,
}: CompareLaneProps) {
  const shared = new Set(sharedArticles)
  let previousId = startId
  return (
    <div className="compare-lane">
      <div className="lane-heading">
        <div>
          <p className="eyebrow">{title}</p>
          <code>{recordId}</code>
        </div>
        <span className="badge">{lane.filter(Boolean).length} actions</span>
      </div>

      <div className="lane-scroll">
        <div className="distance-track" aria-hidden="true">
          {lane.map((cell, index) => {
            const distance = cell?.distance ?? null
            const height = distance === null || maxDistance <= 0
              ? 2
              : Math.max(4, Math.round((distance / maxDistance) * 30))
            return (
              <div className="distance-slot" key={index}>
                {cell ? <span className="distance-bar" style={{ height }} /> : null}
              </div>
            )
          })}
        </div>

        <div className="lane-cells">
          {lane.map((cell, index) => {
            if (!cell) {
              return <div className="lane-cell is-empty" key={index}>—</div>
            }
            const articleId = cell.articleId
            const fromId = previousId
            if (articleId !== null) {
              previousId = articleId
            }
            const transitionFocused = focusedTransition !== null
              && fromId === focusedTransition.fromId
              && articleId === focusedTransition.toId
            const classes = [
              'lane-cell',
              `is-${cell.kind}`,
              articleId !== null && shared.has(articleId) ? 'is-shared' : '',
              articleId !== null && articleId === focusedArticleId ? 'is-focused' : '',
              transitionFocused ? 'is-transition-focused' : '',
              index === stepIndex ? 'is-current' : '',
            ].filter(Boolean).join(' ')
            const fullLabel = options[articleId ?? -1]?.label ?? 'Back click'
            return (
              <button
                type="button"
                className={classes}
                key={index}
                title={`${index + 1}. ${fullLabel} · ${cell.kind}${cell.revisit ? ' · revisit' : ''} · distance ${cell.distance ?? '—'}`}
                onMouseEnter={() => onFocusArticle(articleId)}
                onFocus={() => onFocusArticle(articleId)}
                onClick={() => {
                  onFocusArticle(articleId)
                  onFocusTransition(articleId === null ? null : { fromId, toId: articleId })
                  onStep(index)
                }}
              >
                <span className="lane-cell-label">
                  {cell.kind === 'back' ? '← ' : cell.revisit ? '• ' : ''}
                  {shortLabel(options, articleId)}
                </span>
                <span className="lane-cell-distance">{cell.distance ?? '—'}</span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
