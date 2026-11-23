import { ArticleSelect } from './ArticleSelect'
import type { ArticleOption, PairCount, SelectionState } from '../types'

interface PairSelectorProps {
  options: ArticleOption[]
  selection: SelectionState
  pairCount: PairCount | null
  startOptions?: ArticleOption[]
  targetOptions?: ArticleOption[]
  showSwap?: boolean
  onChange: (startId: number | null, targetId: number | null) => void
}

export function PairSelector({
  options,
  selection,
  pairCount,
  startOptions,
  targetOptions,
  showSwap = true,
  onChange,
}: PairSelectorProps) {
  const sameArticle = selection.startId !== null && selection.startId === selection.targetId
  const tooFew = pairCount !== null && pairCount.totalCount > 0 && pairCount.totalCount < 5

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

      {sameArticle ? (
        <p className="callout">Choose two different articles to inspect a navigation task.</p>
      ) : null}
      {tooFew ? (
        <p className="callout">
          This pair has too few resolvable sessions for pattern interpretation. Counts are still
          shown; detailed routes are available from five sessions upward.
        </p>
      ) : null}
      <p className="footnote">
        Finished targets are inferred from the final effective article; unfinished targets come
        from the recorded target field.
      </p>
    </section>
  )
}
