import { PairSelector } from '../components/PairSelector'
import { SuggestedPairs } from '../components/SuggestedPairs'
import type {
  AppPage,
  ArticleOption,
  PairCount,
  SelectionState,
  SessionRecord,
  SuggestedPair,
} from '../types'

interface PatternsPageProps {
  options: ArticleOption[]
  selection: SelectionState
  pairCount: PairCount | null
  records: SessionRecord[]
  suggestions: SuggestedPair[]
  onChangePair: (startId: number | null, targetId: number | null) => void
  onNavigate: (page: AppPage) => void
}

const PLACEHOLDER_BINS = ['0', '1', '2', '3+']
const PLACEHOLDER_STEPS = ['1–3', '4–6', '7–10', '11+']

export function PatternsPage({
  options,
  selection,
  pairCount,
  records,
  suggestions,
  onChangePair,
  onNavigate,
}: PatternsPageProps) {
  return (
    <div className="page-layout patterns-layout">
      <section className="page-intro">
        <p className="eyebrow">Patterns</p>
        <h1>Discover statistical relationships</h1>
        <p>
          Heatmap foundation for navigation steps versus back clicks, with reusable pair and
          session state shared with Explore and Compare.
        </p>
      </section>

      <div className="patterns-dashboard">
        <aside className="patterns-sidebar" aria-label="Patterns inputs">
          <PairSelector
            options={options}
            selection={selection}
            pairCount={pairCount}
            onChange={onChangePair}
          />
          <SuggestedPairs
            suggestions={suggestions}
            selection={selection}
            onSelect={onChangePair}
          />
          <section className="panel pair-summary" aria-labelledby="patterns-input-title">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Carried state</p>
                <h2 id="patterns-input-title">Available sessions</h2>
              </div>
              <span className="badge">Same pair</span>
            </div>
            <dl className="summary-list">
              <div>
                <dt>Detailed records</dt>
                <dd>{records.length.toLocaleString()}</dd>
              </div>
              <div>
                <dt>Primary session</dt>
                <dd>{selection.primarySessionId ?? '—'}</dd>
              </div>
              <div>
                <dt>Comparison session</dt>
                <dd>{selection.comparisonSessionId ?? '—'}</dd>
              </div>
            </dl>
            <button type="button" className="secondary-button" onClick={() => onNavigate('explore')}>
              Back to Explore
            </button>
          </section>
        </aside>

        <div className="patterns-results">
          <section className="panel patterns-heatmap" aria-labelledby="patterns-heatmap-title">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Heatmap · foundation</p>
                <h2 id="patterns-heatmap-title">Navigation steps × back clicks</h2>
              </div>
              <span className="badge">Iteration 5</span>
            </div>
            <p className="panel-description">
              This reserved workspace will use labelled bins, a sequential colour scale, and a
              count/frequency switch. Cell selection will reveal the underlying sessions.
            </p>
            <div className="placeholder-heatmap" role="img" aria-label="Heatmap placeholder">
              <div className="placeholder-heatmap-corner" />
              {PLACEHOLDER_BINS.map((bin) => (
                <div className="placeholder-heatmap-col" key={bin}>{bin} back clicks</div>
              ))}
              {PLACEHOLDER_STEPS.map((row) => (
                <div className="placeholder-heatmap-row" key={row}>
                  <span>{row} steps</span>
                  {PLACEHOLDER_BINS.map((bin) => (
                    <span className="placeholder-heatmap-cell" key={bin}>—</span>
                  ))}
                </div>
              ))}
            </div>
            <p className="footnote">
              Missing values, invalid sessions, unequal group sizes, and differing session lengths
              will be handled explicitly before comparisons are displayed.
            </p>
          </section>

          <section className="panel workspace-placeholder" aria-labelledby="patterns-handoff-title">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Cross-page handoff</p>
                <h2 id="patterns-handoff-title">Send selected sessions</h2>
              </div>
              <span className="badge">Planned</span>
            </div>
            <p>
              Heatmap cell selection will populate a session list. From there, one action will send
              a session to Explore for route context or to Compare for paired inspection.
            </p>
            <div className="heading-actions">
              <button type="button" className="secondary-button" disabled>
                Send to Explore
              </button>
              <button type="button" className="secondary-button" disabled>
                Send to Compare
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
