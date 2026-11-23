import type { FocusedTransition, ArticleOption } from '../types'
import type { SessionComparison, TransitionRef } from '../lib/sessionComparison'

interface OverlapPanelProps {
  comparison: SessionComparison
  options: ArticleOption[]
  primaryId: string
  comparisonId: string
  focusedArticleId: number | null
  focusedTransition: FocusedTransition | null
  onFocusArticle: (articleId: number | null) => void
  onFocusTransition: (transition: FocusedTransition | null) => void
}

function labelFor(options: ArticleOption[], articleId: number): string {
  const label = options[articleId]?.label ?? `Article ${articleId}`
  return label.length > 22 ? `${label.slice(0, 21)}…` : label
}

export function OverlapPanel({
  comparison,
  options,
  primaryId,
  comparisonId,
  focusedArticleId,
  focusedTransition,
  onFocusArticle,
  onFocusTransition,
}: OverlapPanelProps) {
  const articleChips = (ids: number[], testId: string) => (
    <div className="overlap-chips" data-testid={testId}>
      {ids.length === 0 ? <span className="subtle">none</span> : null}
      {ids.slice(0, 14).map((articleId) => (
        <button
          type="button"
          key={articleId}
          className={`overlap-chip${articleId === focusedArticleId ? ' is-focused' : ''}`}
          title={options[articleId]?.label ?? `Article ${articleId}`}
          onClick={() => onFocusArticle(articleId === focusedArticleId ? null : articleId)}
        >
          {labelFor(options, articleId)}
        </button>
      ))}
      {ids.length > 14 ? <span className="badge">+{ids.length - 14}</span> : null}
    </div>
  )

  const transitionChips = (transitions: TransitionRef[], testId: string) => (
    <div className="overlap-chips" data-testid={testId}>
      {transitions.length === 0 ? <span className="subtle">none</span> : null}
      {transitions.slice(0, 14).map((transition) => {
        const focused = focusedTransition !== null
          && focusedTransition.fromId === transition.fromId
          && focusedTransition.toId === transition.toId
        return (
          <button
            type="button"
            key={`${transition.fromId}-${transition.toId}-${transition.kind}`}
            className={`overlap-chip is-${transition.kind}${focused ? ' is-focused' : ''}`}
            title={`${transition.kind}: ${options[transition.fromId]?.label ?? transition.fromId} → ${options[transition.toId]?.label ?? transition.toId}`}
            onClick={() => onFocusTransition(focused ? null : {
              fromId: transition.fromId,
              toId: transition.toId,
            })}
          >
            {labelFor(options, transition.fromId)} → {labelFor(options, transition.toId)}
            {transition.kind === 'back' ? ' ←' : transition.kind === 'revisit' ? ' •' : ''}
          </button>
        )
      })}
      {transitions.length > 14 ? <span className="badge">+{transitions.length - 14}</span> : null}
    </div>
  )

  return (
    <section className="panel overlap-panel" aria-labelledby="overlap-title">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">C5 / C6</p>
          <h2 id="overlap-title">Overlap and divergence</h2>
        </div>
        <span className="badge">
          First divergence {comparison.firstDivergence === null
            ? 'none'
            : `step ${comparison.firstDivergence + 1}`}
        </span>
      </div>

      <div className="overlap-grid">
        <div>
          <h3>Shared articles</h3>
          {articleChips(comparison.sharedArticles, 'shared-articles')}
        </div>
        <div>
          <h3>Articles only in A</h3>
          {articleChips(comparison.primaryOnlyArticles, 'primary-only-articles')}
        </div>
        <div>
          <h3>Articles only in B</h3>
          {articleChips(comparison.comparisonOnlyArticles, 'comparison-only-articles')}
        </div>
        <div>
          <h3>Shared transitions</h3>
          {transitionChips(comparison.sharedTransitions, 'shared-transitions')}
        </div>
        <div>
          <h3>Transitions only in A</h3>
          {transitionChips(comparison.primaryOnlyTransitions, 'primary-only-transitions')}
        </div>
        <div>
          <h3>Transitions only in B</h3>
          {transitionChips(comparison.comparisonOnlyTransitions, 'comparison-only-transitions')}
        </div>
      </div>

      <p className="footnote">
        A = {primaryId}; B = {comparisonId}. Shared marks persist across both lanes.
      </p>
    </section>
  )
}
