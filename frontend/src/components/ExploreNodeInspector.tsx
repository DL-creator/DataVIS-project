import { useMemo, useState } from 'react'
import type { ArticleOption, SessionRecord, StepNodeStats } from '../types'
import { formatArticleIdentifier } from '../lib/articlePairs'
import { summarizeNodeContext } from '../lib/nodeContext'
import { articleLabel } from '../lib/sessionRecords'
import {
  classifyDistance,
  type DistanceClassification,
  type OccurrenceRoute,
  type TargetDistances,
} from '../lib/shortestPath'

interface ExploreNodeInspectorProps {
  node: StepNodeStats
  options: ArticleOption[]
  records: SessionRecord[]
  totalFilteredSessions: number
  articleIdentifiers: string[]
  articleOutLinks: Array<string[] | null>
  articleCategories: Array<string[] | null>
  articleTextWordCount: Array<number | null>
  targetId: number | null
  distances: TargetDistances | null
  identifierToId: ReadonlyMap<string, number>
  shortestRouteFromHere: OccurrenceRoute | null
  showShortestRouteFromHere: boolean
  onToggleShortestRouteFromHere: () => void
  hoveredDestinationIdentifier: string | null
  onHoverDestination: (identifier: string | null) => void
  onSelectDestination: (identifier: string) => void
}

type ChoiceSort = 'frequency' | 'distance' | 'alphabetical'

interface DestinationEntry {
  identifier: string
  label: string
  articleId: number | null
  observedCount: number
  sessionCount: number
  distance: number | null
  classification: DistanceClassification
}

const SORT_OPTIONS: Array<{ value: ChoiceSort; label: string }> = [
  { value: 'frequency', label: 'Most frequently chosen' },
  { value: 'distance', label: 'Closest to target' },
  { value: 'alphabetical', label: 'Alphabetical' },
]

const CLASSIFICATION_LABELS: Record<DistanceClassification, string> = {
  closer: 'Closer to target',
  same: 'Same distance',
  further: 'Further from target',
  unreachable: 'Target unreachable',
  unknown: 'Distance unavailable',
}

function percentage(numerator: number, denominator: number): string {
  return `${(denominator > 0 ? (numerator / denominator) * 100 : 0).toFixed(1)}%`
}

function distanceLabel(
  distance: number | null,
  classification?: DistanceClassification,
): string {
  if (distance === null) {
    return classification === 'unknown' ? 'Unavailable' : 'Unreachable'
  }
  if (distance === 0) {
    return 'Target'
  }
  return `${distance.toLocaleString()} ${distance === 1 ? 'click' : 'clicks'}`
}

function compareEntries(
  left: DestinationEntry,
  right: DestinationEntry,
  sort: ChoiceSort,
): number {
  if (sort === 'alphabetical') {
    return left.label.localeCompare(right.label)
  }
  if (sort === 'distance') {
    return (left.distance ?? Number.POSITIVE_INFINITY) - (right.distance ?? Number.POSITIVE_INFINITY)
      || right.observedCount - left.observedCount
      || left.label.localeCompare(right.label)
  }
  return right.observedCount - left.observedCount
    || (left.distance ?? Number.POSITIVE_INFINITY) - (right.distance ?? Number.POSITIVE_INFINITY)
    || left.label.localeCompare(right.label)
}

export function ExploreNodeInspector({
  node,
  options,
  records,
  totalFilteredSessions,
  articleIdentifiers,
  articleOutLinks,
  articleCategories,
  articleTextWordCount,
  identifierToId,
  targetId,
  distances,
  shortestRouteFromHere,
  showShortestRouteFromHere,
  onToggleShortestRouteFromHere,
  hoveredDestinationIdentifier,
  onHoverDestination,
  onSelectDestination,
}: ExploreNodeInspectorProps) {
  const [choiceSort, setChoiceSort] = useState<ChoiceSort>('frequency')
  const availableDestinations = articleOutLinks[node.articleId] ?? null
  const context = useMemo(
    () => summarizeNodeContext(
      node,
      records,
      articleIdentifiers,
      availableDestinations,
    ),
    [node, records, articleIdentifiers, availableDestinations],
  )

  const observedAvailableChoices = context.choices
    .filter((choice) => choice.available === true || availableDestinations === null)
  const choiceByDestination = new Map(
    observedAvailableChoices.map((choice) => [choice.destinationIdentifier, choice]),
  )
  const choiceDenominator = context.validHyperlinkChoiceCount > 0
    ? context.validHyperlinkChoiceCount
    : availableDestinations === null
      ? context.hyperlinkChoiceCount
      : context.validHyperlinkChoiceCount
  const sourceDistance = node.distanceToTarget ?? distances?.distance[node.articleId] ?? null

  const destinationIdentifiers = availableDestinations
    ?? observedAvailableChoices.map((choice) => choice.destinationIdentifier)
  const destinationEntries: DestinationEntry[] = destinationIdentifiers.map((identifier) => {
    const choice = choiceByDestination.get(identifier)
    const destinationId = identifierToId.get(identifier) ?? null
    const destinationDistance = destinationId === null || !distances || distances.targetId === null
      ? null
      : distances.distance[destinationId] ?? null
    const classification = destinationId === null || !distances || distances.targetId === null
      ? 'unknown'
      : classifyDistance(sourceDistance, destinationDistance)
    return {
      identifier,
      label: formatArticleIdentifier(identifier),
      articleId: destinationId,
      observedCount: choice?.actionCount ?? 0,
      sessionCount: choice?.sessionIds.length ?? 0,
      distance: destinationDistance,
      classification,
    }
  })
  const observedEntries = destinationEntries
    .filter((entry) => entry.observedCount > 0)
    .sort((left, right) => compareEntries(left, right, choiceSort))
  const unchosenEntries = destinationEntries
    .filter((entry) => entry.observedCount === 0)
    .sort((left, right) => compareEntries(left, right, choiceSort))

  const availableDestinationCount = availableDestinations === null
    ? node.outDegree
    : availableDestinations.length
  const chosenDestinationCount = observedEntries.length
  const unchosenDestinationCount = availableDestinations === null
    ? null
    : Math.max(0, availableDestinations.length - chosenDestinationCount)
  const chosenShare = availableDestinationCount && availableDestinationCount > 0
    ? chosenDestinationCount / availableDestinationCount
    : 0

  const categoryValues = articleCategories[node.articleId]
  const wordCount = articleTextWordCount[node.articleId]
  const completionRate = percentage(node.completionFinishedCount, node.sessionCount)
  const isTarget = targetId !== null && node.articleId === targetId

  function renderDestination(entry: DestinationEntry, observed: boolean) {
    const isHovered = hoveredDestinationIdentifier === entry.identifier
    return (
      <li key={entry.identifier} className={isHovered ? 'is-hovered' : undefined}>
        <button
          type="button"
          className={observed ? 'node-destination-name' : 'node-destination-name is-unavailable'}
          title={observed
            ? 'Select this destination at the next step'
            : 'Not recorded as a choice from this occurrence'}
          aria-disabled={!observed}
          onMouseEnter={() => onHoverDestination(entry.identifier)}
          onMouseLeave={() => onHoverDestination(null)}
          onFocus={() => onHoverDestination(entry.identifier)}
          onBlur={() => onHoverDestination(null)}
          onClick={() => {
            if (observed) {
              onSelectDestination(entry.identifier)
            }
          }}
        >
          {entry.label}
        </button>
        <span className="node-choice-bar-track" aria-hidden="true">
          <span
            className="node-choice-bar"
            style={{
              width: observed && choiceDenominator > 0
                ? `${Math.min(100, (entry.observedCount / choiceDenominator) * 100)}%`
                : '0%',
            }}
          />
        </span>
        <span className="node-choice-frequency">
          {observed
            ? `${entry.observedCount.toLocaleString()} · ${percentage(entry.observedCount, choiceDenominator)}`
            : 'Not chosen'}
        </span>
        <span className={`node-distance-chip is-${entry.classification}`}>
          {CLASSIFICATION_LABELS[entry.classification]}
        </span>
        <span className="node-choice-distance">
          {distanceLabel(entry.distance, entry.classification)}
        </span>
      </li>
    )
  }

  return (
    <div className="node-context-panel" aria-label="Selected article at this navigation step">
      <header className="node-context-header">
        <p className="eyebrow">Selection</p>
        <h2>{articleLabel(options, node.articleId)}</h2>
        <p className="node-context-subtitle">Selected at Step {node.step}</p>
      </header>

      <section className="node-context-section" aria-labelledby="node-navigation-title">
        <h3 id="node-navigation-title">How did players navigate?</h3>
        <dl className="node-context-metrics">
          <div>
            <dt>Sessions passing through here</dt>
            <dd>
              {node.sessionCount.toLocaleString()} of {totalFilteredSessions.toLocaleString()}
              {' '}({percentage(node.sessionCount, totalFilteredSessions)})
            </dd>
          </div>
          <div>
            <dt>Eventually reached the target</dt>
            <dd>
              {node.completionFinishedCount.toLocaleString()} of {node.sessionCount.toLocaleString()}
              {' '}({completionRate})
            </dd>
          </div>
          <div>
            <dt>Revisit arrivals</dt>
            <dd>
              {node.revisitCount.toLocaleString()} of {node.visitCount.toLocaleString()} visits
            </dd>
          </div>
          <div>
            <dt>Back-button arrivals</dt>
            <dd>{node.backArrivalCount.toLocaleString()}</dd>
          </div>
          <div>
            <dt>Back-button choices from here</dt>
            <dd>
              {context.backActionCount.toLocaleString()} across
              {' '}{context.backSessionCount.toLocaleString()} sessions
            </dd>
          </div>
          <div>
            <dt>Sessions ending here</dt>
            <dd>{context.endedSessionCount.toLocaleString()}</dd>
          </div>
        </dl>
        <p className="node-context-help">
          All counts respect the active session filters. Reaching the target after passing through
          this occurrence does not mean that this occurrence caused completion.
        </p>
      </section>

      <section className="node-context-section" aria-labelledby="node-choice-title">
        <div className="node-choice-heading">
          <div>
            <h3 id="node-choice-title">What could players choose?</h3>
            <p className="subtle">
              Available destinations are distinct articles reachable through hyperlinks in the
              historical Wikipedia snapshot used by Wikispeedia. Chosen destinations are the
              forward or revisit hyperlink clicks players actually made from this occurrence in the
              filtered sessions.
            </p>
          </div>
          <label className="node-choice-sort">
            <span>Sort by</span>
            <select
              value={choiceSort}
              onChange={(event) => setChoiceSort(event.target.value as ChoiceSort)}
              aria-label="Sort available destinations"
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="node-destination-summary">
          <div className="node-destination-counts">
            <span>
              <strong>Available article destinations:</strong>{' '}
              {availableDestinationCount === null ? 'Unavailable' : availableDestinationCount.toLocaleString()}
            </span>
            <span>
              <strong>Destinations actually chosen:</strong>{' '}
              {chosenDestinationCount.toLocaleString()}
              {availableDestinationCount === null ? '' : ` of ${availableDestinationCount.toLocaleString()}`}
            </span>
            <span>
              <strong>Destinations not chosen:</strong>{' '}
              {unchosenDestinationCount === null
                ? 'Unknown'
                : `${unchosenDestinationCount.toLocaleString()}${availableDestinationCount === null ? '' : ` of ${availableDestinationCount.toLocaleString()}`}`}
            </span>
          </div>
          <div
            className="node-choice-stacked-bar"
            role="img"
            aria-label={`${chosenDestinationCount} of ${availableDestinationCount ?? 'unknown'} available destinations were chosen`}
          >
            <span className="is-chosen" style={{ width: `${chosenShare * 100}%` }} />
            <span className="is-unchosen" style={{ width: `${(1 - chosenShare) * 100}%` }} />
          </div>
        </div>

        <h4 className="node-choice-subtitle">Destinations actually chosen</h4>
        {observedEntries.length > 0 ? (
          <ul className="node-choice-list is-expanded">
            {observedEntries.map((entry) => renderDestination(entry, true))}
          </ul>
        ) : (
          <p className="subtle">No ordinary hyperlink choices were recorded from this occurrence.</p>
        )}

        {unchosenEntries.length > 0 ? (
          <details className="node-available-destinations">
            <summary>
              Show {unchosenEntries.length.toLocaleString()} available destinations not chosen
            </summary>
            <ul className="node-choice-list is-expanded">
              {unchosenEntries.map((entry) => renderDestination(entry, false))}
            </ul>
          </details>
        ) : null}

        <p className="node-choice-summary">
          Percentages use {choiceDenominator.toLocaleString()} recorded forward/revisit hyperlink
          {' '}clicks from this occurrence that match the original graph. Back clicks are not
          counted as hyperlink choices; sessions ending here and unmatched transitions are also
          excluded.{' '}
          {context.unexpectedHyperlinkChoiceCount > 0
            ? `${context.unexpectedHyperlinkChoiceCount.toLocaleString()} recorded choice(s) were not present in the original graph and are excluded from the bars.`
            : null}
          {context.unclassifiedActionCount > 0
            ? ` ${context.unclassifiedActionCount.toLocaleString()} next action(s) could not be classified.`
            : null}
        </p>
      </section>

      <section className="node-context-section" aria-labelledby="node-distance-title">
        <h3 id="node-distance-title">How close is the target?</h3>
        <p className="node-distance-value">
          <strong>Shortest possible remaining distance:</strong>{' '}
          {isTarget
            ? 'You are at the target'
            : sourceDistance === null
              ? 'Target unreachable or unavailable'
              : distanceLabel(sourceDistance)}
        </p>
        <p className="node-context-help">
          This is the theoretical minimum number of hyperlink clicks from this article to the
          target in the original directed graph. It is not the number of clicks the recorded
          sessions actually took.
        </p>
        <button
          type="button"
          className={showShortestRouteFromHere ? 'secondary-button is-active' : 'secondary-button'}
          disabled={targetId === null || isTarget}
          aria-pressed={showShortestRouteFromHere}
          onClick={onToggleShortestRouteFromHere}
        >
          {showShortestRouteFromHere ? 'Hide shortest route from here' : 'Show shortest route from here'}
        </button>
        {showShortestRouteFromHere && shortestRouteFromHere ? (
          <div className="node-occurrence-route">
            {shortestRouteFromHere.status === 'unreachable' ? (
              <p>The target is unreachable from this occurrence.</p>
            ) : shortestRouteFromHere.status === 'target' ? (
              <p>This occurrence is already at the target.</p>
            ) : shortestRouteFromHere.status === 'unknown' ? (
              <p>No target reference is available for this task.</p>
            ) : (
              <>
                <p className="node-occurrence-route-path">
                  {shortestRouteFromHere.articleIds
                    .map((articleId) => articleLabel(options, articleId))
                    .join(' → ')}
                </p>
                <p className="footnote">
                  Starts at Step {node.step}; would reach the target at Step
                  {' '}{node.step + (shortestRouteFromHere.distance ?? 0)}. The actual sessions
                  may have reached the target at a different step.
                </p>
              </>
            )}
          </div>
        ) : null}
      </section>

      <section className="node-context-section" aria-labelledby="node-article-title">
        <h3 id="node-article-title">About the article</h3>
        <dl className="node-context-metrics is-article-level">
          <div>
            <dt>Article length</dt>
            <dd>
              {wordCount === null || wordCount === undefined
                ? 'Unavailable'
                : `${wordCount.toLocaleString()} whitespace-delimited tokens`}
            </dd>
          </div>
          <div>
            <dt>Outgoing hyperlinks</dt>
            <dd>{node.outDegree === null ? 'Unavailable' : node.outDegree.toLocaleString()}</dd>
          </div>
          <div className="is-wide">
            <dt>Dataset categories</dt>
            <dd>
              {categoryValues === null || categoryValues === undefined
                ? 'Unavailable'
                : categoryValues.length > 0
                  ? categoryValues
                    .map((category) => category.replace(/\./g, ' › ').replace(/_/g, ' '))
                    .join('; ')
                  : 'No category recorded'}
            </dd>
          </div>
        </dl>
        <p className="node-context-help">
          Article-level properties stay the same when the same article is selected at different
          steps. Article length counts whitespace-delimited tokens in the bundled snapshot text,
          including headings and extraction artifacts, so it is a rough text-volume measure rather
          than an exact word count.
        </p>
      </section>
    </div>
  )
}
