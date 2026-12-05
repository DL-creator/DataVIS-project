import { useMemo, useState } from 'react'
import { ArticleSelect } from '../components/ArticleSelect'
import { PatternsHeatmap } from '../components/PatternsHeatmap'
import {
  PATTERN_RELATIONSHIPS,
  buildPatternHeatmap,
  filterPatternRecords,
  getRelationshipOption,
} from '../lib/patternHeatmap'
import type {
  PatternOutcome,
  PatternRelationship,
  PatternValueMode,
} from '../lib/patternHeatmap'
import { articleLabel } from '../lib/sessionRecords'
import type { ArticleOption, SelectionState, SessionRecord } from '../types'

interface PatternsPageProps {
  options: ArticleOption[]
  records: SessionRecord[]
  selection: SelectionState
  onSendSessionToExplore: (record: SessionRecord) => void
  onSendSessionToCompare: (sessionId: string) => void
}

const DEFAULT_RELATIONSHIP: PatternRelationship = 'steps-back'

export function PatternsPage({ options, records }: PatternsPageProps) {
  const [relationship, setRelationship] = useState<PatternRelationship>(DEFAULT_RELATIONSHIP)
  const [outcome, setOutcome] = useState<PatternOutcome>('all')
  const [mode, setMode] = useState<PatternValueMode>('count')
  const [startId, setStartId] = useState<number | null>(null)
  const [targetId, setTargetId] = useState<number | null>(null)

  const sourceRecords = useMemo(
    () => filterPatternRecords(records, 'all', startId, targetId),
    [records, startId, targetId],
  )
  const heatmap = useMemo(
    () => buildPatternHeatmap(sourceRecords, relationship, outcome),
    [sourceRecords, relationship, outcome],
  )
  const activeOption = getRelationshipOption(relationship)
  const outcomeCount = filterPatternRecords(sourceRecords, outcome).length

  function resetControls() {
    setRelationship(DEFAULT_RELATIONSHIP)
    setOutcome('all')
    setMode('count')
    setStartId(null)
    setTargetId(null)
  }

  return (
    <div className="page-layout patterns-layout">
      <div className="patterns-dashboard">
        <aside className="patterns-sidebar" aria-label="Patterns controls">
          <section className="panel patterns-controls" aria-labelledby="patterns-controls-title">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Heatmap controls</p>
                <h2 id="patterns-controls-title">Explore relationships</h2>
              </div>
              <button type="button" className="text-button" onClick={resetControls}>
                Reset all
              </button>
            </div>
            <label className="field">
              <span>Relationship</span>
              <select
                value={relationship}
                onChange={(event) => setRelationship(event.target.value as PatternRelationship)}
              >
                {PATTERN_RELATIONSHIPS.map((option) => (
                  <option key={option.key} value={option.key}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Outcome</span>
              <select
                value={outcome}
                onChange={(event) => setOutcome(event.target.value as PatternOutcome)}
              >
                <option value="all">All</option>
                <option value="finished">Finished</option>
                <option value="unfinished">Unfinished</option>
              </select>
            </label>
            <label className="field">
              <span>Values</span>
              <select value={mode} onChange={(event) => setMode(event.target.value as PatternValueMode)}>
                <option value="count">Session count</option>
                <option value="rowPercent">Row-normalized percentage</option>
              </select>
            </label>
            <ArticleSelect
              label="Start article (optional)"
              options={options}
              value={startId}
              placeholder="Any start article"
              hint="Leave empty to include every start article"
              onChange={setStartId}
            />
            <ArticleSelect
              label="Target article (optional)"
              options={options}
              value={targetId}
              placeholder="Any target article"
              hint="Leave empty to include every target article"
              onChange={setTargetId}
            />
            <div className="pattern-active-filters" aria-label="Active filters">
              <span className="pattern-active-chip">Sessions · All</span>
              <span className="pattern-active-chip">{activeOption.label}</span>
              <span className="pattern-active-chip">Outcome · {outcome}</span>
              <span className="pattern-active-chip">Values · {mode === 'count' ? 'Count' : 'Row %'}</span>
              {startId !== null ? (
                <span className="pattern-active-chip" title={articleLabel(options, startId)}>
                  Start · {articleLabel(options, startId)}
                </span>
              ) : null}
              {targetId !== null ? (
                <span className="pattern-active-chip" title={articleLabel(options, targetId)}>
                  Target · {articleLabel(options, targetId)}
                </span>
              ) : null}
            </div>
            <dl className="summary-list pattern-data-summary">
              <div>
                <dt>Matching sessions</dt>
                <dd>{outcomeCount.toLocaleString()}</dd>
              </div>
              <div>
                <dt>Plotted sessions</dt>
                <dd>{heatmap.validCount.toLocaleString()}</dd>
              </div>
              <div>
                <dt>Excluded as invalid</dt>
                <dd>{heatmap.invalidCount.toLocaleString()}</dd>
              </div>
              <div>
                <dt>Exact cells</dt>
                <dd>{heatmap.cells.length.toLocaleString()}</dd>
              </div>
            </dl>
          </section>
        </aside>

        <div className="patterns-results">
          <section className="panel patterns-heatmap" aria-labelledby="patterns-heatmap-title">
            <div className="panel-heading">
              <div>
                <p className="eyebrow">Patterns · heatmap</p>
                <h2 id="patterns-heatmap-title">{activeOption.label}</h2>
              </div>
              <span className="badge">{heatmap.validCount.toLocaleString()} sessions</span>
            </div>
            <PatternsHeatmap heatmap={heatmap} mode={mode} />
          </section>
        </div>
      </div>
    </div>
  )
}
