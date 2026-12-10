import { articleLabel, parseArticleIds } from '../lib/sessionRecords'
import type { ArticleOption, SessionRecord } from '../types'

interface ExploreSessionInspectorProps {
  title: string | null
  sessionIds: string[]
  options: ArticleOption[]
  recordsById: ReadonlyMap<string, SessionRecord>
  highlightedSessionId: string | null
  isOpen: boolean
  onToggle: () => void
  onSelectSession: (sessionId: string) => void
  onSendSessionToCompare: (sessionId: string) => void
}

function sessionRouteTitle(record: SessionRecord, options: ArticleOption[]): string {
  const articles = parseArticleIds(record.rawStepArticles)
  const actionKinds = record.rawActionKinds.split('')
  const labels = articles.slice(0, 24).map((articleId, index) => {
    const label = articleLabel(options, articleId)
    return actionKinds[index] === 'b' ? `\u2190 ${label}` : label
  })
  if (articles.length > labels.length) {
    labels.push('\u2026')
  }
  return labels.join(' \u2192 ')
}

export function ExploreSessionInspector({
  title,
  sessionIds,
  options,
  recordsById,
  highlightedSessionId,
  isOpen,
  onToggle,
  onSelectSession,
  onSendSessionToCompare,
}: ExploreSessionInspectorProps) {
  if (sessionIds.length === 0 || !title) {
    return null
  }

  return (
    <div className={`step-session-inspector${isOpen ? '' : ' is-collapsed'}`}>
      <div className="step-session-inspector-heading">
        <strong>{title}</strong>
        <span>{sessionIds.length.toLocaleString()} session IDs</span>
        <button
          type="button"
          className="text-button"
          aria-expanded={isOpen}
          aria-controls="step-session-list"
          onClick={onToggle}
        >
          {isOpen ? 'Hide' : 'Show'}
        </button>
      </div>
      {isOpen ? (
        <div id="step-session-list" className="step-session-list">
          {sessionIds.map((sessionId) => {
            const record = recordsById.get(sessionId)
            return (
              <div key={sessionId} className={`step-session-row${sessionId === highlightedSessionId ? ' is-selected' : ''}`}>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => onSelectSession(sessionId)}
                  title={record ? sessionRouteTitle(record, options) : undefined}
                >
                  {sessionId}
                </button>
                {record ? (
                  <span className="step-session-meta">
                    {record.status} · {record.rawLength} actions · {record.backClicks} back
                  </span>
                ) : null}
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => onSendSessionToCompare(sessionId)}
                >
                  Compare
                </button>
              </div>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
