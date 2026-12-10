import { ArticleSelect } from './ArticleSelect'
import type { ArticleOption, PairCount, SelectionState } from '../types'

interface PairSelectorProps {
  options: ArticleOption[]
  selection: Pick<SelectionState, 'startId' | 'targetId'>
  pairCount: PairCount | null
  startOptions?: ArticleOption[]
  targetOptions?: ArticleOption[]
  showSwap?: boolean
  /** Omits the stats grid and footnote; the host page shows counts and distance itself. */
  compact?: boolean
  onChange: (startId: number | null, targetId: number | null) => void
}

export function PairSelector({
  options,
  selection,
  pairCount,
  startOptions,
  targetOptions,
  showSwap = true,
  compact = false,
  onChange,
}: PairSelectorProps) {
  const sameArticle = selection.startId !== null && selection.startId === selection.targetId

  return (
    <section
      className={`panel pair-selector${showSwap ? '' : ' no-swap'}`}
      aria-label="Selected task"
    >
      <div className="pair-fields">
        <ArticleSelect
          label="Start article"
          options={startOptions ?? options}
          value={selection.startId}
          onChange={(id) => onChange(id, selection.targetId)}
          placeholder="Search start article…"
        />
        {showSwap ? (
          <button
            type="button"
            className="swap-button"
            aria-label="Swap start and target articles"
            title="Swap start and target"
            disabled={selection.startId === null || selection.targetId === null}
            onClick={() => onChange(selection.targetId, selection.startId)}
          >
            ⇄
          </button>
        ) : null}
        <ArticleSelect
          label="Target article"
          options={targetOptions ?? options}
          value={selection.targetId}
          onChange={(id) => onChange(selection.startId, id)}
          placeholder="Search target article…"
          hint={targetOptions ? 'Ordered by recorded sessions for this start' : undefined}
        />
      </div>

      {compact ? null : (
        <dl className="pair-status-counts">
          <div>
            <dt>Finished</dt>
            <dd>{pairCount?.finishedCount.toLocaleString() ?? '0'}</dd>
          </div>
          <div>
            <dt>Unfinished</dt>
            <dd>{pairCount?.unfinishedCount.toLocaleString() ?? '0'}</dd>
          </div>
          <div>
            <dt>Initial distance</dt>
            <dd>{pairCount?.initialDistance ?? '—'}</dd>
          </div>
          <div>
            <dt>Total sessions</dt>
            <dd>{(pairCount?.totalCount ?? 0).toLocaleString()}</dd>
          </div>
        </dl>
      )}

      {sameArticle ? (
        <p className="callout">Choose two different articles to inspect a navigation task.</p>
      ) : null}
      {compact ? null : (
        <p className="footnote">
          Finished targets are inferred from the final effective article; unfinished targets come
          from the recorded target field.
        </p>
      )}
    </section>
  )
}
