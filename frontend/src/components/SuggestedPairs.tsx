import type { SelectionState, SuggestedPair } from '../types'

interface SuggestedPairsProps {
  suggestions: SuggestedPair[]
  selection: SelectionState
  onSelect: (startId: number, targetId: number) => void
}

export function SuggestedPairs({ suggestions, selection, onSelect }: SuggestedPairsProps) {
  return (
    <section className="panel suggestions-panel" aria-labelledby="suggestions-title">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Observed examples</p>
          <h2 id="suggestions-title">Useful default pairs</h2>
        </div>
      </div>
      <div className="suggestion-list">
        {suggestions.map((pair) => {
          const active = pair.startId === selection.startId && pair.targetId === selection.targetId
          return (
            <button
              key={`${pair.startIdentifier}-${pair.targetIdentifier}`}
              type="button"
              className={active ? 'suggestion-card is-active' : 'suggestion-card'}
              aria-pressed={active}
              disabled={pair.sessionCount === 0}
              onClick={() => onSelect(pair.startId, pair.targetId)}
            >
              <span className="suggestion-pair">
                {pair.startLabel} <span aria-hidden="true">→</span> {pair.targetLabel}
              </span>
              <span className="suggestion-meta">
                {pair.sessionCount.toLocaleString()} resolvable sessions
              </span>
              <span className="suggestion-reason">{pair.rationale}</span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
