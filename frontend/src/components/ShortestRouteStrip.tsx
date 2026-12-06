import type { ArticleOption } from '../types'
import { articleLabel } from '../lib/sessionRecords'

export type ShortestRouteStripStatus =
  | 'ok'
  | 'target'
  | 'unreachable'
  | 'unknown'
  | 'missing'
  | 'mismatch'

interface ShortestRouteStripProps {
  variant: 'global' | 'occurrence'
  status: ShortestRouteStripStatus
  articleIds: number[]
  distance: number | null
  options: ArticleOption[]
  startStep?: number | null
  onClose: () => void
}

function statusMessage(status: ShortestRouteStripStatus): string | null {
  switch (status) {
    case 'target':
      return 'This article is already the target.'
    case 'unreachable':
      return 'The target is unreachable from this article in the original hyperlink graph.'
    case 'unknown':
      return 'No directed target reference is available for this task.'
    case 'missing':
      return 'No shortest-route reference was exported for this task.'
    case 'mismatch':
      return 'The exported shortest route failed verification, so it is not displayed.'
    default:
      return null
  }
}

export function ShortestRouteStrip({
  variant,
  status,
  articleIds,
  distance,
  options,
  startStep,
  onClose,
}: ShortestRouteStripProps) {
  const message = statusMessage(status)
  const title = variant === 'global'
    ? 'One shortest possible route'
    : `Shortest possible remaining route from Step ${startStep ?? 0}`
  const distanceLabel = distance === null
    ? null
    : `${distance} ${distance === 1 ? 'click' : 'clicks'}`

  return (
    <section
      className={`shortest-route-strip is-${variant}`}
      aria-label={title}
    >
      <div className="shortest-route-strip-heading">
        <div>
          <strong>{title}</strong>
          <span className="shortest-route-strip-note">
            Theoretical route from the original Wikipedia hyperlink graph, not observed navigation.
          </span>
        </div>
        <div className="shortest-route-strip-actions">
          {distanceLabel ? <span className="badge">{distanceLabel}</span> : null}
          <button type="button" className="text-button" onClick={onClose}>
            Hide
          </button>
        </div>
      </div>
      {message ? (
        <p className="shortest-route-strip-message">{message}</p>
      ) : (
        <ol className="shortest-route-sequence">
          {articleIds.map((articleId, index) => (
            <li key={`${index}-${articleId}`}>
              <span className="shortest-route-chip">{articleLabel(options, articleId)}</span>
              {index < articleIds.length - 1 ? <span className="shortest-route-arrow">→</span> : null}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
