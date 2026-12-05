import { useMemo } from 'react'
import type { ArticleOption, SessionRecord, StepNodeStats } from '../types'
import { formatArticleIdentifier } from '../lib/articlePairs'
import { summarizeNodeContext } from '../lib/nodeContext'
import { articleLabel } from '../lib/sessionRecords'

interface ExploreNodeInspectorProps {
  node: StepNodeStats
  options: ArticleOption[]
  records: SessionRecord[]
  totalFilteredSessions: number
  articleIdentifiers: string[]
  articleOutLinks: Array<string[] | null>
  articleCategories: Array<string[] | null>
  articleTextWordCount: Array<number | null>
}

function percentage(numerator: number, denominator: number): string {
  return `${(denominator > 0 ? (numerator / denominator) * 100 : 0).toFixed(1)}%`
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
}: ExploreNodeInspectorProps) {
  const context = useMemo(
    () => summarizeNodeContext(
      node,
      records,
      articleIdentifiers,
      articleOutLinks[node.articleId] ?? null,
    ),
    [node, records, articleIdentifiers, articleOutLinks],
  )
  const availableDestinations = articleOutLinks[node.articleId] ?? null
  const observedAvailableChoices = context.choices
    .filter((choice) => choice.available === true)
  const categoryValues = articleCategories[node.articleId]
  const wordCount = articleTextWordCount[node.articleId]
  const completionRate = percentage(node.completionFinishedCount, node.sessionCount)
  const topThreeRate = percentage(context.topThreeChoiceCount, context.validHyperlinkChoiceCount)
  const choiceByDestination = new Map(
    observedAvailableChoices.map((choice) => [choice.destinationIdentifier, choice]),
  )
  const allDestinations = availableDestinations === null
    ? []
    : [...availableDestinations].sort((left, right) => {
      const leftCount = choiceByDestination.get(left)?.actionCount ?? 0
      const rightCount = choiceByDestination.get(right)?.actionCount ?? 0
      return rightCount - leftCount || left.localeCompare(right)
    })

  return (
    <section className="panel node-context-panel" aria-label="Selected article context">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Selected occurrence · step {node.step}</p>
          <h2>{articleLabel(options, node.articleId)}</h2>
        </div>
        <span className="badge">
          {node.distanceToTarget === null
            ? 'Remaining distance unavailable'
            : `${node.distanceToTarget} steps remaining`}
        </span>
      </div>

      <dl className="node-context-metrics">
        <div>
          <dt>Sessions visiting this occurrence</dt>
          <dd>
            {node.sessionCount.toLocaleString()} / {totalFilteredSessions.toLocaleString()}
            {' '}({percentage(node.sessionCount, totalFilteredSessions)})
          </dd>
        </div>
        <div>
          <dt>Outgoing hyperlinks in original graph</dt>
          <dd>{node.outDegree === null ? 'Unavailable' : node.outDegree.toLocaleString()}</dd>
        </div>
        <div>
          <dt>Observed next hyperlink destinations</dt>
          <dd>
            {context.observedAvailableDestinationCount.toLocaleString()}
            {context.availableDestinationCount === null
              ? ' · available total unknown'
              : ` / ${context.availableDestinationCount.toLocaleString()} available`}
          </dd>
        </div>
        <div>
          <dt>Session completion at this occurrence</dt>
          <dd>
            {node.completionFinishedCount.toLocaleString()} / {node.sessionCount.toLocaleString()}
            {' '}({completionRate})
          </dd>
        </div>
        <div>
          <dt>Bundled snapshot text</dt>
          <dd>
            {wordCount === null || wordCount === undefined
              ? 'Unavailable'
              : `${wordCount.toLocaleString()} whitespace-delimited tokens`}
          </dd>
        </div>
        <div>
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

      <section className="node-choice-context" aria-labelledby="node-choice-title">
        <div className="node-choice-heading">
          <div>
            <h3 id="node-choice-title">Available links and observed choices</h3>
            <p className="subtle">
              Bars show recorded forward/revisit hyperlink clicks as a share of
              {' '}{context.validHyperlinkChoiceCount.toLocaleString()} observed clicks
              that match the original graph.
            </p>
          </div>
          <span className="badge">
            {context.observedAvailableDestinationCount.toLocaleString()} of
            {' '}{context.availableDestinationCount === null
              ? '—'
              : context.availableDestinationCount.toLocaleString()} destinations used
          </span>
        </div>

        {observedAvailableChoices.length > 0 ? (
          <ul className="node-choice-list">
            {observedAvailableChoices.slice(0, 8).map((choice) => (
              <li key={choice.destinationIdentifier}>
                <span className="node-choice-destination">
                  {formatArticleIdentifier(choice.destinationIdentifier)}
                </span>
                <span className="node-choice-bar-track" aria-hidden="true">
                  <span
                    className="node-choice-bar"
                    style={{
                      width: `${(choice.actionCount / context.validHyperlinkChoiceCount) * 100}%`,
                    }}
                  />
                </span>
                <span className="node-choice-frequency">
                  {choice.actionCount.toLocaleString()} ·
                  {' '}{percentage(choice.actionCount, context.validHyperlinkChoiceCount)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="subtle">No ordinary hyperlink choices were recorded from this occurrence.</p>
        )}

        <p className="node-choice-summary">
          Top three observed destinations: {context.topThreeChoiceCount.toLocaleString()} /
          {' '}{context.validHyperlinkChoiceCount.toLocaleString()} matching hyperlink choices
          {' '}({topThreeRate}). Available but unobserved: {
            context.availableUnobservedDestinationCount === null
              ? 'unknown'
              : context.availableUnobservedDestinationCount.toLocaleString()
          }.
        </p>
        <p className="node-choice-summary">
          Browser-back actions: {context.backActionCount.toLocaleString()} across
          {' '}{context.backSessionCount.toLocaleString()} sessions; sessions ending at
          {' '}this occurrence with no next action: {context.endedSessionCount.toLocaleString()}.
        </p>
        {context.unexpectedHyperlinkChoiceCount > 0 ? (
          <p className="callout">
            {context.unexpectedHyperlinkChoiceCount.toLocaleString()} recorded hyperlink
            {' '}choice(s) were not present in the original graph and are excluded from the bars.
          </p>
        ) : null}
        {context.unclassifiedActionCount > 0 ? (
          <p className="callout">
            {context.unclassifiedActionCount.toLocaleString()} next action(s) could not be
            {' '}classified as a hyperlink or browser-back action.
          </p>
        ) : null}

        {availableDestinations !== null && availableDestinations.length > 0 ? (
          <details className="node-available-destinations">
            <summary>Browse all {availableDestinations.length.toLocaleString()} available destinations</summary>
            <ul className="node-available-destination-list">
              {allDestinations.map((destination) => {
                const choice = choiceByDestination.get(destination)
                return (
                  <li key={destination}>
                    <span>{formatArticleIdentifier(destination)}</span>
                    <span>
                      {choice
                        ? `${choice.actionCount.toLocaleString()} observed clicks`
                        : 'Not observed'}
                    </span>
                  </li>
                )
              })}
            </ul>
          </details>
        ) : null}
      </section>
    </section>
  )
}
