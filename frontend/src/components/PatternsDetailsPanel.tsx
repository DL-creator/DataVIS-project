import { useMemo } from 'react'
import { articleLabel, parseArticleIds } from '../lib/sessionRecords'
import {
  formatAttributeValue,
  formatDurationSeconds,
  SESSION_ATTRIBUTE_BY_KEY,
} from '../lib/sessionAttributes'
import type { SessionAttributeKey } from '../lib/sessionAttributes'
import type { ArticleOption, SessionRecord } from '../types'

interface PatternsDetailsPanelProps {
  recordsById: ReadonlyMap<string, SessionRecord>
  selectedIds: readonly string[]
  attributes: SessionAttributeKey[]
  options: ArticleOption[]
  isFilteredToSelection: boolean
  onClose: () => void
  onClearSelection: () => void
  onFilterToSelection: () => void
  onOpenInExplore: (record: SessionRecord) => void
  onSendSelectionToCompare: (target: 'a' | 'b' | 'complement') => void
}

const LIST_LIMIT = 40

function actualEndingArticle(record: SessionRecord): number | null {
  const effective = parseArticleIds(record.effectivePath)
  if (effective.length > 0) {
    return effective[effective.length - 1]
  }
  const steps = parseArticleIds(record.rawStepArticles)
  return steps.length > 0 ? steps[steps.length - 1] : null
}

export function PatternsDetailsPanel({
  recordsById,
  selectedIds,
  attributes,
  options,
  isFilteredToSelection,
  onClose,
  onClearSelection,
  onFilterToSelection,
  onOpenInExplore,
  onSendSelectionToCompare,
}: PatternsDetailsPanelProps) {
  const selectedRecords = useMemo(
    () => selectedIds
      .map((id) => recordsById.get(id))
      .filter((record): record is SessionRecord => record !== undefined),
    [recordsById, selectedIds],
  )

  const statusCounts = useMemo(() => {
    let finished = 0
    let unfinished = 0
    for (const record of selectedRecords) {
      if (record.status === 'finished') finished += 1
      else unfinished += 1
    }
    return { finished, unfinished }
  }, [selectedRecords])

  const ranges = useMemo(() => (
    attributes.map((key) => {
      const definition = SESSION_ATTRIBUTE_BY_KEY[key]
      let min: number | null = null
      let max: number | null = null
      let count = 0
      for (const record of selectedRecords) {
        const value = definition.getValue(record)
        if (value === null || !Number.isFinite(value)) {
          continue
        }
        count += 1
        min = min === null ? value : Math.min(min, value)
        max = max === null ? value : Math.max(max, value)
      }
      return { definition, min, max, count }
    })
  ), [attributes, selectedRecords])

  const single = selectedRecords.length === 1 ? selectedRecords[0] : null
  const visibleRecords = selectedRecords.slice(0, LIST_LIMIT)

  return (
    <aside className="panel pattern-details" aria-label="Selected session details">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Details on demand</p>
          <h2>
            {selectedRecords.length === 1
              ? 'Selected session'
              : `${selectedRecords.length.toLocaleString()} selected sessions`}
          </h2>
        </div>
        <button type="button" className="text-button" onClick={onClose}>Close</button>
      </div>

      {selectedRecords.length === 0 ? (
        <p className="empty-state">Select points, bins, or brushed regions to inspect sessions here.</p>
      ) : (
        <>
          <div className="pattern-detail-actions">
            <button type="button" className="secondary-button" onClick={onClearSelection}>
              Clear selection
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={onFilterToSelection}
              disabled={isFilteredToSelection}
            >
              {isFilteredToSelection ? 'Filtered to selection' : 'Filter to selection'}
            </button>
          </div>
          <div className="pattern-detail-compare-actions" aria-label="Transfer selection to Compare">
            <span className="pattern-detail-compare-title">Transfer selected sessions to Compare</span>
            <div>
              <button
                type="button"
                className="secondary-button"
                onClick={() => onSendSelectionToCompare('a')}
              >
                Use as Group A
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => onSendSelectionToCompare('b')}
              >
                Use as Group B
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => onSendSelectionToCompare('complement')}
              >
                Compare vs remaining
              </button>
            </div>
          </div>

          {single ? (
            <>
              <dl className="summary-list pattern-detail-list">
                <div>
                  <dt>Starting article</dt>
                  <dd>{articleLabel(options, single.start)}</dd>
                </div>
                <div>
                  <dt>Intended target</dt>
                  <dd>{articleLabel(options, single.target)}</dd>
                </div>
                <div>
                  <dt>Actual ending article</dt>
                  <dd>{articleLabel(options, actualEndingArticle(single))}</dd>
                </div>
                <div>
                  <dt>Completion status</dt>
                  <dd>{single.status === 'finished' ? 'Finished' : 'Unfinished'}</dd>
                </div>
                <div>
                  <dt>Session duration</dt>
                  <dd>{formatDurationSeconds(single.durationSeconds)}</dd>
                </div>
                <div>
                  <dt>Navigation actions</dt>
                  <dd>{Math.max(0, single.rawLength - 1).toLocaleString()}</dd>
                </div>
                <div>
                  <dt>Back clicks</dt>
                  <dd>{single.backClicks.toLocaleString()}</dd>
                </div>
                <div>
                  <dt>Revisits</dt>
                  <dd>{single.effectiveRevisits.toLocaleString()}</dd>
                </div>
                <div>
                  <dt>Unique visited articles</dt>
                  <dd>{(single.effectiveLength - single.effectiveRevisits).toLocaleString()}</dd>
                </div>
                <div>
                  <dt>Shortest-path distance</dt>
                  <dd>
                    {single.initialDistance === null
                      ? 'Not available'
                      : single.initialDistance.toLocaleString()}
                  </dd>
                </div>
                <div>
                  <dt>Excess steps</dt>
                  <dd>
                    {single.excessSteps === null
                      ? `Not available${single.excessUndefinedReason ? ` (${single.excessUndefinedReason})` : ''}`
                      : single.excessSteps.toLocaleString()}
                  </dd>
                </div>
              </dl>
              <button
                type="button"
                className="secondary-button pattern-open-explore"
                onClick={() => onOpenInExplore(single)}
              >
                Open this session in Explore
              </button>
              <p className="footnote">
                Session duration is recorded wall-clock time and may include idle time; it is not
                active navigation time. Missing shortest-path or excess values are not zero-filled.
              </p>
            </>
          ) : (
            <>
              <p className="footnote pattern-detail-summary">
                {statusCounts.finished.toLocaleString()} finished · {statusCounts.unfinished.toLocaleString()} unfinished.
                {selectedRecords.length > LIST_LIMIT
                  ? ` Showing the first ${LIST_LIMIT} sessions.`
                  : ' All selected sessions are listed.'}
              </p>
              <div className="pattern-detail-ranges">
                {ranges.map(({ definition, min, max, count }) => (
                  <div key={definition.key} className="pattern-detail-range">
                    <span>{definition.shortLabel}</span>
                    <strong>
                      {min === null || max === null
                        ? 'Not available'
                        : `${formatAttributeValue(definition, min)} – ${formatAttributeValue(definition, max)}`}
                    </strong>
                    <small>{count.toLocaleString()} valid</small>
                  </div>
                ))}
              </div>
              <ul className="pattern-detail-session-list">
                {visibleRecords.map((record) => (
                  <li key={record.id}>
                    <div className="pattern-detail-session-meta">
                      <strong>{record.id}</strong>
                      <span>
                        {record.status} · {Math.max(0, record.rawLength - 1)} actions · {record.backClicks} back
                      </span>
                    </div>
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => onOpenInExplore(record)}
                    >
                      Open in Explore
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </aside>
  )
}
